import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { z } from 'zod';

const cartPreviewKey = () => resolvePreviewWorkspaceKey('cart-coupon', '/workspace/.worktrees/shop-app/cart-coupon');

const dom = new Window({ url: 'https://local.test/' });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  history: dom.history,
  localStorage: dom.localStorage,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLSelectElement: dom.HTMLSelectElement,
  HTMLButtonElement: dom.HTMLButtonElement,
  SVGElement: dom.SVGElement,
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
    get: () => 600,
  });
}

const DIGEST_API_PASS = 'a'.repeat(64);
const DIGEST_E2E_FAIL = 'b'.repeat(64);
const DIGEST_FUZZ_UNREC = 'c'.repeat(64);
const DIGEST_EXP_FAIL = 'd'.repeat(64);
const DIGEST_AFTER_RUN = 'e'.repeat(64);
const DIGEST_BILLING = 'f'.repeat(64);

const runRequestBodySchema = z.object({
  target_dir: z.string(),
  slice_id: z.string().optional(),
  case_id: z.string().optional(),
  family: z.enum(['all', 'api', 'e2e', 'fuzz', 'exploratory']).optional(),
  source_path: z.string().optional(),
});

interface MockTestFixtureItem {
  id: string;
  case_id: string;
  title: string;
  family: 'api' | 'e2e' | 'fuzz' | 'exploratory';
  module: string;
  outcome: 'passed' | 'failed' | 'unrecorded';
  source_path: string;
  execution_digest: string;
  first_divergence: string | null;
  evidence_summary: string;
  promoted: boolean;
  run_count: number;
}

interface ControlledSseController {
  emit: (event: string, data: { [key: string]: string | number | boolean | null }) => void;
  close: () => void;
  aborted: () => boolean;
}

interface MockTestsHubState {
  getCalls: Array<{ targetDir: string | null; sliceId: string | null }>;
  runCalls: Array<z.infer<typeof runRequestBodySchema>>;
  stopCalls: string[];
  cartItems: MockTestFixtureItem[];
  billingItems: MockTestFixtureItem[];
  holdStreamUntilManualClose: boolean;
  latestStreamController: ControlledSseController | null;
  lastAbortedSignal: boolean;
  autoSseEvents: Array<{ event: string; data: { [key: string]: string | number | boolean | null } }> | null;
  getTestsErrorMessage: string | null;
}

function defaultCartItems(): MockTestFixtureItem[] {
  return [
    {
      id: 'api:apply_coupon_happy:0',
      case_id: 'apply_coupon_happy',
      title: '核销满减优惠券接口通过',
      family: 'api',
      module: 'orders',
      outcome: 'passed',
      source_path: 'qa/slices/cart-coupon/orders.case.yaml:14:2',
      execution_digest: DIGEST_API_PASS,
      first_divergence: null,
      evidence_summary: 'steps=2/2, spans=4',
      promoted: false,
      run_count: 3,
    },
    {
      id: 'e2e:checkout_coupon_flow:1',
      case_id: 'checkout_coupon_flow',
      title: '下单页优惠券联动校验失败',
      family: 'e2e',
      module: 'checkout',
      outcome: 'failed',
      source_path: 'qa/slices/cart-coupon/checkout.fe.case.yaml:28',
      execution_digest: DIGEST_E2E_FAIL,
      first_divergence: 's2: 预期应付金额为 8000 分，实际返回 10000 分',
      evidence_summary: 'HTTP POST /api/v1/orders/checkout -> 200; DOM total mismatch',
      promoted: false,
      run_count: 2,
    },
    {
      id: 'fuzz:POST_api_v1_coupons_apply:2',
      case_id: 'fuzz_POST_api_v1_coupons_apply',
      title: 'Fuzz POST /api/v1/coupons/apply',
      family: 'fuzz',
      module: 'fuzz',
      outcome: 'unrecorded',
      source_path: 'qa/.fda-run/fuzz-report.json',
      execution_digest: DIGEST_FUZZ_UNREC,
      first_divergence: null,
      evidence_summary: '',
      promoted: false,
      run_count: 0,
    },
    {
      id: 'exploratory:negative_amount_probe:3',
      case_id: 'negative_amount_probe',
      title: '探索性负数金额边界探测',
      family: 'exploratory',
      module: 'coupons',
      outcome: 'failed',
      source_path: 'qa/results/exploratory/cart-coupon/probe.case.yaml',
      execution_digest: DIGEST_EXP_FAIL,
      first_divergence: 's1: HTTP 500 Internal Server Error',
      evidence_summary: 'status=failed, anomalies=http_500',
      promoted: true,
      run_count: 1,
    },
  ];
}

function defaultBillingItems(): MockTestFixtureItem[] {
  return [
    {
      id: 'api:billing_invoice_create:0',
      case_id: 'billing_invoice_create',
      title: '生成账单发票成功',
      family: 'api',
      module: 'billing',
      outcome: 'passed',
      source_path: 'qa/slices/billing-ws/billing.case.yaml',
      execution_digest: DIGEST_BILLING,
      first_divergence: null,
      evidence_summary: 'steps=1/1, spans=2',
      promoted: false,
      run_count: 1,
    },
  ];
}

const mockState: MockTestsHubState = {
  getCalls: [],
  runCalls: [],
  stopCalls: [],
  cartItems: defaultCartItems(),
  billingItems: defaultBillingItems(),
  holdStreamUntilManualClose: false,
  latestStreamController: null,
  lastAbortedSignal: false,
  autoSseEvents: null,
  getTestsErrorMessage: null,
};

function resetMockState(): void {
  mockState.getCalls = [];
  mockState.runCalls = [];
  mockState.stopCalls = [];
  mockState.cartItems = defaultCartItems();
  mockState.billingItems = defaultBillingItems();
  mockState.holdStreamUntilManualClose = false;
  mockState.latestStreamController = null;
  mockState.lastAbortedSignal = false;
  mockState.autoSseEvents = null;
  mockState.getTestsErrorMessage = null;
}

function buildProjectionPayload(sliceId: string | null, items: MockTestFixtureItem[]) {
  const countsByFamily = { api: 0, e2e: 0, fuzz: 0, exploratory: 0 };
  const countsByOutcome = { passed: 0, failed: 0, unrecorded: 0 };
  for (const item of items) {
    countsByFamily[item.family] += 1;
    countsByOutcome[item.outcome] += 1;
  }
  return {
    schema_version: '1',
    slice_id: sliceId,
    counts_by_family: countsByFamily,
    counts_by_outcome: countsByOutcome,
    total_count: items.length,
    items,
  };
}

