import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { AppStudioApiError, appStudioApi, type AppStudioSseEvent } from './apiClient';

const browser = new Window({ url: 'https://local.test/' });
const globals = ['window', 'document', 'navigator', 'location', 'localStorage'] as const;
const previous = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
for (const key of globals) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: browser[key] });
}

type FetchHandler = (url: URL, init?: RequestInit) => Promise<Response> | Response;
let handler: FetchHandler = () => Response.json({ ok: true });

const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, 'https://local.test/');
  return handler(url, init);
});

afterAll(() => {
  fetchSpy.mockRestore();
  for (const key of globals) {
    const descriptor = previous.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  void browser.happyDOM.close();
});

describe('appStudioApi', () => {
  test('keeps managed acceptance defaults and disables isolated replays for external targets', async () => {
    const requests: unknown[] = [];
    handler = (_url, init) => {
      requests.push(JSON.parse(String(init?.body)));
      return new Response('event: deep_acceptance_finished\ndata: {"passed":true}\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    };
    const targetDir = '/repo/shop';
    const apiBaseUrl = 'https://api.example.org';
    await appStudioApi.deepAcceptanceStream('cart', { targetDir }, () => {});
    await appStudioApi.deepAcceptanceStream('cart', { targetDir, apiBaseUrl }, () => {});
    expect(requests).toEqual([
      { target_dir: targetDir },
      { target_dir: targetDir, api_base_url: apiBaseUrl, include_baselines: false, fuzz_isolated_writes: false },
    ]);
  });

  beforeEach(() => {
    handler = () => Response.json({ ok: true });
  });

  test('fetches and validates project requirement tree from /api/fda/projects/requirements', async () => {
    let seenUrl = '';
    handler = (url) => {
      seenUrl = `${url.pathname}${url.search}`;
      return Response.json({
        schema_version: '1',
        project_dir: '/repo/shop',
        project_name: 'shop',
        worktrees_bucket: '/repo/.worktrees/shop',
        active: [
          {
            slice_id: 'cart-coupon',
            title: 'Cart Coupon',
            requirement: 'Add coupon support',
            track: 'feature',
            scope: 'fullstack',
            status: 'preview_ready',
            lifecycle: 'verified',
            worktree_dir: '/repo/.worktrees/shop/cart-coupon',
            branch: 'slice/cart-coupon',
            preview_ready: true,
            preview_dirty: false,
            fast_verify_passed: true,
            deep_acceptance_passed: false,
            archived: false,
          },
        ],
        archived: [],
      });
    };

    const tree = await appStudioApi.getProjectRequirements('/repo/shop');
    expect(seenUrl).toBe('/api/fda/projects/requirements?projectDir=%2Frepo%2Fshop');
    expect(tree.active).toHaveLength(1);
    expect(tree.active[0].slice_id).toBe('cart-coupon');
  });

  test('binds only the created main session to its project worktree', async () => {
    handler = (url, init) => {
      expect(url.pathname).toBe('/api/fda/studio/slices/cart/main-session');
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({ project_dir: '/repo', worktree_dir: '/wt', main_session_id: 'ses-main' });
      return Response.json({ slice_id: 'cart', worktree_dir: '/wt', main_session_id: 'ses-main' });
    };
    expect((await appStudioApi.bindMainSession('/repo', '/wt', 'cart', 'ses-main')).main_session_id).toBe('ses-main');
  });

  test('posts slice intake, global-chat guard, and preview target registration', async () => {
    const requests: Array<{ path: string; method: string; body: string | null }> = [];
    handler = (url, init) => {
      const body = init?.body ? String(init.body) : null;
      requests.push({ path: url.pathname, method: init?.method ?? 'GET', body });
      if (url.pathname === '/api/fda/studio/slices/intake') {
        return Response.json({
          ok: true,
          slice_id: 'wishlist',
          title: '收藏夹',
          scope: 'fullstack',
          track: 'feature',
          worktree_dir: '/repo/.worktrees/shop/wishlist',
          draft_intent_path: '.fda/drafts/wishlist/intent.json',
          draft_c4_path: '.fda/drafts/wishlist/intent.c4',
        });
      }
      if (url.pathname === '/api/app-studio/guard-global-edit') {
        return Response.json({
          allowed: false,
          mode: 'global-chat',
          reason: 'schema_or_route_change',
          blockedPaths: ['backend/app/models.py'],
          suggestedSliceTitle: 'Schema update',
        });
      }
      if (url.pathname === '/api/app-studio/preview/targets') {
        return Response.json({
          ok: true,
          target: { workspaceKey: 'cart-coupon', port: 5173, host: '127.0.0.1', protocol: 'http' },
        });
      }
      throw new Error(`Unexpected path: ${url.pathname}`);
    };

    const intake = await appStudioApi.intakeSlice({
      projectDir: '/repo/shop',
      firstMessage: '增加商品收藏夹',
    });
    expect(intake.slice_id).toBe('wishlist');

    const guard = await appStudioApi.guardGlobalEdit({ paths: ['backend/app/models.py'] });
    expect(guard.allowed).toBe(false);
    expect(guard.reason).toBe('schema_or_route_change');

    const registered = await appStudioApi.registerPreviewTarget({
      workspaceKey: 'cart-coupon',
      port: 5173,
    });
    expect(registered.target.port).toBe(5173);

    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'POST /api/fda/studio/slices/intake',
      'POST /api/app-studio/guard-global-edit',
      'POST /api/app-studio/preview/targets',
    ]);
  });

  test('streams SSE events from buildSliceStream and throws AppStudioApiError on HTTP failure', async () => {
    handler = (url) => {
      if (url.pathname.endsWith('/build-stream')) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(
              encoder.encode('event: build_started\ndata: {"type":"build_started","slice_id":"cart-coupon"}\n\n'),
            );
            controller.enqueue(
              encoder.encode(
                'event: build_finished\ndata: {"type":"build_finished","slice_id":"cart-coupon","passed":true,"preview_ready":true}\n\n',
              ),
            );
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      }
      return Response.json({ ok: false, code: 'deep_acceptance_required', error: 'Run deep acceptance first' }, { status: 409 });
    };

    const events: AppStudioSseEvent[] = [];
    await appStudioApi.buildSliceStream(
      'cart-coupon',
      { targetDir: '/repo/.worktrees/shop/cart-coupon' },
      (ev) => events.push(ev),
    );
    expect(events.map((e) => e.event)).toEqual(['build_started', 'build_finished']);
    expect(events[1].data.preview_ready).toBe(true);

    let captured: AppStudioApiError | null = null;
    try {
      await appStudioApi.finalizeSlice('cart-coupon', { targetDir: '/repo/.worktrees/shop/cart-coupon' });
    } catch (error) {
      if (error instanceof AppStudioApiError) captured = error;
    }
    expect(captured).not.toBeNull();
    expect(captured?.status).toBe(409);
    expect(captured?.code).toBe('deep_acceptance_required');
  });
});

test('binds approval and decisions to the supplied digest', async () => {
  const sha = 'a'.repeat(64);
  const calls: unknown[] = [];
  handler = (url, init) => {
    calls.push([url.pathname, JSON.parse(String(init?.body))]);
    return Response.json({ ok: true, slice_id: 's', report_sha256: sha, dispatch_id: null, fix_now: [] });
  };
  const decisions = [{ issue_id: 'one', decision: 'known_issue' as const }];
  await appStudioApi.decideIssues('s', '/work', sha, decisions);
  await appStudioApi.approveReport('s', '/work', sha, 'reviewed');
  expect(calls).toEqual([
    ['/api/fda/studio/slices/s/issue-decisions', { target_dir: '/work', report_sha256: sha, decisions }],
    [
      '/api/fda/studio/slices/s/report-approve',
      { target_dir: '/work', report_sha256: sha, reason: 'reviewed' },
    ],
  ]);
});
