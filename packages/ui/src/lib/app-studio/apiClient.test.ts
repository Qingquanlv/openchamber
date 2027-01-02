import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { AppStudioApiError, appStudioApi, type AppStudioSseEvent } from './apiClient';
import {
  formatDbEngineLabel,
  normalizePreviewSourcePath,
  sanitizeRecordedUrl,
} from './urlSanitizer';
import { I18nProvider, useI18n } from '@/lib/i18n';

const browser = new Window({ url: 'https://local.test/' });
const globals = ['window', 'document', 'navigator', 'location', 'localStorage', 'HTMLElement', 'CustomEvent', 'Event'] as const;
const previous = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
for (const key of globals) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: browser[key] });
}
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });

const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const {
  buildDiagnosticsScopeKey,
  useAppStudioDiagnosticsStore,
} = await import('@/stores/useAppStudioDiagnosticsStore');
const {
  useEnsureStudioHealth,
  useEnsureStudioSettings,
  useSafePreviewReplay,
  useStudioAppUsers,
  useStudioBackendLogs,
  useStudioReadOnly,
  useStudioTablesList,
  useStudioTestIdentities,
} = await import('@/hooks/useAppMgmtQueries');
const { useAppStudioStageStore } = await import('@/stores/useAppStudioStageStore');

type FetchHandler = (url: URL, init?: RequestInit) => Promise<Response> | Response;
let handler: FetchHandler = () => Response.json({ ok: true });

const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, 'https://local.test/');
  // Runtime startup requests must not be counted as Studio API calls.
  if (url.pathname === '/auth/url-token') return Response.json({}, { status: 404 });
  if (url.pathname === '/api/fs/home') return Response.json({ home: '/workspace' });
  if (url.pathname === '/api/config/settings') return Response.json({});
  if (url.pathname === '/api/session') return Response.json([]);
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
      track: 'feature',
    });
    expect(intake.slice_id).toBe('wishlist');
    expect(JSON.parse(String(requests[0].body))).toMatchObject({ track: 'feature' });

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

test('flushes trailing multibyte UTF-8 characters on SSE stream completion', async () => {
  const payload = new TextEncoder().encode('event: build_finished\ndata: {"summary":"已完成构建"}');
  const splitIndex = payload.length - 4;
  handler = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(payload.slice(0, splitIndex));
          controller.enqueue(payload.slice(splitIndex));
          controller.close();
        },
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
    );

  const events: AppStudioSseEvent[] = [];
  await appStudioApi.buildSliceStream('cart-coupon', { targetDir: '/work' }, (ev) => events.push(ev));
  expect(events).toEqual([{ event: 'build_finished', data: { summary: '已完成构建' } }]);
});