function createImmediateSseResponse(
  events: Array<{ event: string; data: { [key: string]: string | number | boolean | null } }>,
): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const entry of events) {
        controller.enqueue(
          encoder.encode(`event: ${entry.event}\ndata: ${JSON.stringify(entry.data)}\n\n`),
        );
      }
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function createControlledSseResponse(signal?: AbortSignal): Response {
  const encoder = new TextEncoder();
  let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
  let closed = false;
  let signalAborted = Boolean(signal?.aborted);

  const onAbort = () => {
    signalAborted = true;
    mockState.lastAbortedSignal = true;
    if (!closed && streamController) {
      closed = true;
      try {
        streamController.error(new DOMException('Aborted', 'AbortError'));
      } catch {
        void 0;
      }
    }
    notifyWaiters();
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
    },
    cancel() {
      closed = true;
      signal?.removeEventListener('abort', onAbort);
    },
  });

  mockState.latestStreamController = {
    emit(event, data) {
      if (closed || !streamController) return;
      streamController.enqueue(
        encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
      );
      notifyWaiters();
    },
    close() {
      if (closed || !streamController) return;
      closed = true;
      signal?.removeEventListener('abort', onAbort);
      streamController.close();
      notifyWaiters();
    },
    aborted() {
      return signalAborted || Boolean(signal?.aborted);
    },
  };

  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

const stateWaiters = new Set<() => void>();
function notifyWaiters(): void {
  for (const waiter of stateWaiters) {
    waiter();
  }
}

const testProjectId = 'proj-shop';

async function handleMockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, 'https://local.test/');

  if (url.pathname === '/api/session-warming') {
    return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
  }
  if (url.pathname === '/api/config/settings') {
    return Response.json({
      projects: [{ id: testProjectId, path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: testProjectId,
      homeDirectory: '/workspace',
      lastDirectory: '/workspace/shop-app',
    });
  }
  if (url.pathname.endsWith('/location') || url.pathname === '/api/opencode/path') {
    return Response.json({ directory: '/workspace/shop-app', project: { directory: '/workspace/shop-app' } });
  }
  if (url.pathname.endsWith('/home')) {
    return Response.json({ home: '/workspace', chatsRoot: '/workspace/chats' });
  }
  if (url.pathname === '/api/opencode/session' || url.pathname.endsWith('/session')) {
    return Response.json({ data: [] });
  }
  if (url.pathname === '/api/fs/list') {
    return Response.json({ entries: [{ name: 'package.json', isFile: true }] });
  }
  if (url.pathname === '/api/fda/projects/requirements') {
    return Response.json({
      schema_version: '1',
      project_dir: '/workspace/shop-app',
      project_name: 'shop-app',
      worktrees_bucket: '/workspace/.worktrees/shop-app',
      active: [],
      archived: [],
    });
  }
  if (url.pathname === '/api/app-studio/preview/targets') {
    return Response.json({
      targets: [{ workspaceKey: cartPreviewKey(), port: 5173, host: '127.0.0.1', protocol: 'http' }],
    });
  }

  if (url.pathname === '/api/fda/studio/insights') {
    return Response.json({ error: 'Log unavailable' }, { status: 503 });
  }

  if (url.pathname === '/api/fda/studio/tests') {
    const targetDir = url.searchParams.get('targetDir');
    const sliceId = url.searchParams.get('sliceId');
    mockState.getCalls.push({ targetDir, sliceId });
    if (mockState.getTestsErrorMessage) {
      return Response.json({ ok: false, code: 'invalid_target_root', error: mockState.getTestsErrorMessage }, { status: 422 });
    }
    const isBilling = Boolean(targetDir?.includes('billing-ws') || sliceId === 'billing-ws');
    const items = isBilling ? mockState.billingItems : mockState.cartItems;
    return Response.json(buildProjectionPayload(sliceId, items));
  }

  if (url.pathname === '/api/fda/studio/tests/run') {
    const parsed = runRequestBodySchema.parse(JSON.parse(String(init?.body ?? '{}')));
    mockState.runCalls.push(parsed);
    if (mockState.holdStreamUntilManualClose) {
      return createControlledSseResponse(init?.signal ?? undefined);
    }
    const events = mockState.autoSseEvents ?? [
      {
        event: 'run_started',
        data: {
          type: 'run_started',
          run_id: 'run-auto-1',
          slice_id: parsed.slice_id ?? 'cart-coupon',
          family: parsed.family ?? 'all',
          case_id: parsed.case_id ?? null,
          total: 1,
        },
      },
      {
        event: 'case_started',
        data: {
          type: 'case_started',
          run_id: 'run-auto-1',
          id: 'e2e:checkout_coupon_flow:1',
          case_id: 'checkout_coupon_flow',
          title: '下单页优惠券联动校验失败',
          family: 'e2e',
          source_path: 'qa/slices/cart-coupon/checkout.fe.case.yaml:28',
        },
      },
      {
        event: 'case_finished',
        data: {
          type: 'case_finished',
          run_id: 'run-auto-1',
          id: 'e2e:checkout_coupon_flow:1',
          case_id: 'checkout_coupon_flow',
          title: '下单页优惠券联动校验失败',
          family: 'e2e',
          source_path: 'qa/slices/cart-coupon/checkout.fe.case.yaml:28',
          outcome: 'passed',
          duration_ms: 42,
          first_divergence: null,
          evidence_summary: 'steps=3/3, spans=6',
          execution_digest: DIGEST_AFTER_RUN,
        },
      },
      {
        event: 'run_finished',
        data: {
          type: 'run_finished',
          run_id: 'run-auto-1',
          status: 'completed',
          stopped: false,
          passed: 1,
          failed: 0,
          total: 1,
          returncode: 0,
        },
      },
    ];
    return createImmediateSseResponse(events);
  }

  const stopMatch = /^\/api\/fda\/studio\/tests\/runs\/([^/]+)\/stop$/.exec(url.pathname);
  if (stopMatch) {
    const runId = decodeURIComponent(stopMatch[1]);
    mockState.stopCalls.push(runId);
    return Response.json({
      ok: true,
      run_id: runId,
      status: 'stopped',
      lock_released: true,
    });
  }

  return Response.json({ ok: true });
}

const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  try {
    return await handleMockFetch(input, init);
  } finally {
    queueMicrotask(notifyWaiters);
  }
});

const { resolvePreviewWorkspaceKey } = await import('@/stores/appStudioStageHelpers');
const { createRoot } = await import('react-dom/client');
const { I18nProvider, useI18nStore } = await import('@/lib/i18n');
const { appStudioApi, AppStudioApiError } = await import('@/lib/app-studio/apiClient');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const { useAppStudioStageStore } = await import('@/stores/useAppStudioStageStore');
const { useInputStore } = await import('@/sync/input-store');
const { AppStudioStage } = await import('../AppStudioStage');
const { RunInsightsPane } = await import('../insights/RunInsightsPane');

