import { createProjectIdFromPath } from '@/lib/projectId';
import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { z } from 'zod';

const projectId = createProjectIdFromPath('/workspace/shop-app');
const dom = new Window({ url: 'https://local.test/' });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  localStorage: dom.localStorage,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Node: dom.Node,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
};

const previous = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries(globals)) {
  previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

for (const prop of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth'] as const) {
  Object.defineProperty(dom.HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 400,
  });
}

const intakeBodySchema = z.object({
  project_dir: z.string(),
  first_message: z.string(),
  main_session_id: z.string().optional(),
});

let intakeCalls: Array<z.infer<typeof intakeBodySchema>> = [];
let requirementsRequestCount = 0;

const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, 'https://local.test/');

  if (url.pathname === '/api/fs/list') {
    const dir = url.searchParams.get('path') ?? '';
    if (dir === '/workspace/shop-app') {
      return Response.json({
        entries: [
          { name: 'frontend', isDirectory: true },
          { name: '.fda', isDirectory: true },
        ],
      });
    }
    if (dir === '/workspace/shop-app/frontend') {
      return Response.json({ entries: [{ name: 'package.json', isFile: true }] });
    }
    return Response.json({ entries: [] });
  }

  if (url.pathname === '/api/fda/projects/requirements') {
    requirementsRequestCount += 1;
    return Response.json({
      schema_version: '1',
      project_dir: '/workspace/shop-app',
      project_name: 'shop-app',
      worktrees_bucket: '/workspace/.worktrees/shop-app',
      active: [
        {
          slice_id: 'cart-coupon',
          title: '购物车优惠券',
          requirement: '增加优惠券',
          track: 'feature',
          scope: 'fullstack',
          status: 'preview_ready',
          lifecycle: 'verified',
          worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
          branch: 'slice/cart-coupon',
          main_session_id: 'ses-cart-main',
          preview_ready: true,
          preview_dirty: true,
          fast_verify_passed: true,
          deep_acceptance_passed: false,
          archived: false,
        },
        {
          slice_id: 'checkout-fix',
          title: '修复结算超时',
          requirement: '修复 500',
          track: 'bugfix',
          scope: 'backend',
          status: 'finalized',
          lifecycle: 'finalized',
          worktree_dir: '/workspace/.worktrees/shop-app/checkout-fix',
          branch: 'slice/checkout-fix',
          main_session_id: 'ses-checkout-main',
          preview_ready: false,
          preview_dirty: false,
          fast_verify_passed: false,
          deep_acceptance_passed: false,
          archived: false,
        },
      ],
      archived: [
        {
          slice_id: 'auth-login',
          title: '用户登录认证',
          requirement: '登录鉴权',
          track: 'feature',
          scope: 'fullstack',
          status: 'finalized',
          lifecycle: 'finalized',
          worktree_dir: '/workspace/.worktrees/shop-app/auth-login',
          branch: 'slice/auth-login',
          main_session_id: 'ses-auth-main',
          preview_ready: true,
          preview_dirty: false,
          fast_verify_passed: true,
          deep_acceptance_passed: true,
          archived: true,
        },
      ],
    });
  }

  if (url.pathname === '/api/fda/projects/warmup') {
    return Response.json({ ok: true, status: 'ready', project_dir: '/workspace/shop-app' });
  }

  if (url.pathname === '/api/fda/studio/slices/intake') {
    const body = intakeBodySchema.parse(JSON.parse(String(init?.body ?? '{}')));
    intakeCalls.push(body);
    return Response.json({
      ok: true,
      slice_id: 'wishlist',
      title: '增加商品收藏夹',
      scope: 'fullstack',
      track: 'feature',
      worktree_dir: '/workspace/.worktrees/shop-app/wishlist',
      draft_intent_path: '.fda/drafts/wishlist/intent.json',
      draft_c4_path: '.fda/drafts/wishlist/intent.c4',
    });
  }

  if (url.pathname === '/api/config/settings') {
    return Response.json({
      projects: [{ id: projectId, path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: projectId,
    });
  }

  if (url.pathname === '/api/fs/home') {
    return Response.json({ home: '/workspace', chatsRoot: '/workspace/chats' });
  }

  if (url.pathname === '/api/fs/directory-stats') {
    return Response.json({ results: [] });
  }

  return Response.json({ ok: true });
});

const { createRoot } = await import('react-dom/client');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { AppStudioRequirementSwitcher } = await import('./AppStudioHeaderControls');
const { I18nProvider } = await import('@/lib/i18n');
const { RequirementTreeSidebar } = await import('./RequirementTreeSidebar');
const { useHostedNewViewStore } = await import('../portal/hostedNewViewState');