describe('app management contracts, sanitizer, diagnostics store, and hooks', () => {
  beforeEach(() => {
    handler = () => Response.json({ ok: true });
    useAppStudioDiagnosticsStore.getState().resetDiagnosticsForTests();
  });

  function mountWithI18n(renderElement: () => React.ReactElement) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    act(() => {
      root.render(React.createElement(I18nProvider, null, renderElement()));
    });
    return {
      unmount: () => {
        act(() => {
          root.unmount();
        });
        container.remove();
      },
    };
  }

  test('calls new app management endpoints and preserves backward compatibility for omitted read_only and protected_env_keys', async () => {
    handler = (url, init) => {
      if (url.pathname === '/api/fda/health') {
        return Response.json({ ok: true, status: 'ok' });
      }
      if (url.pathname === '/api/fda/studio/settings') {
        return Response.json({
          schema_version: '1',
          env_path: '.env',
          env_vars: {},
          env_entries: [],
          missing_env_keys: [],
          design_md_path: 'DESIGN.md',
          tokens_css_path: 'tokens.css',
          theme_tokens: {},
          design_md: '',
          tokens_css: '',
          available_presets: [],
        });
      }
      if (url.pathname === '/api/fda/studio/data/status') {
        expect(url.searchParams.get('targetDir')).toBe('/repo/app');
        return Response.json({
          schema_version: '1',
          configured: true,
          reachable: false,
          engine: 'unsupported',
          read_only_override: true,
          code: 'unsupported_engine',
          error: 'Oracle is not supported',
        });
      }
      if (url.pathname === '/api/fda/studio/authorization') {
        expect(url.searchParams.get('targetDir')).toBe('/repo/app');
        expect(url.searchParams.get('sliceId')).toBe('s1');
        return Response.json({
          schema_version: '1',
          slice_id: 's1',
          source_digest: 'abc123',
          roles: [{ code: 'admin', name: 'Admin', source_file: 'auth.py', line: 12 }],
          routes: [
            {
              route_id: 'users:list',
              method: 'GET',
              path: '/api/users',
              module: 'users',
              source_file: 'users.py',
              line: 20,
              mode: 'permission',
              permission: 'users:read',
              all_records: true,
              source_dependency: 'require_permission',
              cells: { admin: 'all' },
            },
          ],
        });
      }
      if (url.pathname === '/api/app-studio/backend-logs') {
        expect(url.searchParams.get('level')).toBe('error');
        expect(url.searchParams.get('limit')).toBe('50');
        return Response.json({
          exists: true,
          truncated: false,
          totalLines: 1,
          entries: [{ id: 1, raw: 'ERROR boom', level: 'error', timestamp: '2026-12-26T00:00:00Z' }],
        });
      }
      if (url.pathname === '/api/app-studio/preview/proxy-read') {
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body))).toEqual({
          workspaceKey: 'ws1',
          method: 'GET',
          path: '/api/users?limit=20&offset=0',
          appAuthorization: 'Bearer demo',
          appHeaders: { 'x-actor-id': 'admin' },
        });
        return Response.json({
          status: 200,
          ok: true,
          durationMs: 14,
          contentType: 'application/json',
          bodyText: '{"items":[{"id":1,"email":"a@example.com"}],"total":1}',
          redirected: false,
          redirectLocation: null,
        });
      }
      throw new Error(`Unexpected path: ${url.pathname}`);
    };

    const health = await appStudioApi.health();
    expect(health.read_only).toBeUndefined();

    const settings = await appStudioApi.getSettings('/repo/app');
    expect(settings.protected_env_keys).toEqual([]);

    const dbStatus = await appStudioApi.getDatabaseStatus('/repo/app');
    expect(dbStatus.engine).toBe('unsupported');
    expect(dbStatus.read_only_override).toBe(true);

    const authz = await appStudioApi.getAuthorization('/repo/app', 's1');
    expect(authz.routes[0]?.cells.admin).toBe('all');

    const logs = await appStudioApi.getBackendLogs({ level: 'error', limit: 50 });
    expect(logs.entries[0]?.level).toBe('error');

    const readRes = await appStudioApi.previewRead({
      workspaceKey: 'ws1',
      method: 'GET',
      path: '/api/users?limit=20&offset=0',
      appAuthorization: 'Bearer demo',
      appHeaders: { 'x-actor-id': 'admin' },
    });
    expect(readRes.ok).toBe(true);
    expect(readRes.redirected).toBe(false);
  });

  test('useAppStudioDiagnosticsStore is fail-closed, bypasses stale in-flight health on force, and clears on runtime/project switch', async () => {
    let readOnlyValue: boolean | null = null;
    const ReadOnlyProbe = () => {
      readOnlyValue = useStudioReadOnly();
      return null;
    };
    const mounted = mountWithI18n(() => React.createElement(ReadOnlyProbe));
    try {
      expect(useAppStudioDiagnosticsStore.getState().studioHealthStatus).toBe('idle');
      expect(readOnlyValue).toBe(true);

      let resolveFirst: ((res: Response) => void) | null = null;
      let resolveSecond: ((res: Response) => void) | null = null;
      let callCount = 0;
      handler = () => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return new Promise<Response>((resolve) => {
          resolveSecond = resolve;
        });
      };

      let firstLoad!: Promise<Awaited<ReturnType<typeof appStudioApi.health>> | null>;
      await act(async () => {
        firstLoad = useAppStudioDiagnosticsStore.getState().loadStudioHealth();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(useAppStudioDiagnosticsStore.getState().studioHealthStatus).toBe('loading');
      expect(callCount).toBe(1);
      expect(readOnlyValue).toBe(true);

      let forcedLoad!: Promise<Awaited<ReturnType<typeof appStudioApi.health>> | null>;
      await act(async () => {
        forcedLoad = useAppStudioDiagnosticsStore.getState().loadStudioHealth({ force: true });
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(callCount).toBe(2);

      await act(async () => {
        resolveSecond?.(Response.json({ ok: true, status: 'ok', read_only: false }));
        await forcedLoad;
      });
      expect(useAppStudioDiagnosticsStore.getState().studioHealthStatus).toBe('loaded');
      expect(useAppStudioDiagnosticsStore.getState().studioReadOnly).toBe(false);
      expect(readOnlyValue).toBe(false);

      await act(async () => {
        resolveFirst?.(Response.json({ ok: true, status: 'ok', read_only: true }));
        await firstLoad;
      });
      expect(useAppStudioDiagnosticsStore.getState().studioReadOnly).toBe(false);
      expect(readOnlyValue).toBe(false);

      const scopeA = buildDiagnosticsScopeKey('/repo/app', 's1');
      const scopeAWorktree = buildDiagnosticsScopeKey('/repo/app/wt-1', 's2');
      const scopeB = buildDiagnosticsScopeKey('/repo/other', 's3');
      const store = useAppStudioDiagnosticsStore.getState();
      store.recordRuntimeError(scopeA, {
        kind: 'error',
        message: 'Boom A',
        previewPath: '/',
        occurredAt: 1,
      });
      store.recordRuntimeError(scopeAWorktree, {
        kind: 'error',
        message: 'Boom WT',
        previewPath: '/',
        occurredAt: 2,
      });
      store.recordRuntimeError(scopeB, {
        kind: 'error',
        message: 'Boom B',
        previewPath: '/',
        occurredAt: 3,
      });
      store.recordHttpRequest(scopeA, {
        method: 'GET',
        url: '/api/a',
        pathname: '/api/a',
        sameOrigin: true,
        status: 500,
        ok: false,
        durationMs: 10,
        timestamp: 4,
        route: '/',
      });
      store.recordHttpRequest(scopeB, {
        method: 'GET',
        url: '/api/b',
        pathname: '/api/b',
        sameOrigin: true,
        status: 200,
        ok: true,
        durationMs: 5,
        timestamp: 5,
        route: '/',
      });

      useAppStudioDiagnosticsStore.getState().clearProjectDiagnostics('/repo/app');
      expect(useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope[scopeA]).toBeUndefined();
      expect(useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope[scopeAWorktree]).toBeUndefined();
      expect(useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope[scopeB]).toHaveLength(1);
      expect(useAppStudioDiagnosticsStore.getState().recordedRequestsByScope[scopeA]).toBeUndefined();
      expect(useAppStudioDiagnosticsStore.getState().recordedRequestsByScope[scopeB]).toHaveLength(1);

      act(() => {
        switchRuntimeEndpoint({ apiBaseUrl: 'https://other-runtime.test', runtimeKey: 'other' });
      });
      expect(useAppStudioDiagnosticsStore.getState().studioHealthStatus).toBe('idle');
      expect(useAppStudioDiagnosticsStore.getState().studioReadOnly).toBeNull();
      expect(useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope).toEqual({});
      expect(useAppStudioDiagnosticsStore.getState().recordedRequestsByScope).toEqual({});
      expect(readOnlyValue).toBe(true);

      handler = () => Response.json({ ok: false, error: 'down' }, { status: 503 });
      await act(async () => {
        await useAppStudioDiagnosticsStore.getState().loadStudioHealth({ force: true });
      });
      expect(useAppStudioDiagnosticsStore.getState().studioHealthStatus).toBe('error');
      expect(readOnlyValue).toBe(true);

      handler = () => Response.json({ ok: true, status: 'ok' });
      await act(async () => {
        await useAppStudioDiagnosticsStore.getState().loadStudioHealth({ force: true });
      });
      expect(useAppStudioDiagnosticsStore.getState().studioHealthStatus).toBe('loaded');
      expect(useAppStudioDiagnosticsStore.getState().studioReadOnly).toBeNull();
      expect(readOnlyValue).toBe(true);
    } finally {
      mounted.unmount();
      switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: 'local' });
    }
  });

  test('useAppStudioDiagnosticsStore caps recorded requests at the latest 50 per scope', () => {
    const scope = buildDiagnosticsScopeKey('/repo/app', 'cap-test');
    const store = useAppStudioDiagnosticsStore.getState();
    for (let index = 1; index <= 65; index += 1) {
      store.recordHttpRequest(scope, {
        method: 'GET',
        url: `/api/items/${index}`,
        pathname: `/api/items/${index}`,
        sameOrigin: true,
        status: 200,
        ok: true,
        durationMs: index,
        timestamp: index,
        route: '/',
      });
    }
    const recorded = useAppStudioDiagnosticsStore.getState().recordedRequestsByScope[scope] ?? [];
    expect(recorded).toHaveLength(50);
    expect(recorded[0]?.pathname).toBe('/api/items/16');
    expect(recorded[49]?.pathname).toBe('/api/items/65');
  });

  test('useEnsureStudioHealth re-fetches /api/fda/health when switching runtimes while mounted', async () => {
    let healthCalls = 0;
    handler = (url) => {
      if (url.pathname === '/api/fda/health') {
        healthCalls += 1;
        return Response.json({
          ok: true,
          status: 'ok',
          read_only: healthCalls === 1,
        });
      }
      return Response.json({ ok: true });
    };
    const HealthProbe = () => {
      useEnsureStudioHealth(true);
      return null;
    };
    const mounted = mountWithI18n(() => React.createElement(HealthProbe));
    try {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(healthCalls).toBe(1);
      expect(useAppStudioDiagnosticsStore.getState().studioReadOnly).toBe(true);

      await act(async () => {
        switchRuntimeEndpoint({ apiBaseUrl: 'https://second-runtime.test', runtimeKey: 'second' });
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(healthCalls).toBe(2);
      expect(useAppStudioDiagnosticsStore.getState().studioHealthStatus).toBe('loaded');
      expect(useAppStudioDiagnosticsStore.getState().studioReadOnly).toBe(false);
    } finally {
      mounted.unmount();
      switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: 'local' });
    }
  });

  test('useStudioAppUsers clears stale users when switching identity or page and on 403 error', async () => {
    let resolvePageB: ((res: Response) => void) | null = null;
    const seenPaths: string[] = [];
    handler = (_url, init) => {
      const payload = JSON.parse(String(init?.body ?? '{}'));
      const path = String(payload.path ?? '');
      seenPaths.push(path);
      const auth = String(payload.appAuthorization ?? '');
      if (auth === 'Bearer admin-token' && path.includes('skip=0') && path.includes('limit=20')) {
        return Response.json({
          status: 200,
          ok: true,
          durationMs: 4,
          contentType: 'application/json',
          bodyText: '{"items":[{"id":1,"email":"admin@example.com"}],"total":2}',
          redirected: false,
          redirectLocation: null,
        });
      }
      if (auth === 'Bearer admin-token' && path.includes('skip=20') && path.includes('limit=20')) {
        return new Promise<Response>((resolve) => {
          resolvePageB = resolve;
        });
      }
      return Response.json({
        status: 403,
        ok: false,
        durationMs: 4,
        contentType: 'application/json',
        bodyText: '{"detail":"forbidden"}',
        redirected: false,
        redirectLocation: null,
      });
    };

    const users: Box<ReturnType<typeof useStudioAppUsers>> = { current: null };
    const Probe = (props: { token: string; offset: number }) => {
      users.current = useStudioAppUsers({
        enabled: true,
        workspaceKey: 'ws1',
        path: '/api/users',
        limit: 20,
        offset: props.offset,
        appAuthorization: props.token,
      });
      return null;
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          React.createElement(
            I18nProvider,
            null,
            React.createElement(Probe, { token: 'Bearer admin-token', offset: 0 }),
          ),
        );
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(users.current?.status).toBe('loaded');
      expect(users.current?.users.map((entry) => entry.email)).toEqual(['admin@example.com']);

      await act(async () => {
        root.render(
          React.createElement(
            I18nProvider,
            null,
            React.createElement(Probe, { token: 'Bearer admin-token', offset: 20 }),
          ),
        );
      });
      expect(users.current?.status).toBe('loading');
      expect(users.current?.users).toEqual([]);

      await act(async () => {
        resolvePageB?.(
          Response.json({
            status: 200,
            ok: true,
            durationMs: 4,
            contentType: 'application/json',
            bodyText: '{"items":[{"id":2,"email":"page2@example.com"}],"total":2}',
            redirected: false,
            redirectLocation: null,
          }),
        );
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(users.current?.users.map((entry) => entry.email)).toEqual(['page2@example.com']);

      await act(async () => {
        root.render(
          React.createElement(
            I18nProvider,
            null,
            React.createElement(Probe, { token: 'Bearer viewer-token', offset: 20 }),
          ),
        );
      });
      expect(users.current?.users).toEqual([]);

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(users.current?.status).toBe('error');
      expect(users.current?.users).toEqual([]);
      expect(users.current?.error).toContain('403');
      expect(seenPaths[0]).toBe('/api/users?skip=0&limit=20');
      expect(seenPaths[1]).toBe('/api/users?skip=20&limit=20');
      expect(seenPaths.every((entry) => !entry.includes('offset='))).toBe(true);
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  });

  interface Box<T> {
    current: T | null;
  }

  test('useStudioTablesList keeps previously loaded tables on transient error', async () => {
    let failTables = false;
    handler = (url) => {
      if (url.pathname === '/api/fda/studio/data/tables') {
        if (failTables) {
          return Response.json({ ok: false, error: 'temporary outage' }, { status: 503 });
        }
        return Response.json({
          schema_version: '1',
          tables: [
            {
              table_name: 'users',
              source_kind: 'orm_ast',
              source_file: 'models.py',
              primary_keys: ['id'],
              columns: [{ name: 'id', type: 'integer', nullable: false, primary_key: true }],
            },
          ],
        });
      }
      throw new Error(`Unexpected path: ${url.pathname}`);
    };

    const latest: Box<ReturnType<typeof useStudioTablesList>> = { current: null };
    const Probe = () => {
      latest.current = useStudioTablesList({ enabled: true, targetDirectory: '/repo/app' });
      return null;
    };
    const mounted = mountWithI18n(() => React.createElement(Probe));
    try {
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(latest.current?.status).toBe('loaded');
      expect(latest.current?.tables.map((t) => t.table_name)).toEqual(['users']);

      failTables = true;
      await act(async () => {
        latest.current?.refresh();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(latest.current?.status).toBe('error');
      expect(latest.current?.error).toContain('temporary outage');
      expect(latest.current?.tables.map((t) => t.table_name)).toEqual(['users']);
    } finally {
      mounted.unmount();
    }
  });

  test('useStudioTestIdentities exposes explicit status/error, useStudioBackendLogs polls with everyDelay(4000) per scope, and useStudioAppUsers blocks redirects and malformed JSON', async () => {
    const intervalDelays: number[] = [];
    const originalSetInterval = Object.getOwnPropertyDescriptor(window, 'setInterval');
    const originalClearInterval = Object.getOwnPropertyDescriptor(window, 'clearInterval');
    Object.defineProperty(window, 'setInterval', {
      configurable: true,
      writable: true,
      value: (_cb: TimerHandler, delay?: number) => {
        intervalDelays.push(Number(delay));
        return 1;
      },
    });
    Object.defineProperty(window, 'clearInterval', {
      configurable: true,
      writable: true,
      value: () => {},
    });

    let identitiesFail = true;
    let usersMode: 'ok' | 'redirect' | 'bad_json' = 'ok';
    const seenLogCalls: string[] = [];
    handler = (url) => {
      if (url.pathname === '/api/fda/studio/preview-auth') {
        if (identitiesFail) {
          return Response.json({ ok: false, error: 'auth unavailable' }, { status: 500 });
        }
        return Response.json({
          schema_version: '1',
          preview_port: 5173,
          actors: [{ actor_id: 'admin', label: 'Admin', role: 'admin', available: true, authenticated: true }],
          selected_actor_id: 'admin',
          authenticated: true,
          headers: {},
          storage_state: {},
        });
      }
      if (url.pathname === '/api/app-studio/backend-logs') {
        seenLogCalls.push(url.search);
        return Response.json({
          exists: true,
          truncated: false,
          totalLines: 1,
          entries: [{ id: 1, raw: 'INFO started', level: 'info', timestamp: null }],
        });
      }
      if (url.pathname === '/api/app-studio/preview/proxy-read') {
        if (usersMode === 'redirect') {
          return Response.json({
            status: 302,
            ok: false,
            durationMs: 5,
            contentType: '',
            bodyText: '',
            redirected: true,
            redirectLocation: 'https://evil.example/steal',
          });
        }
        if (usersMode === 'bad_json') {
          return Response.json({
            status: 200,
            ok: true,
            durationMs: 5,
            contentType: 'application/json',
            bodyText: '{not-json',
            redirected: false,
            redirectLocation: null,
          });
        }
        return Response.json({
          status: 200,
          ok: true,
          durationMs: 8,
          contentType: 'application/json',
          bodyText: '{"users":[{"id":7,"email":"u@example.com"}],"count":1}',
          redirected: false,
          redirectLocation: null,
        });
      }
      throw new Error(`Unexpected path: ${url.pathname}`);
    };

    const identities: Box<ReturnType<typeof useStudioTestIdentities>> = { current: null };
    const logs: Box<ReturnType<typeof useStudioBackendLogs>> = { current: null };
    const users: Box<ReturnType<typeof useStudioAppUsers>> = { current: null };

    const Probe = (props: { sliceId: string | null }) => {
      identities.current = useStudioTestIdentities({ enabled: true, targetDirectory: '/repo/app' });
      logs.current = useStudioBackendLogs({
        enabled: true,
        targetDirectory: '/repo/app',
        sliceId: props.sliceId,
        level: 'info',
        limit: 100,
      });
      users.current = useStudioAppUsers({
        enabled: true,
        workspaceKey: 'ws1',
        path: '/api/users',
        limit: 20,
        offset: 0,
      });
      return null;
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    try {
      await act(async () => {
        root.render(React.createElement(I18nProvider, null, React.createElement(Probe, { sliceId: 's1' })));
      });
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(identities.current?.status).toBe('error');
      expect(identities.current?.error).toContain('auth unavailable');
      expect(logs.current?.scopeKey).toBe('/repo/app::s1');
      expect(intervalDelays).toContain(4000);
      expect(users.current?.status).toBe('loaded');
      expect(users.current?.users[0]?.email).toBe('u@example.com');
      expect(users.current?.page?.total).toBe(1);

      identitiesFail = false;
      usersMode = 'redirect';
      await act(async () => {
        identities.current?.refresh();
        users.current?.refresh();
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(identities.current?.status).toBe('loaded');
      expect(identities.current?.actors).toHaveLength(1);
      expect(users.current?.status).toBe('error');
      expect(users.current?.error).toContain('https://evil.example/steal');

      usersMode = 'bad_json';
      await act(async () => {
        users.current?.refresh();
        root.render(React.createElement(I18nProvider, null, React.createElement(Probe, { sliceId: 's2' })));
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(users.current?.status).toBe('error');
      expect(logs.current?.scopeKey).toBe('/repo/app::s2');
      expect(seenLogCalls.length).toBeGreaterThanOrEqual(2);
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
      if (originalSetInterval) Object.defineProperty(window, 'setInterval', originalSetInterval);
      else Reflect.deleteProperty(window, 'setInterval');
      if (originalClearInterval) Object.defineProperty(window, 'clearInterval', originalClearInterval);
      else Reflect.deleteProperty(window, 'clearInterval');
    }
  });

  test('sanitizeRecordedUrl redacts sensitive params and recognizes hosted previewOrigin as same-origin', () => {
    const hosted = sanitizeRecordedUrl(
      'https://preview.hosted.example/api/orders?token=a&secret=b&password=c&passwd=d&auth=e&key=f&cookie=g&session=h&sig=i&signature=j&apiKey=k&sessionId=l&page=2#frag',
      ['https://preview.hosted.example'],
    );
    expect(hosted).toEqual({
      url: '/api/orders?token=[redacted]&secret=[redacted]&password=[redacted]&passwd=[redacted]&auth=[redacted]&key=[redacted]&cookie=[redacted]&session=[redacted]&sig=[redacted]&signature=[redacted]&apiKey=[redacted]&sessionId=[redacted]&page=2',
      pathname: '/api/orders',
      sameOrigin: true,
      internal: false,
    });

    const external = sanitizeRecordedUrl(
      'https://other.example/hook?webhookSig=xyz&ok=1',
      ['https://preview.hosted.example'],
    );
    expect(external).toEqual({
      url: 'https://other.example/hook?webhookSig=[redacted]&ok=1',
      pathname: '/hook',
      sameOrigin: false,
      internal: false,
    });

    const internal = sanitizeRecordedUrl('/__vite_ping', ['https://preview.hosted.example']);
    expect(internal?.internal).toBe(true);

    expect(sanitizeRecordedUrl('javascript:alert(1)', ['https://preview.hosted.example'])).toBeNull();
  });

  test('normalizePreviewSourcePath and formatDbEngineLabel normalize paths and resolve engine labels via i18n', () => {
    expect(
      normalizePreviewSourcePath('http://127.0.0.1:5173/__app_preview/ws1/src/App.tsx?t=123'),
    ).toBe('src/App.tsx');
    expect(normalizePreviewSourcePath('/@fs/workspace/frontend/src/App.tsx')).toBe(
      'frontend/src/App.tsx',
    );
    expect(
      normalizePreviewSourcePath('/@fs/Users/dev/my-app/src/main.tsx', '/Users/dev/my-app'),
    ).toBe('src/main.tsx');
    expect(
      normalizePreviewSourcePath(
        '/@fs/workspace/.worktrees/shop-app/cart-coupon/frontend/src/Orders.tsx?t=1',
        '/workspace/.worktrees/shop-app/cart-coupon',
      ),
    ).toBe('frontend/src/Orders.tsx');

    let labels: string[] = [];
    const Probe = () => {
      const { t } = useI18n();
      labels = [
        formatDbEngineLabel('postgresql', t),
        formatDbEngineLabel('mysql', t),
        formatDbEngineLabel('sqlite', t),
        formatDbEngineLabel('unconfigured', t),
        formatDbEngineLabel('unsupported', t),
      ];
      return null;
    };
    const mounted = mountWithI18n(() => React.createElement(Probe));
    try {
      expect(labels.slice(0, 3)).toEqual(['PostgreSQL', 'MySQL', 'SQLite']);
      expect(labels[3]).toBeTruthy();
      expect(labels[4]).toBeTruthy();
      expect(labels[3]).not.toBe('unconfigured');
      expect(labels[4]).not.toBe('unsupported');
    } finally {
      mounted.unmount();
    }
  });

  test('useEnsureStudioSettings refetches on runtime switch, useStudioAppUsers clears stale 404 before network failure, and useSafePreviewReplay ignores cross-runtime responses', async () => {
    let settingsCalls = 0;
    let usersPhase: 'not-found' | 'network-error' = 'not-found';
    let resolveReplay: ((res: Response) => void) | null = null;
    let replayAborted = false;

    handler = (url, init) => {
      if (url.pathname === '/api/fda/studio/settings') {
        settingsCalls += 1;
        return Response.json({
          schema_version: '1',
          env_path: '.env',
          env_vars: {},
          env_entries: [],
          missing_env_keys: settingsCalls === 1 ? ['FIRST_KEY'] : ['SECOND_KEY'],
          protected_env_keys: [],
          design_md_path: 'DESIGN.md',
          tokens_css_path: 'tokens.css',
          theme_preset: 'editorial',
          theme_tokens: {},
          design_md: '',
          tokens_css: '',
          available_presets: [],
          outbounds: [],
          mock_sandbox: {},
          webhook_deliveries: [],
        });
      }
      if (url.pathname === '/api/app-studio/preview/proxy-read') {
        const payload = JSON.parse(String(init?.body ?? '{}'));
        if (String(payload.path ?? '').includes('/users')) {
          if (usersPhase === 'not-found') {
            return Response.json({
              status: 404,
              ok: false,
              durationMs: 3,
              contentType: 'application/json',
              bodyText: '{"detail":"Not Found"}',
              redirected: false,
              redirectLocation: null,
            });
          }
          return Response.json({ error: 'bad gateway' }, { status: 502 });
        }
        return new Promise<Response>((resolve) => {
          resolveReplay = resolve;
          init?.signal?.addEventListener('abort', () => {
            replayAborted = true;
          });
        });
      }
      return Response.json({ ok: true });
    };

    const latestUsersRef = React.createRef<ReturnType<typeof useStudioAppUsers>>();
    const latestReplayRef = React.createRef<ReturnType<typeof useSafePreviewReplay>>();

    const Probe = () => {
      useEnsureStudioSettings(true, '/repo/app');
      latestUsersRef.current = useStudioAppUsers({
        enabled: true,
        workspaceKey: 'ws-1',
        path: '/api/v1/users/',
        limit: 20,
        offset: 0,
        appAuthorization: 'Bearer tok',
      });
      latestReplayRef.current = useSafePreviewReplay('/repo/app::s1');
      return null;
    };

    useAppStudioStageStore.getState().resetStageStateForTests();
    const mounted = mountWithI18n(() => React.createElement(Probe));
    try {
      await act(async () => {
        for (let i = 0; i < 6; i += 1) await Promise.resolve();
      });
      expect(settingsCalls).toBe(1);
      expect(useAppStudioStageStore.getState().settingsByDir['/repo/app']?.missing_env_keys).toEqual([
        'FIRST_KEY',
      ]);
      expect(latestUsersRef.current?.notFound).toBe(true);
      expect(latestUsersRef.current?.httpStatus).toBe(404);

      usersPhase = 'network-error';
      await act(async () => {
        latestUsersRef.current?.refresh();
        for (let i = 0; i < 6; i += 1) await Promise.resolve();
      });
      expect(latestUsersRef.current?.status).toBe('error');
      expect(latestUsersRef.current?.notFound).toBe(false);
      expect(latestUsersRef.current?.httpStatus).toBeNull();

      await act(async () => {
        latestReplayRef.current?.startReplay({
          requestId: 'req-rt-1',
          workspaceKey: 'ws-1',
          method: 'GET',
          path: '/api/v1/orders',
          errorFallback: 'Replay failed',
        });
        for (let i = 0; i < 4; i += 1) await Promise.resolve();
      });
      expect(latestReplayRef.current?.activeReplay?.status).toBe('loading');
      expect(Boolean(resolveReplay)).toBe(true);

      await act(async () => {
        switchRuntimeEndpoint({ apiBaseUrl: 'https://second-runtime.test', runtimeKey: 'rt-2' });
        for (let i = 0; i < 6; i += 1) await Promise.resolve();
      });
      expect(replayAborted).toBe(true);
      expect(latestReplayRef.current?.activeReplay).toBeNull();
      expect(settingsCalls).toBe(2);
      expect(useAppStudioStageStore.getState().settingsByDir['/repo/app']?.missing_env_keys).toEqual([
        'SECOND_KEY',
      ]);

      await act(async () => {
        resolveReplay?.(
          Response.json({
            status: 200,
            ok: true,
            durationMs: 5,
            contentType: 'application/json',
            bodyText: '{"leaked":true}',
            redirected: false,
            redirectLocation: null,
          }),
        );
        for (let i = 0; i < 4; i += 1) await Promise.resolve();
      });
      expect(latestReplayRef.current?.activeReplay).toBeNull();
    } finally {
      mounted.unmount();
      switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: 'local' });
      useAppStudioStageStore.getState().resetStageStateForTests();
    }
  });
});