let container: HTMLDivElement | null = null;
let mountedRoot: Root | null = null;

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) {
      await Promise.resolve();
    }
  });
}

async function waitForCondition(predicate: () => boolean, limit = 60): Promise<void> {
  for (let attempt = 0; attempt < limit; attempt += 1) {
    if (predicate()) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      let observer: MutationObserver | null = null;
      let unsubStage: (() => void) | null = null;
      let unsubApp: (() => void) | null = null;
      const cleanup = () => {
        stateWaiters.delete(wake);
        unsubStage?.();
        unsubApp?.();
        observer?.disconnect();
      };
      const wake = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      unsubStage = useAppStudioStageStore.subscribe(wake);
      unsubApp = useAppStudioStore.subscribe(wake);
      if (container) {
        const mo = new MutationObserver(wake);
        observer = mo;
        mo.observe(container, { childList: true, subtree: true, attributes: true });
      }
      stateWaiters.add(wake);
      queueMicrotask(wake);
    });
    await act(async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    });
  }
}

function mount(element: React.ReactElement): void {
  act(() => {
    mountedRoot?.render(
      <I18nProvider>
        <TooltipProvider>{element}</TooltipProvider>
      </I18nProvider>,
    );
  });
}

function setControlValue(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  const proto =
    el instanceof HTMLSelectElement
      ? dom.HTMLSelectElement.prototype
      : dom.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  act(() => {
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function setupStudioContext(targetDir = '/workspace/.worktrees/shop-app/cart-coupon', sliceId = 'cart-coupon'): void {
  useProjectsStore.setState({
    projects: [{ id: testProjectId, path: '/workspace/shop-app', label: 'shop-app' }],
    activeProjectId: testProjectId,
  });
  useAppStudioStore.setState({
    activeStageTab: 'insights',
    activeInsightsSection: 'tests',
    activeProjectId: testProjectId,
    activeTargetDirectory: targetDir,
    activeSliceId: sliceId,
    activeRequirementTitle: '购物车优惠券',
    activeRequirementStatus: 'preview_ready',
    activeChatScopeKind: 'requirement',
    requirementsByProject: {
      '/workspace/shop-app': {
        schema_version: '1',
        project_dir: '/workspace/shop-app',
        project_name: 'shop-app',
        worktrees_bucket: '/workspace/.worktrees/shop-app',
        active: [
          {
            slice_id: 'cart-coupon',
            title: '购物车优惠券',
            requirement: '增加优惠券满减与状态同步',
            track: 'feature',
            scope: 'fullstack',
            status: 'preview_ready',
            lifecycle: 'verified',
            worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
            branch: 'slice/cart-coupon',
            main_session_id: 'ses-cart-main',
            prototype_ready: false,
            preview_ready: true,
            preview_dirty: false,
            fast_verify_passed: true,
            deep_acceptance_passed: false,
            archived: false,
          },
        ],
        archived: [],
      },
    },
  });
}

describe('TestsHubPane', () => {
  const observeActions = () => ({
    decide: spyOn(appStudioApi, 'decideIssues'),
    stop: spyOn(appStudioApi, 'stopTestRun'),
  });
  let actions: ReturnType<typeof observeActions>;

  beforeEach(async () => {
    await useI18nStore.getState().applyProfileLocale('zh-CN');
    actions = observeActions();
    resetMockState();
    useAppStudioStore.getState().resetStudioStateForTests();
    useAppStudioStageStore.getState().resetStageStateForTests();
    useInputStore.getState().setPendingInputText(null);
    useInputStore.getState().setPendingSyntheticParts(null);
    setupStudioContext();
    const div = document.createElement('div');
    document.body.appendChild(div);
    container = div;
    mountedRoot = createRoot(div);
  });

  afterEach(async () => {
    if (mountedRoot) {
      await act(async () => {
        mountedRoot?.unmount();
      });
      mountedRoot = null;
    }
    actions.stop.mockRestore();
    actions.decide.mockRestore();
    container?.remove();
    container = null;
  });

  afterAll(() => {
    fetchSpy.mockRestore();
    for (const [key, descriptor] of previous.entries()) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    void dom.happyDOM.close();
  });

  test('hosted counts follow the full family, even with the selected probe outside the filter', async () => {
    const { HostedDesktop } = await import('../host/HostedDesktop');
    const probe = mockState.cartItems[3];
    probe.source_path = 'qa/results/exploratory/probes/exp-9.case.yaml';
    probe.first_divergence = 'Probe failed semantic assertion without Track A objective signal: text changed';
    mount(<HostedDesktop.Provider value><RunInsightsPane /></HostedDesktop.Provider>);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row]')));
    const select = async (query: string) => {
      const item = container?.querySelector<HTMLButtonElement>(query);
      if (!item) throw new Error(query);
      await act(async () => { item.click(); });
    };
    const batch = () => container?.querySelector('[data-tests-run-batch]')?.getAttribute('aria-label');
    expect(batch()).toContain('4');
    expect(container?.querySelector('.ds-inventory strong')?.textContent).toBe('列表 4 项 · 探索 1 项');
    await select('[data-test-row^="exploratory:"]');
    expect(container?.querySelector('.ds-test-scope')).toBeNull();
    expect(container?.querySelector('.ds-probe-review')?.textContent).toContain('最新需求');
    await select('[data-tests-family-tab="api"]');
    expect(container?.querySelector('.ds-test-scope')?.textContent).toContain('筛选结果');
    const input = container?.querySelector<HTMLInputElement>('[data-tests-search]');
    if (!input) throw new Error('Missing search');
    setControlValue(input, 'none-of-the-cases-match');
    expect(container?.querySelectorAll('[data-test-row]')).toHaveLength(0);
    expect(batch()).toContain('1');
    expect(container?.querySelector('.ds-inventory strong')?.textContent).toContain('4');
    await select('.ds-probe-review button');
    expect(useAppStudioStore.getState().activeInsightsSection).toBe('report');
    expect(mockState.runCalls).toHaveLength(0);
  });

  test('opens under Insights when the log is unavailable, renders 5 non-wrapping category tabs with live counts, and filters by category, search, and outcome', async () => {
    useAppStudioStore.setState({ activeStageTab: 'preview', activeInsightsSection: 'workflow' });
    mount(<AppStudioStage />);
    await flushMicrotasks();

    expect(container?.querySelector('[data-stage-tab="tests"]')).toBeNull();
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-stage-tab="insights"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-run-insights-error]')));
    expect(mockState.getCalls).toHaveLength(0);
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-run-insights-nav-item="tests"]')?.click();
    });
    expect(container?.querySelector('[data-run-insights-error]')).toBeNull();

    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="api:apply_coupon_happy:0"]')));
    expect(container?.querySelector('[data-tests-hub-pane="true"]')).not.toBeNull();

    const familyTabs = Array.from(container?.querySelectorAll('[data-tests-family-tab]') ?? []);
    expect(familyTabs.map((tab) => tab.getAttribute('data-tests-family-tab'))).toEqual([
      'all',
      'api',
      'e2e',
      'fuzz',
      'exploratory',
    ]);
    expect(familyTabs.map((tab) => tab.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '全部 4',
      '接口测试 1',
      'E2E 测试 1',
      '模糊测试 1',
      '探索性测试 1',
    ]);
    for (const tab of familyTabs) {
      expect(tab.className).toContain('whitespace-nowrap');
      expect(tab.className).toContain('shrink-0');
    }

    const e2eTab = container?.querySelector('[data-tests-family-tab="e2e"]');
    await act(async () => {
      e2eTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelectorAll('[data-test-row]').length).toBe(1);
    expect(container?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')).not.toBeNull();

    const allTab = container?.querySelector('[data-tests-family-tab="all"]');
    await act(async () => {
      allTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelectorAll('[data-test-row]').length).toBe(4);

    const outcomeSelect = container?.querySelector('[data-tests-outcome-filter="true"]');
    expect(outcomeSelect instanceof HTMLSelectElement).toBe(true);
    if (outcomeSelect instanceof HTMLSelectElement) {
      setControlValue(outcomeSelect, 'failed');
    }
    expect(
      Array.from(container?.querySelectorAll('[data-test-row]') ?? []).map((el) =>
        el.getAttribute('data-test-row'),
      ),
    ).toEqual(['e2e:checkout_coupon_flow:1', 'exploratory:negative_amount_probe:3']);

    if (outcomeSelect instanceof HTMLSelectElement) {
      setControlValue(outcomeSelect, 'all');
    }
    const searchInput = container?.querySelector('[data-tests-search="true"]');
    expect(searchInput instanceof HTMLInputElement).toBe(true);
    if (searchInput instanceof HTMLInputElement) {
      setControlValue(searchInput, 'fuzz');
    }
    expect(
      Array.from(container?.querySelectorAll('[data-test-row]') ?? []).map((el) =>
        el.getAttribute('data-test-row'),
      ),
    ).toEqual(['fuzz:POST_api_v1_coupons_apply:2']);
  });

  test('switches from full-width list to master-detail split on row click, renders AA detail sections, opens CodeWalkthroughDrawer without line suffix, and attaches AI Fix prompt', async () => {
    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')));

    const splitContainer = container?.querySelector('[data-tests-split]');
    expect(splitContainer?.getAttribute('data-tests-split')).toBe('closed');
    expect(container?.querySelector('[data-tests-detail-panel="true"]')).toBeNull();

    const apiRow = container?.querySelector('[data-test-row="api:apply_coupon_happy:0"]');
    expect(apiRow?.textContent).toContain('核销满减优惠券接口通过');
    expect(apiRow?.textContent).toContain('api:apply_coupon_happy:0 · qa/slices/cart-coupon/orders.case.yaml:14:2');
    expect(apiRow?.textContent).toContain('通过');

    await act(async () => {
      apiRow?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container?.querySelector('[data-tests-split]')?.getAttribute('data-tests-split')).toBe('open');
    const apiDetail = container?.querySelector('[data-tests-detail-panel="true"]');
    expect(apiDetail).not.toBeNull();
    expect(apiDetail?.textContent).toContain('核销满减优惠券接口通过');
    expect(apiDetail?.textContent).toContain('3 次执行');
    expect(apiDetail?.textContent).toContain('执行标识');
    expect(apiDetail?.textContent).toContain(DIGEST_API_PASS);
    expect(apiDetail?.querySelector('[data-tests-detail-failure="true"]')?.textContent).toContain('无数据');
    expect(apiDetail?.querySelector('[data-tests-detail-evidence="true"]')?.textContent).toContain('steps=2/2, spans=4');

    await act(async () => {
      container
        ?.querySelector('[data-tests-open-source="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const drawerState = useAppStudioStageStore.getState();
    expect(drawerState.codeDrawerOpen).toBe(true);
    expect(drawerState.codeDrawerMode).toBe('file');
    expect(drawerState.codeDrawerFilePath).toBe('qa/slices/cart-coupon/orders.case.yaml');
    expect(drawerState.codeDrawerTargetDirectory).toBe('/workspace/.worktrees/shop-app/cart-coupon');

    const e2eRow = container?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]');
    await act(async () => {
      e2eRow?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const e2eDetail = container?.querySelector('[data-tests-detail-panel="true"]');
    expect(e2eDetail?.textContent).toContain('2 次执行');
    expect(e2eDetail?.textContent).toContain(DIGEST_E2E_FAIL);
    expect(e2eDetail?.querySelector('[data-tests-detail-failure="true"]')?.textContent).toContain(
      '预期应付金额为 8000 分，实际返回 10000 分',
    );
    expect(e2eDetail?.querySelector('[data-tests-detail-evidence="true"]')?.textContent).toContain(
      'HTTP POST /api/v1/orders/checkout -> 200',
    );

    await act(async () => {
      container
        ?.querySelector('[data-tests-ai-fix="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const pendingPrompt = useInputStore.getState().pendingInputText;
    expect(pendingPrompt).toContain('checkout_coupon_flow');
    expect(pendingPrompt).toContain('qa/slices/cart-coupon/checkout.fe.case.yaml:28');
    expect(pendingPrompt).toContain('预期应付金额为 8000 分，实际返回 10000 分');
    expect(pendingPrompt).toContain('HTTP POST /api/v1/orders/checkout -> 200');
    expect(useAppStudioStageStore.getState().lastAiFixPrompt).toBe(pendingPrompt);
    expect(useInputStore.getState().pendingSyntheticParts?.length).toBeGreaterThan(0);

    const fuzzRow = container?.querySelector('[data-test-row="fuzz:POST_api_v1_coupons_apply:2"]');
    await act(async () => {
      fuzzRow?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const fuzzDetail = container?.querySelector('[data-tests-detail-panel="true"]');
    expect(fuzzDetail?.textContent).toContain('0 次执行');
    expect(fuzzDetail?.querySelector('[data-tests-detail-failure="true"]')?.textContent).toContain('无数据');
    expect(fuzzDetail?.querySelector('[data-tests-detail-evidence="true"]')?.textContent).toContain('无数据');

    await act(async () => {
      container
        ?.querySelector('[data-tests-detail-close="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelector('[data-tests-split]')?.getAttribute('data-tests-split')).toBe('closed');
    expect(container?.querySelector('[data-tests-detail-panel="true"]')).toBeNull();
  });

  test('streams SSE live status updates (running -> passed/failed) for batch and single-case runs and refreshes unified tests on completion', async () => {
    mockState.holdStreamUntilManualClose = true;
    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')));

    const e2eTab = container?.querySelector('[data-tests-family-tab="e2e"]');
    await act(async () => {
      e2eTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container?.textContent).toContain('临时诊断');
    expect(container?.textContent).toContain('不改变正式报告');
    expect(container?.textContent).toContain('可能改动测试数据');
    expect(container?.textContent).toContain('忽略搜索和结果筛选');
    const query = container?.querySelector<HTMLInputElement>('[data-tests-search]');
    if (!query) throw new Error('Missing search input');
    setControlValue(query, 'no matching test');
    expect(container?.querySelector('[data-test-row]')).toBeNull();
    const batchRunBtn = container?.querySelector('[data-tests-run-batch="true"]');
    expect(batchRunBtn?.textContent).toContain('运行');
    await act(async () => {
      batchRunBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(mockState.latestStreamController));
    expect(mockState.runCalls.at(-1)).toMatchObject({
      target_dir: '/workspace/.worktrees/shop-app/cart-coupon',
      slice_id: 'cart-coupon',
      family: 'e2e',
    });

    setControlValue(query, '');
    expect(container?.querySelector('[data-tests-stop-batch="true"]')?.textContent).toContain('停止');

    await act(async () => {
      mockState.latestStreamController?.emit('run_started', {
        type: 'run_started',
        run_id: 'run-live-1',
        slice_id: 'cart-coupon',
        family: 'e2e',
        case_id: null,
        total: 1,
      });
      mockState.latestStreamController?.emit('case_started', {
        type: 'case_started',
        run_id: 'run-live-1',
        id: 'e2e:checkout_coupon_flow:1',
        case_id: 'checkout_coupon_flow',
        title: '下单页优惠券联动校验失败',
        family: 'e2e',
        source_path: 'qa/slices/cart-coupon/checkout.fe.case.yaml:28',
      });
      mockState.latestStreamController?.emit('case_log', {
        type: 'case_log',
        run_id: 'run-live-1',
        id: 'e2e:checkout_coupon_flow:1',
        case_id: 'checkout_coupon_flow',
        level: 'info',
        message: 'Executing e2e case checkout_coupon_flow',
      });
    });

    await waitForCondition(
      () =>
        container
          ?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')
          ?.getAttribute('data-test-outcome') === 'running',
    );
    expect(container?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')?.textContent).toContain(
      '运行中',
    );

    const getCountBeforeFinish = mockState.getCalls.length;
    await act(async () => {
      mockState.latestStreamController?.emit('case_finished', {
        type: 'case_finished',
        run_id: 'run-live-1',
        id: 'e2e:checkout_coupon_flow:1',
        case_id: 'checkout_coupon_flow',
        title: '下单页优惠券联动校验失败',
        family: 'e2e',
        source_path: 'qa/slices/cart-coupon/checkout.fe.case.yaml:28',
        outcome: 'passed',
        duration_ms: 55,
        first_divergence: null,
        evidence_summary: 'steps=3/3, spans=6',
        execution_digest: DIGEST_AFTER_RUN,
      });
      mockState.latestStreamController?.emit('run_finished', {
        type: 'run_finished',
        run_id: 'run-live-1',
        status: 'completed',
        stopped: false,
        passed: 1,
        failed: 0,
        total: 1,
        returncode: 0,
      });
      mockState.latestStreamController?.close();
    });

    await waitForCondition(
      () =>
        container
          ?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')
          ?.getAttribute('data-test-outcome') === 'passed' &&
        mockState.getCalls.length > getCountBeforeFinish &&
        Boolean(container?.querySelector('[data-tests-run-batch="true"]')),
    );

    await act(async () => {
      container
        ?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const detailPanel = container?.querySelector('[data-tests-detail-panel="true"]');
    expect(detailPanel?.textContent).toContain('run-live-1');
    expect(detailPanel?.textContent).toContain(DIGEST_AFTER_RUN);
    expect(detailPanel?.textContent).toContain('通过');
    expect(detailPanel?.querySelector('[data-tests-live-logs="true"]')?.textContent).toContain(
      'Executing e2e case checkout_coupon_flow',
    );

    mockState.holdStreamUntilManualClose = false;
    mockState.autoSseEvents = [
      {
        event: 'run_started',
        data: {
          type: 'run_started',
          run_id: 'run-single-2',
          slice_id: 'cart-coupon',
          family: 'single',
          case_id: 'checkout_coupon_flow',
          total: 1,
        },
      },
      {
        event: 'case_finished',
        data: {
          type: 'case_finished',
          run_id: 'run-single-2',
          id: 'e2e:checkout_coupon_flow:1',
          case_id: 'checkout_coupon_flow',
          title: '下单页优惠券联动校验失败',
          family: 'e2e',
          source_path: 'qa/slices/cart-coupon/checkout.fe.case.yaml:28',
          outcome: 'failed',
          duration_ms: 19,
          first_divergence: 's2: 回归失败',
          evidence_summary: 'steps=1/3, spans=2',
          execution_digest: DIGEST_E2E_FAIL,
        },
      },
      {
        event: 'run_finished',
        data: {
          type: 'run_finished',
          run_id: 'run-single-2',
          status: 'completed',
          stopped: false,
          passed: 0,
          failed: 1,
          total: 1,
          returncode: 0,
        },
      },
    ];

    await act(async () => {
      container
        ?.querySelector('[data-tests-detail-run="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(
      () =>
        mockState.runCalls.length === 2 &&
        container
          ?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')
          ?.getAttribute('data-test-outcome') === 'failed',
    );
    expect(actions.decide.mock.calls).toHaveLength(0);
    expect(container?.querySelector('[data-tests-run-banner]')?.textContent).toContain('run-single-2');
    expect(container?.querySelector('[data-tests-run-banner]')?.textContent).toContain('已完成');
    expect(mockState.runCalls[1]).toMatchObject({
      target_dir: '/workspace/.worktrees/shop-app/cart-coupon',
      slice_id: 'cart-coupon',
      case_id: 'checkout_coupon_flow',
      source_path: 'qa/slices/cart-coupon/checkout.fe.case.yaml:28',
    });
  });

  test('calls stopTestRun(runId) and aborts client SSE stream cleanly when clicking stop button', async () => {
    mockState.holdStreamUntilManualClose = true;
    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="api:apply_coupon_happy:0"]')));

    await act(async () => {
      container
        ?.querySelector('[data-tests-run-batch="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(mockState.latestStreamController));

    await act(async () => {
      mockState.latestStreamController?.emit('run_started', {
        type: 'run_started',
        run_id: 'run-stop-target-99',
        slice_id: 'cart-coupon',
        family: 'all',
        case_id: null,
        total: 4,
      });
      mockState.latestStreamController?.emit('case_started', {
        type: 'case_started',
        run_id: 'run-stop-target-99',
        id: 'api:apply_coupon_happy:0',
        case_id: 'apply_coupon_happy',
        title: '核销满减优惠券接口通过',
        family: 'api',
        source_path: 'qa/slices/cart-coupon/orders.case.yaml:14:2',
      });
    });

    await waitForCondition(
      () =>
        container
          ?.querySelector('[data-test-row="api:apply_coupon_happy:0"]')
          ?.getAttribute('data-test-outcome') === 'running',
    );

    const getsBeforeStop = mockState.getCalls.length;
    await act(async () => {
      container
        ?.querySelector('[data-tests-stop-batch="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(
      () =>
        mockState.stopCalls.includes('run-stop-target-99') &&
        Boolean(mockState.latestStreamController?.aborted()) &&
        Boolean(container?.querySelector('[data-tests-run-batch="true"]')) &&
        mockState.getCalls.length > getsBeforeStop,
    );

    expect(actions.stop.mock.calls).toHaveLength(1);
    expect(container?.textContent).toContain('已停止');
    expect(container?.textContent).toContain('run-stop-target-99');
    expect(container?.querySelector('[data-test-family="fuzz"]')?.getAttribute('data-test-outcome')).toBe('unrecorded');
    expect(mockState.stopCalls).toEqual(['run-stop-target-99']);
    expect(mockState.latestStreamController?.aborted()).toBe(true);
    expect(
      container?.querySelector('[data-test-row="api:apply_coupon_happy:0"]')?.getAttribute('data-test-outcome'),
    ).toBe('passed');
    expect(container?.querySelector('[data-tests-error-banner="true"]')).toBeNull();

    await act(async () => {
      container
        ?.querySelector('[data-test-row="api:apply_coupon_happy:0"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      container
        ?.querySelector('[data-tests-detail-run="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-tests-detail-stop="true"]')));
    await act(async () => {
      mockState.latestStreamController?.emit('run_started', {
        type: 'run_started',
        run_id: 'run-detail-stop-100',
        slice_id: 'cart-coupon',
        family: 'single',
        case_id: 'apply_coupon_happy',
        total: 1,
      });
    });
    await act(async () => {
      container
        ?.querySelector('[data-tests-detail-stop="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(
      () =>
        mockState.stopCalls.includes('run-detail-stop-100') &&
        Boolean(container?.querySelector('[data-tests-detail-run="true"]')),
    );
  });

  async function clickAction(selector: string) {
    await act(async () => {
      container?.querySelector<HTMLButtonElement>(selector)?.click();
    });
  }

  async function startDiagnostic() {
    mockState.holdStreamUntilManualClose = true;
    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row]')));
    await clickAction('[data-tests-run-batch]');
    await act(async () => {
      mockState.latestStreamController?.emit('run_started', { run_id: 'run-current', total: 4 });
      mockState.latestStreamController?.emit('case_finished', {
        run_id: 'run-current', id: 'e2e:checkout_coupon_flow:1', outcome: 'passed',
      });
      mockState.latestStreamController?.emit('case_started', {
        run_id: 'run-current', id: 'api:apply_coupon_happy:0',
      });
    });
  }

  test('closing details keeps the diagnostic active and a 404 leaves the stop unconfirmed', async () => {
    await startDiagnostic();
    await clickAction('[data-test-family="api"]');
    await clickAction('[data-tests-detail-close]');
    expect(actions.stop.mock.calls).toHaveLength(0);
    expect(mockState.latestStreamController?.aborted()).toBe(false);
    actions.stop.mockRejectedValueOnce(new AppStudioApiError('unknown run', 404, 'unknown_run'));
    await clickAction('[data-tests-stop-batch]');
    expect(actions.stop.mock.calls).toEqual([['run-current']]);
    expect(container?.textContent).toContain('无法核实');
    expect(container?.textContent).not.toContain('已停止');
    expect(container?.querySelector('[data-test-family="e2e"]')?.getAttribute('data-test-outcome')).toBe('passed');
    expect(container?.querySelector('[data-test-family="api"]')?.getAttribute('data-test-outcome')).toBe('passed');
    expect(actions.decide.mock.calls).toHaveLength(0);

    await clickAction('[data-tests-run-batch]');
    await act(async () => {
      mockState.latestStreamController?.emit('run_started', { run_id: 'run-next', total: 4 });
      mockState.latestStreamController?.emit('case_started', {
        run_id: 'run-next', id: 'e2e:checkout_coupon_flow:1',
      });
    });
    actions.stop.mockRejectedValueOnce(new Error('offline'));
    await clickAction('[data-tests-stop-batch]');
    expect(container?.textContent).toContain('无法核实');
    await clickAction('[data-test-family="e2e"]');
    expect(container?.querySelector('[data-tests-detail-panel]')?.textContent).toContain('run-current');
    expect(container?.querySelector('[data-test-family="e2e"]')?.getAttribute('data-test-outcome')).toBe('passed');
  });

  test('a diagnostic that finished before Stop drains delayed results without changing the formal list', async () => {
    await startDiagnostic();
    const reads = mockState.getCalls.length;
    actions.stop.mockResolvedValueOnce({
      ok: true, run_id: 'run-current', status: 'completed', lock_released: true, already_finished: true,
    });
    await clickAction('[data-tests-stop-batch]');
    expect(mockState.latestStreamController?.aborted()).toBe(false);
    expect(container?.textContent).not.toContain('已完成');
    await act(async () => {
      mockState.latestStreamController?.emit('case_finished', {
        run_id: 'run-current', id: 'api:apply_coupon_happy:0', outcome: 'failed',
        first_divergence: 'Late diagnostic failure', execution_digest: DIGEST_AFTER_RUN,
      });
      mockState.latestStreamController?.emit('run_finished', {
        run_id: 'run-current', status: 'completed', passed: 1, failed: 1, total: 2,
      });
      mockState.latestStreamController?.close();
    });
    expect(mockState.cartItems[0].outcome).toBe('passed');
    expect(mockState.getCalls.length).toBe(reads + 1);
    expect(container?.textContent).toContain('已完成');
    expect(container?.textContent).not.toContain('已停止');
    expect(container?.querySelector('[data-test-family="api"]')?.getAttribute('data-test-outcome')).toBe('failed');
    await clickAction('[data-test-family="api"]');
    expect(container?.querySelector('[data-tests-detail-failure]')?.textContent).toBe('Late diagnostic failure');
    expect(actions.decide.mock.calls).toHaveLength(0);
  });

  test('an already finished receipt cannot supply results lost to a broken stream', async () => {
    await startDiagnostic();
    actions.stop.mockImplementationOnce(async (runId) => {
      mockState.latestStreamController?.close();
      return { ok: true, run_id: runId, status: 'completed', lock_released: true, already_finished: true };
    });
    await clickAction('[data-tests-stop-batch]');
    expect(container?.querySelector('[data-tests-run-banner]')?.textContent).toContain('未收到结果');
    expect(container?.textContent).not.toContain('已完成');
    expect(container?.querySelector('[data-test-family="e2e"]')?.getAttribute('data-test-outcome')).toBe('passed');
  });

  test('a different run cannot finish or confirm stopping the current diagnostic', async () => {
    await startDiagnostic();
    await act(async () => {
      mockState.latestStreamController?.emit('run_finished', { run_id: 'run-old', status: 'stopped' });
    });
    expect(container?.querySelector('[data-tests-stop-batch]')).not.toBeNull();
    let resolveStop!: (value: Awaited<ReturnType<typeof appStudioApi.stopTestRun>>) => void;
    actions.stop.mockImplementationOnce(() => new Promise((resolve) => { resolveStop = resolve; }));
    await clickAction('[data-tests-stop-batch]');
    expect(container?.textContent).toContain('正在停止');
    expect(container?.querySelector<HTMLButtonElement>('[data-tests-stop-batch]')?.disabled).toBe(true);
    await act(async () => {
      resolveStop({ ok: true, run_id: 'run-old', status: 'stopped', lock_released: true });
    });
    expect(container?.textContent).toContain('无法核实');
    expect(container?.textContent).not.toContain('已停止');
  });

  test('a delayed stop after reopening the tests hub leaves the new diagnostic running', async () => {
    await startDiagnostic();
    let finishStop!: () => void;
    actions.stop.mockImplementationOnce((runId) => new Promise((resolve) => {
      finishStop = () => resolve({ ok: true, run_id: runId, status: 'stopped', lock_released: true });
    }));
    await clickAction('[data-tests-stop-batch]');
    await clickAction('[data-run-insights-nav-item="workflow"]');
    await clickAction('[data-run-insights-nav-item="tests"]');
    await clickAction('[data-tests-run-batch]');
    await act(async () => {
      mockState.latestStreamController?.emit('run_started', { run_id: 'run-fresh', total: 4 });
    });
    const reads = mockState.getCalls.length;
    await act(async () => { finishStop(); });
    expect(container?.querySelector('[data-tests-run-banner]')?.textContent).toContain('run-fresh');
    expect(container?.querySelector<HTMLButtonElement>('[data-tests-stop-batch]')?.disabled).toBe(false);
    expect(mockState.getCalls.length).toBe(reads);
  });

  test('renders workspace-empty guidance and API load error banners cleanly', async () => {
    mockState.getTestsErrorMessage = 'Target directory does not exist: /private/worktree';
    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-tests-error-banner="true"]')));
    expect(container?.querySelector('[data-tests-error-banner="true"]')?.textContent).toContain(
      '无法访问工作区',
    );
    expect(container?.textContent).not.toContain('/private/worktree');
    expect(container?.querySelector('[data-tests-empty]')).toBeNull();
    expect(container?.querySelector('[data-tests-family-tab="all"]')?.textContent).toContain('—');

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: null,
        activeSliceId: null,
      });
    });
    expect(container?.textContent).toContain('请先在左侧选择项目或需求工作区');
  });

  test('keeps the selected project slice when switching from the log to test scripts', async () => {
    const project = '/workspace/shop-app';
    const tree = useAppStudioStore.getState().requirementsByProject[project];
    const billing = {
      ...tree.active[0],
      slice_id: 'billing-ws',
      worktree_dir: '/workspace/.worktrees/shop-app/billing-ws',
    };
    useAppStudioStore.setState({
      activeTargetDirectory: project,
      activeSliceId: null,
      activeInsightsSection: 'workflow',
      requirementsByProject: { [project]: { ...tree, active: [...tree.active, billing] } },
    });
    mount(<RunInsightsPane />);
    const selector = container?.querySelector<HTMLSelectElement>('[data-run-insights-slice-select]');
    if (!selector) throw new Error('Missing project slice selector');
    setControlValue(selector, billing.slice_id);
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-run-insights-nav-item="tests"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="api:billing_invoice_create:0"]')));
    expect(mockState.getCalls).toEqual([{ targetDir: billing.worktree_dir, sliceId: billing.slice_id }]);
    const testSelector = container?.querySelector<HTMLSelectElement>('[data-run-insights-slice-select]');
    if (!testSelector) throw new Error('Missing test scripts slice selector');
    setControlValue(testSelector, 'cart-coupon');
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="api:apply_coupon_happy:0"]')));
    expect(mockState.getCalls.at(-1)).toEqual({ targetDir: tree.active[0].worktree_dir, sliceId: 'cart-coupon' });
  });

  test('normalizes trailing-slash targetDirectory and resets local state plus aborts active SSE run on workspace/slice change', async () => {
    useAppStudioStore.setState({
      activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon/',
      activeSliceId: 'cart-coupon',
    });
    mockState.holdStreamUntilManualClose = true;

    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')));
    expect(mockState.getCalls[0]).toEqual({
      targetDir: '/workspace/.worktrees/shop-app/cart-coupon',
      sliceId: 'cart-coupon',
    });

    const searchInput = container?.querySelector('[data-tests-search="true"]');
    if (searchInput instanceof HTMLInputElement) {
      setControlValue(searchInput, '优惠券');
    }
    const outcomeSelect = container?.querySelector('[data-tests-outcome-filter="true"]');
    if (outcomeSelect instanceof HTMLSelectElement) {
      setControlValue(outcomeSelect, 'failed');
    }
    await act(async () => {
      container
        ?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelector('[data-tests-detail-panel="true"]')).not.toBeNull();

    await act(async () => {
      container
        ?.querySelector('[data-tests-run-batch="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(mockState.latestStreamController));
    const cartStreamController = mockState.latestStreamController;

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/billing-ws',
        activeSliceId: 'billing-ws',
      });
    });

    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-test-row="api:billing_invoice_create:0"]')),
    );
    expect(cartStreamController?.aborted()).toBe(true);
    expect(mockState.stopCalls.length).toBe(0);
    expect(container?.querySelector('[data-tests-detail-panel="true"]')).toBeNull();
    expect(container?.querySelector('[data-tests-split]')?.getAttribute('data-tests-split')).toBe('closed');
    const resetSearch = container?.querySelector('[data-tests-search="true"]');
    expect(resetSearch instanceof HTMLInputElement && resetSearch.value).toBe('');
    const resetOutcome = container?.querySelector('[data-tests-outcome-filter="true"]');
    expect(resetOutcome instanceof HTMLSelectElement && resetOutcome.value).toBe('all');
    expect(container?.querySelector('[data-test-row="e2e:checkout_coupon_flow:1"]')).toBeNull();
  });

  test('surfaces run_finished status failed or non-zero returncode in error banner even when no row is selected', async () => {
    mockState.autoSseEvents = [
      {
        event: 'run_started',
        data: {
          type: 'run_started',
          run_id: 'run-crash-1',
          slice_id: 'cart-coupon',
          family: 'all',
          case_id: null,
          total: 4,
        },
      },
      {
        event: 'case_log',
        data: {
          type: 'case_log',
          run_id: 'run-crash-1',
          level: 'error',
          message: 'File "/private/worktree/worker.py": ModuleNotFoundError: No module named fastapi_dev_agent',
        },
      },
      {
        event: 'run_finished',
        data: {
          type: 'run_finished',
          run_id: 'run-crash-1',
          status: 'failed',
          stopped: false,
          passed: 0,
          failed: 0,
          total: 4,
          returncode: 1,
        },
      },
    ];

    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="api:apply_coupon_happy:0"]')));
    expect(container?.querySelector('[data-tests-split]')?.getAttribute('data-tests-split')).toBe('closed');

    await act(async () => {
      container
        ?.querySelector('[data-tests-run-batch="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(() => Boolean(container?.querySelector('[data-tests-error-banner="true"]')));
    expect(container?.querySelector('[data-tests-error-banner="true"]')?.textContent).toContain(
      '退出码 1',
    );
    expect(container?.textContent).not.toContain('/private/worktree');
    expect(container?.textContent).not.toContain('ModuleNotFoundError');
    expect(container?.querySelector('[data-tests-run-batch="true"]')).not.toBeNull();

    mockState.autoSseEvents = [
      {
        event: 'run_started',
        data: {
          type: 'run_started',
          run_id: 'run-crash-2',
          slice_id: 'cart-coupon',
          family: 'all',
          case_id: null,
          total: 4,
        },
      },
      {
        event: 'run_finished',
        data: {
          type: 'run_finished',
          run_id: 'run-crash-2',
          status: 'completed',
          stopped: false,
          passed: 0,
          failed: 0,
          total: 4,
          returncode: 2,
        },
      },
    ];

    await act(async () => {
      container
        ?.querySelector('[data-tests-run-batch="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      (container?.querySelector('[data-tests-error-banner="true"]')?.textContent ?? '').includes('退出码 2'),
    );
  });

  test('stopping before run_started arrives aborts the SSE stream and triggers at most one post-run refresh', async () => {
    mockState.holdStreamUntilManualClose = true;
    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="api:apply_coupon_happy:0"]')));

    const getsBeforeRun = mockState.getCalls.length;
    await act(async () => {
      container
        ?.querySelector('[data-tests-run-batch="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(mockState.latestStreamController));

    await act(async () => {
      container
        ?.querySelector('[data-tests-stop-batch="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flushMicrotasks();

    await waitForCondition(
      () =>
        Boolean(mockState.latestStreamController?.aborted()) &&
        Boolean(container?.querySelector('[data-tests-run-batch="true"]')) &&
        mockState.getCalls.length === getsBeforeRun + 1,
    );
    await flushMicrotasks();

    expect(mockState.stopCalls).toEqual([]);
    expect(container?.textContent).toContain('无法核实');
    expect(container?.textContent).not.toContain('已停止');
    expect(mockState.getCalls.length).toBe(getsBeforeRun + 1);
    expect(container?.querySelector('[data-tests-error-banner="true"]')).toBeNull();
  });

  test('does not mix logs between sibling test items sharing the same case_id when itemId is present', async () => {
    mockState.cartItems = [
      {
        id: 'api:shared_coupon_case:0',
        case_id: 'shared_coupon_case',
        title: '优惠券接口用例',
        family: 'api',
        module: 'orders',
        outcome: 'passed',
        source_path: 'qa/slices/cart-coupon/orders.case.yaml:10',
        execution_digest: DIGEST_API_PASS,
        first_divergence: null,
        evidence_summary: 'steps=1/1',
        promoted: false,
        run_count: 1,
      },
      {
        id: 'e2e:shared_coupon_case:1',
        case_id: 'shared_coupon_case',
        title: '优惠券页面用例',
        family: 'e2e',
        module: 'checkout',
        outcome: 'failed',
        source_path: 'qa/slices/cart-coupon/checkout.fe.case.yaml:12',
        execution_digest: DIGEST_E2E_FAIL,
        first_divergence: 'mismatch',
        evidence_summary: 'steps=1/2',
        promoted: false,
        run_count: 1,
      },
    ];
    mockState.autoSseEvents = [
      {
        event: 'run_started',
        data: { type: 'run_started', run_id: 'run-sibling-logs', slice_id: 'cart-coupon', family: 'all', case_id: null, total: 2 },
      },
      {
        event: 'case_log',
        data: {
          type: 'case_log',
          id: 'api:shared_coupon_case:0',
          case_id: 'shared_coupon_case',
          level: 'info',
          message: 'API-ONLY LOG LINE',
        },
      },
      {
        event: 'case_log',
        data: {
          type: 'case_log',
          id: 'e2e:shared_coupon_case:1',
          case_id: 'shared_coupon_case',
          level: 'error',
          message: 'E2E-ONLY LOG LINE',
        },
      },
      {
        event: 'run_finished',
        data: { type: 'run_finished', run_id: 'run-sibling-logs', status: 'completed', stopped: false, passed: 1, failed: 1, total: 2, returncode: 0 },
      },
    ];

    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-test-row="e2e:shared_coupon_case:1"]')));

    await act(async () => {
      container?.querySelector('[data-tests-run-batch="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-tests-run-batch="true"]')));

    await act(async () => {
      container?.querySelector('[data-test-row="e2e:shared_coupon_case:1"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const logsText = container?.querySelector('[data-tests-live-logs="true"]')?.textContent ?? '';
    expect(logsText).toContain('E2E-ONLY LOG LINE');
    expect(logsText).not.toContain('API-ONLY LOG LINE');
  });
});