let mountedRoot: Root | null = null;
let container: HTMLDivElement | null = null;

function queryButton(root: ParentNode | null | undefined, selector: string): HTMLButtonElement | null {
  const node = root?.querySelector(selector);
  return node instanceof dom.HTMLButtonElement ? node : null;
}

function queryInput(root: ParentNode | null | undefined, selector: string): HTMLInputElement | null {
  const node = root?.querySelector(selector);
  return node instanceof dom.HTMLInputElement ? node : null;
}

afterAll(() => {
  fetchSpy.mockRestore();
  for (const [key] of Object.entries(globals)) {
    const desc = previous.get(key);
    if (desc) Object.defineProperty(globalThis, key, desc);
    else Reflect.deleteProperty(globalThis, key);
  }
  void dom.happyDOM.close();
});

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 40; i += 1) {
      await Promise.resolve();
    }
  });
}

describe('RequirementTreeSidebar & AppStudioHeaderControls', () => {
  beforeEach(() => {
    intakeCalls = [];
    requirementsRequestCount = 0;
    dom.localStorage.clear();
    useAppStudioStore.getState().resetStudioStateForTests();
    useProjectsStore.setState({
      projects: [{ id: projectId, path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: projectId,
    });
    useGlobalSessionsStore.setState({
      activeSessions: [],
      archivedSessions: [],
      entityById: new Map(),
    });
    const host = document.createElement('div');
    document.body.appendChild(host);
    container = host;
    mountedRoot = createRoot(host);
  });

  afterEach(async () => {
    if (mountedRoot) {
      await act(async () => {
        mountedRoot?.unmount();
      });
      mountedRoot = null;
    }
    container?.remove();
    container = null;
  });

  test('renders requirement tree, selects requirements, toggles archive, and submits new requirement intake', async () => {
    await act(async () => {
      mountedRoot?.render(<I18nProvider><RequirementTreeSidebar isVisible /></I18nProvider>);
    });
    await flushMicrotasks();

    const text = container?.textContent ?? '';
    expect(text).toContain('shop-app');
    expect(text).toContain('全局对话（快速微调）');
    expect(text).toContain('+ 新需求');
    expect(text).toContain('购物车优惠券');
    expect(text).toContain('修复结算超时');
    expect(text).toContain('Awaiting merge');
    expect(text).toContain('Archive (1)');
    expect(text).not.toContain('用户登录认证');

    const archiveToggle = queryButton(container, `[data-archived-toggle="${projectId}"]`);
    expect(archiveToggle).not.toBeNull();
    await act(async () => {
      archiveToggle?.click();
    });
    expect(container?.textContent).toContain('用户登录认证');

    const cartBtn = queryButton(container, '[data-requirement-slice-id="cart-coupon"]');
    expect(cartBtn).not.toBeNull();
    expect(cartBtn?.querySelector('[title="Needs rechecking"]')?.textContent).toBe('Needs rechecking');
    await act(async () => {
      cartBtn?.click();
    });
    expect(useAppStudioStore.getState().activeSliceId).toBe('cart-coupon');
    expect(useAppStudioStore.getState().activeTargetDirectory).toBe('/workspace/.worktrees/shop-app/cart-coupon');
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses-cart-main');

    const newReqBtn = queryButton(container, `[data-new-requirement-trigger="${projectId}"]`);
    expect(newReqBtn).not.toBeNull();
    await act(async () => {
      newReqBtn?.click();
    });

    const draftInput = queryInput(container, 'input[placeholder*="一句话描述新需求"]');
    expect(draftInput).not.toBeNull();
    const form = draftInput?.closest('form');
    const submitBtn = queryButton(form, 'button[type="submit"]');
    expect(form).not.toBeNull();
    expect(submitBtn).not.toBeNull();

    await act(async () => {
      const valueSetter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
      valueSetter?.call(draftInput, '增加商品收藏夹');
      draftInput?.dispatchEvent(new Event('input', { bubbles: true }));
      draftInput?.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await act(async () => {
      submitBtn?.click();
    });
    await flushMicrotasks();

    expect(intakeCalls).toEqual([
      { project_dir: '/workspace/shop-app', first_message: '增加商品收藏夹' },
    ]);
    expect(useAppStudioStore.getState().activeSliceId).toBe('wishlist');
    expect(useAppStudioStore.getState().activeTargetDirectory).toBe('/workspace/.worktrees/shop-app/wishlist');
  });

  test('hosted search reveals an archived requirement and clearing search restores the collapsed archive', async () => {
    const originalUrl = dom.location.href;
    dom.happyDOM.setURL('http://aba1-studio.localhost/');
    try {
      await act(async () => {
        mountedRoot?.render(<I18nProvider><RequirementTreeSidebar isVisible /></I18nProvider>);
      });
      await flushMicrotasks();
      const input = queryInput(container, '[data-session-search-input] input');
      expect(input).not.toBeNull();
      const search = async (query: string) => {
        await act(async () => {
          const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
          setter?.call(input, query);
          input?.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
      };
      const result = () => queryButton(container, '[data-requirement-slice-id="auth-login"]');
      expect(result()).toBeNull();
      await search('用户登录认证');
      expect(result()?.textContent).toContain('用户登录认证');
      await search('');
      expect(result()).toBeNull();
    } finally {
      dom.happyDOM.setURL(originalUrl);
      await act(async () => {
        useHostedNewViewStore.setState(useHostedNewViewStore.getInitialState());
      });
    }
  });

  test('returning to New clears the highlight on an expanded archived requirement', async () => {
    const originalUrl = dom.location.href;
    dom.happyDOM.setURL('http://aba1-studio.localhost/');
    try {
      await act(async () => {
        mountedRoot?.render(<I18nProvider><RequirementTreeSidebar isVisible /></I18nProvider>);
      });
      await flushMicrotasks();
      await act(async () => {
        queryButton(container, '[data-archived-toggle]')?.click();
      });
      const archived = queryButton(container, '[data-requirement-slice-id="auth-login"]');
      await act(async () => {
        archived?.click();
      });
      expect(archived?.getAttribute('aria-current')).toBe('page');

      const newNav = queryButton(container, '[data-hosted-new-nav]');
      await act(async () => {
        newNav?.click();
      });
      expect(newNav?.getAttribute('aria-current')).toBe('page');
      expect(archived?.hasAttribute('aria-current')).toBe(false);
    } finally {
      dom.happyDOM.setURL(originalUrl);
      await act(async () => {
        useHostedNewViewStore.setState(useHostedNewViewStore.getInitialState());
      });
    }
  });

  test('renders requirement switcher without legacy mode toggle', async () => {
    await act(async () => {
      mountedRoot?.render(
        <TooltipProvider delay={400} closeDelay={0} timeout={300}>
          <div>
            <AppStudioRequirementSwitcher />
          </div>
        </TooltipProvider>,
      );
    });
    await flushMicrotasks();

    expect(queryButton(container, '[data-app-studio-mode-toggle="true"]')).toBeNull();
    expect(container?.querySelector('[data-app-studio-header-switcher="true"]')?.textContent).toContain('shop-app');
  });

  test('deduplicates requirements fetches across multi-mounted sync callers and expands collapsed project on add requirement', async () => {
    await act(async () => {
      mountedRoot?.render(
        <TooltipProvider delay={400} closeDelay={0} timeout={300}>
          <div>
            <I18nProvider><RequirementTreeSidebar isVisible /></I18nProvider>
          </div>
        </TooltipProvider>,
      );
    });
    await flushMicrotasks();

    expect(requirementsRequestCount).toBe(1);

    await act(async () => {
      useProjectsStore.setState({
        projects: [{ id: projectId, path: '/workspace/shop-app', label: 'shop-app', lastOpenedAt: 123456 }],
        activeProjectId: projectId,
      });
    });
    await flushMicrotasks();

    expect(requirementsRequestCount).toBe(1);

    const refreshBtn = queryButton(container, '[aria-label="Refresh"]');
    expect(refreshBtn).not.toBeNull();
    await act(async () => {
      refreshBtn?.click();
    });
    await flushMicrotasks();

    expect(requirementsRequestCount).toBe(2);

    const collapseToggle = queryButton(container, `[data-project-collapse-toggle="${projectId}"]`);
    expect(collapseToggle).not.toBeNull();
    await act(async () => {
      collapseToggle?.click();
    });
    expect(queryButton(container, `[data-new-requirement-trigger="${projectId}"]`)).toBeNull();

    const headerAddBtn = queryButton(container, `[data-project-add-requirement="${projectId}"]`);
    expect(headerAddBtn).not.toBeNull();
    await act(async () => {
      headerAddBtn?.click();
    });

    expect(useAppStudioStore.getState().collapsedProjectIds[projectId]).toBeFalsy();
    expect(queryInput(container, 'input[placeholder*="一句话描述新需求"]')).not.toBeNull();
  });
});
