import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { z } from 'zod';
import type { JsonValue } from '@/lib/app-studio/apiSchemas';
import type { RuntimeAPIs } from '@/lib/api/types';

const cartPreviewKey = () => resolvePreviewWorkspaceKey('cart-coupon', '/workspace/.worktrees/shop-app/cart-coupon');

const dom = new Window({ url: 'https://local.test/?preview-path=%2Forders' });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  history: dom.history,
  localStorage: dom.localStorage,
  customElements: dom.customElements,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  HTMLButtonElement: dom.HTMLButtonElement,
  HTMLIFrameElement: dom.HTMLIFrameElement,
  Node: dom.Node,
  Event: dom.Event,
  MessageEvent: dom.MessageEvent,
  CustomEvent: dom.CustomEvent,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  PointerEvent: dom.PointerEvent,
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

const previewAuthReqSchema = z.object({
  target_dir: z.string(),
  actor_id: z.string().optional(),
});

const settingsReqSchema = z.object({
  target_dir: z.string(),
  theme_preset: z.string().optional(),
  env_updates: z.record(z.string(), z.string()).optional(),
});

const revertReqSchema = z.object({
  target_dir: z.string(),
  commit_sha: z.string().optional(),
  paths: z.array(z.string()).optional(),
});

const guardReqSchema = z.object({
  paths: z.array(z.string()),
  mode: z.string().optional(),
  prompt: z.string().optional(),
});

const postedHostMessageSchema = z.object({
  source: z.string().optional(),
  type: z.string().optional(),
  payload: z
    .object({
      enabled: z.boolean().optional(),
      actorId: z.string().optional(),
      path: z.string().optional(),
      token: z.string().optional(),
      requestId: z.string().optional(),
      storageKey: z.string().optional(),
      reload: z.boolean().optional(),
      cssText: z.string().optional(),
      colorMode: z.enum(['light', 'dark']).nullable().optional(),
      selector: z.string().optional(),
      text: z.string().optional(),
      styles: z.record(z.string(), z.string()).optional(),
      points: z.array(z.tuple([z.number(), z.number()])).optional(),
      width: z.number().optional(),
      height: z.number().optional(),
    })
    .optional(),
});

type PostedHostMessage = z.infer<typeof postedHostMessageSchema>;

interface RecordedFetchState {
  authRequests: Array<z.infer<typeof previewAuthReqSchema>>;
  settingsUpdates: Array<z.infer<typeof settingsReqSchema>>;
  buildRequests: number;
  deepAcceptanceRequests: number;
  finalizeRequests: number;
  revertRequests: Array<z.infer<typeof revertReqSchema>>;
  intakeRequests: number;
  guardRequests: Array<z.infer<typeof guardReqSchema>>;
  previewTargetsRegistered: Array<{ workspaceKey: string; port: number }>;
  managedDirectory?: string;
  previousDirectory?: string;
  discovery?: Promise<Response>;
  registryUnavailable?: boolean;
  previewTargetsOverride: {
    targets: Array<{ workspaceKey: string; port: number; host: string; protocol: 'http' | 'https' }>;
    defaultTarget?: { port: number; host: string; protocol: 'http' | 'https' } | null;
  } | null;
  sliceStatus: 'clarifying' | 'preview_ready' | 'finalized';
  previewReady: boolean;
  previewDirty: boolean;
  deepAcceptancePassed: boolean;
  missingEnvKeys: string[];
  themePreset: string | null;
  revertErrorMessage: string | null;
  deepAcceptanceStreamEvents: Array<{ event: string; data: { [key: string]: string | boolean | number | string[] } }> | null;
}

const stateRecord: RecordedFetchState = {
  authRequests: [],
  settingsUpdates: [],
  buildRequests: 0,
  deepAcceptanceRequests: 0,
  finalizeRequests: 0,
  revertRequests: [],
  intakeRequests: 0,
  guardRequests: [],
  previewTargetsRegistered: [],
  previewTargetsOverride: null,
  sliceStatus: 'preview_ready',
  previewReady: true,
  previewDirty: false,
  deepAcceptancePassed: false,
  missingEnvKeys: ['STRIPE_SECRET_KEY'],
  themePreset: 'editorial',
  revertErrorMessage: null,
  deepAcceptanceStreamEvents: null,
};

function resetFetchState(): void {
  stateRecord.authRequests = [];
  stateRecord.settingsUpdates = [];
  stateRecord.buildRequests = 0;
  stateRecord.deepAcceptanceRequests = 0;
  stateRecord.finalizeRequests = 0;
  stateRecord.revertRequests = [];
  stateRecord.intakeRequests = 0;
  stateRecord.guardRequests = [];
  stateRecord.previewTargetsRegistered = [];
  stateRecord.previewTargetsOverride = null;
  stateRecord.managedDirectory = undefined;
  stateRecord.previousDirectory = '/workspace/.worktrees/shop-app/cart-coupon/frontend';
  stateRecord.discovery = undefined;
  stateRecord.registryUnavailable = false;
  stateRecord.sliceStatus = 'preview_ready';
  stateRecord.previewReady = true;
  stateRecord.previewDirty = false;
  stateRecord.deepAcceptancePassed = false;
  stateRecord.missingEnvKeys = ['STRIPE_SECRET_KEY'];
  stateRecord.themePreset = 'editorial';
  stateRecord.revertErrorMessage = null;
  stateRecord.deepAcceptanceStreamEvents = null;
}

function makeSseResponse(
  events: Array<{ event: string; data: { [key: string]: string | boolean | number | string[] } }>,
): Response {
  const chunks = events.map(
    (entry) => `event: ${entry.event}\ndata: ${JSON.stringify(entry.data)}\n\n`,
  );
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

const stateWaiters = new Set<() => void>();

function notifyStateWaiters(): void {
  for (const waiter of stateWaiters) {
    waiter();
  }
}

let testProjectId = 'proj-shop';

async function handleMockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, 'https://local.test/');
  const method = (init?.method ?? 'GET').toUpperCase();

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
      active: [
        {
          slice_id: 'cart-coupon',
          title: '购物车优惠券',
          requirement: '增加优惠券满减与状态同步',
          track: 'feature',
          scope: 'fullstack',
          status: stateRecord.sliceStatus,
          lifecycle: stateRecord.deepAcceptancePassed ? 'accepted' : 'verified',
          worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
          branch: 'slice/cart-coupon',
          main_session_id: 'ses-cart-main',
          preview_ready: stateRecord.previewReady,
          preview_dirty: stateRecord.previewDirty,
          fast_verify_passed: stateRecord.previewReady,
          deep_acceptance_passed: stateRecord.deepAcceptancePassed,
          archived: stateRecord.sliceStatus === 'finalized',
        },
      ],
      archived: [],
    });
  }

  if (url.pathname === '/api/app-studio/preview/targets') {
    if (method === 'POST') {
      const parsed = z.object({ workspaceKey: z.string(), port: z.number() }).parse(JSON.parse(String(init?.body ?? '{}')));
      stateRecord.previewTargetsRegistered.push(parsed);
      return Response.json({
        ok: true,
        target: { workspaceKey: parsed.workspaceKey, port: parsed.port, host: '127.0.0.1', protocol: 'http' },
      });
    }
    if (stateRecord.registryUnavailable) return new Response(null, { status: 503 });
    if (stateRecord.previewTargetsOverride) {
      return Response.json(stateRecord.previewTargetsOverride);
    }
    return Response.json({
      targets: [{ workspaceKey: cartPreviewKey(), port: 5173, host: '127.0.0.1', protocol: 'http' }],
    });
  }

  if (url.pathname === '/api/app-studio/guard-global-edit') {
    const parsed = guardReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
    stateRecord.guardRequests.push(parsed);
    const hasBackend = parsed.paths.some((p) => p.endsWith('.py') || p.endsWith('.sql'));
    return Response.json(
      hasBackend
        ? {
            allowed: false,
            mode: 'global-chat',
            reason: 'schema_or_route_change',
            blockedPaths: parsed.paths.filter((p) => p.endsWith('.py') || p.endsWith('.sql')),
            suggestedSliceTitle: parsed.prompt ?? '更新后端模型与接口',
          }
        : { allowed: true, mode: 'global-chat', blockedPaths: [] },
    );
  }

  if (url.pathname === '/api/fda/studio/preview-auth') {
    const parsed = previewAuthReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
    stateRecord.authRequests.push(parsed);
    const selected = parsed.actor_id ?? 'customer';
    return Response.json({
      schema_version: '1',
      actors: [
        { actor_id: 'guest', label: '游客（未登录）', role: 'anonymous', available: true, authenticated: false },
        { actor_id: 'customer', label: '普通会员', role: 'customer', available: true, authenticated: true },
        { actor_id: 'admin', label: '管理员', role: 'admin', available: true, authenticated: true },
      ],
      selected_actor_id: selected,
      authenticated: selected !== 'guest',
      access_token: selected === 'guest' ? '' : `token-for-${selected}`,
      token_type: 'bearer',
      headers: selected === 'guest' ? {} : { Authorization: `Bearer token-for-${selected}` },
      storage_state: {
        localStorage: [{ name: 'access_token', value: selected === 'guest' ? '' : `token-for-${selected}` }],
      },
    });
  }

  if (url.pathname === '/api/fda/studio/settings') {
    if (method === 'POST') {
      const parsed = settingsReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
      stateRecord.settingsUpdates.push(parsed);
      if (parsed.theme_preset) {
        stateRecord.themePreset = parsed.theme_preset;
      }
      if (parsed.env_updates) {
        stateRecord.missingEnvKeys = stateRecord.missingEnvKeys.filter(
          (key) => !(parsed.env_updates && key in parsed.env_updates && parsed.env_updates[key].trim()),
        );
      }
    }
    return Response.json({
      schema_version: '1',
      env_path: '/workspace/.worktrees/shop-app/cart-coupon/.env',
      env_vars: {},
      env_entries: [],
      missing_env_keys: stateRecord.missingEnvKeys,
      design_md_path: '/workspace/.worktrees/shop-app/cart-coupon/DESIGN.md',
      tokens_css_path: '/workspace/.worktrees/shop-app/cart-coupon/frontend/src/tokens.css',
      theme_preset: stateRecord.themePreset,
      theme_tokens: { '--accent': '#5e6ad2', '--bg': '#08090a', '--fg': '#f7f8f8' },
      design_md: '# Design System',
      tokens_css: ':root { --accent: #5e6ad2; --bg: #08090a; --fg: #f7f8f8; }',
      available_presets: [
        {
          id: 'linear-app',
          name: 'Linear App',
          category: 'dark',
          description: 'Precision dark UI',
          accent: '#5e6ad2',
          bg: '#08090a',
          fg: '#f7f8f8',
        },
        {
          id: 'vercel-clean',
          name: 'Vercel Clean',
          category: 'light',
          description: 'High-contrast monochrome',
          accent: '#111827',
          bg: '#ffffff',
          fg: '#111827',
        },
      ],
    });
  }

  if (url.pathname.endsWith('/build-stream')) {
    stateRecord.buildRequests += 1;
    stateRecord.sliceStatus = 'preview_ready';
    stateRecord.previewReady = true;
    return makeSseResponse([
      { event: 'build_started', data: { slice_id: 'cart-coupon' } },
      { event: 'stage_started', data: { stage: 'ignite' } },
      { event: 'stage_finished', data: { stage: 'ignite', status: 'passed' } },
      { event: 'stage_started', data: { stage: 'fast_api' } },
      { event: 'build_finished', data: { status: 'preview_ready', passed: true, preview_ready: true, summary: 'Preview 已就绪' } },
    ]);
  }

  if (url.pathname.endsWith('/deep-acceptance-stream')) {
    stateRecord.deepAcceptanceRequests += 1;
    stateRecord.deepAcceptancePassed = true;
    stateRecord.previewDirty = false;
    return makeSseResponse(
      stateRecord.deepAcceptanceStreamEvents ?? [
        { event: 'deep_acceptance_started', data: { slice_id: 'cart-coupon' } },
        { event: 'stage_started', data: { stage: 'deep_acceptance' } },
        { event: 'stage_finished', data: { stage: 'deep_acceptance', passed: true } },
        { event: 'deep_acceptance_finished', data: { passed: true, deep_acceptance_passed: true, summary: 'E2E + Fuzz 全部通过' } },
      ],
    );
  }

  if (url.pathname.endsWith('/finalize')) {
    stateRecord.finalizeRequests += 1;
    stateRecord.sliceStatus = 'finalized';
    return Response.json({
      ok: true,
      slice_id: 'cart-coupon',
      lifecycle: 'finalized',
      state: { lifecycle: 'finalized' },
      kb_sync: { ok: true },
    });
  }

  if (url.pathname.endsWith('/revert-checkpoint')) {
    const parsed = revertReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
    stateRecord.revertRequests.push(parsed);
    if (stateRecord.revertErrorMessage) {
      return Response.json({ error: stateRecord.revertErrorMessage }, { status: 500 });
    }
    return Response.json({
      ok: true,
      slice_id: 'cart-coupon',
      worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
      reverted_to: parsed.commit_sha ?? 'abc1234',
      reverted_paths: parsed.paths ?? ['frontend/src/Cart.tsx'],
      preview_dirty: true,
      deep_acceptance_passed: false,
      contract_drifted: false,
      drift_reasons: [],
    });
  }

  if (url.pathname === '/api/small-model/generate') return Response.json({ text: 'feature' });
  if (url.pathname === '/api/fda/studio/slices/intake') {
    stateRecord.intakeRequests += 1;
    return Response.json({
      ok: true,
      slice_id: 'coupon-schema',
      title: '给订单表新增优惠券字段',
      scope: 'fullstack',
      track: 'feature',
      worktree_dir: '/workspace/.worktrees/shop-app/coupon-schema',
      draft_intent_path: '.fda/drafts/coupon-schema/intent.json',
      draft_c4_path: '.fda/drafts/coupon-schema/intent.c4',
    });
  }

  if (url.pathname === '/api/dev-servers') {
    if (stateRecord.discovery) return stateRecord.discovery;
    return Response.json({ servers: [
      { port: 7101, url: 'http://localhost:7101/', directory: stateRecord.managedDirectory, command: 'vite' },
      { port: 5173, url: 'http://localhost:5173/', directory: stateRecord.previousDirectory, command: 'vite' },
    ] });
  }
  if (url.pathname === '/api/fda/studio/insights') {
    const clarifying = stateRecord.sliceStatus === 'clarifying';
    return Response.json({
      schema_version: '1',
      slice_id: 'cart-coupon',
      lifecycle: clarifying ? 'clarifying' : 'verified',
      preview_port: stateRecord.managedDirectory ? 7101 : null,
      workflow_steps: clarifying
        ? [
            {
              step_number: 1,
              stage: 'ignite',
              label_zh: '环境点火',
              label_en: 'Environment ignition',
              execution_kind: 'command',
              status: 'passed',
              attempt_count: 1,
              summary: '',
              output_refs: [],
            },
            {
              step_number: 2,
              stage: 'clarify',
              label_zh: '需求澄清',
              label_en: 'Clarify',
              execution_kind: 'agent',
              status: 'waiting',
              attempt_count: 1,
              summary: '',
              output_refs: [],
            },
          ]
        : [],
      attempts: [],
      eval_summary: null,
      retro_ledger: {
        schema_version: '1',
        candidates: [],
        rejected_cooldowns: [],
        verified_slice_ids: [],
        latest_run_id: null,
      },
      retro_items: [],
      retro_counts_by_layer: { sut_knowledge: 0, agent_skill: 0, platform_engine: 0 },
    });
  }

  return Response.json({ ok: true });
}

const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  try {
    return await handleMockFetch(input, init);
  } finally {
    queueMicrotask(notifyStateWaiters);
  }
});

const { resolvePreviewWorkspaceKey } = await import('@/stores/appStudioStageHelpers');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const {
  normalizeRevertPaths,
  reduceBuildStreamEvent,
  useAppStudioStageStore,
} = await import('@/stores/useAppStudioStageStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
const { useInputStore } = await import('@/sync/input-store');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { createProjectIdFromPath } = await import('@/lib/projectId');
testProjectId = createProjectIdFromPath('/workspace/shop-app') ?? 'proj-shop';
const { LivePreviewPane } = await import('./LivePreviewPane');
const { AppStudioMainSplit } = await import('../AppStudioMainSplit');
const { MobileStudioChatContext } = await import('../host/mobileStudio');
const { CodeWalkthroughDrawer } = await import('../CodeWalkthroughDrawer');
const { AppStudioChatCards } = await import('../chat-cards/AppStudioChatCards');
const { AppStudioNextStepSuggestions } = await import('../chat-cards/AppStudioNextStepSuggestions');
const { buildProjectNextStepSuggestions } = await import('../chat-cards/nextStepSuggestions');
const { AppStudioTurnActionBar } = await import('../chat-cards/AppStudioTurnActionBar');
const { checkGlobalChatEditBeforeSend } = await import('../chat-cards/globalChatGuardCheck');
const { extractRoutesFromFilePaths, extractRoutesFromRouterSource } = await import('./previewRoutes');

let mountedRoot: Root | null = null;
let container: HTMLDivElement | null = null;
const extraWindows: Window[] = [];

function queryButton(root: ParentNode | null | undefined, selector: string): HTMLButtonElement | null {
  const node = root?.querySelector(selector);
  return node instanceof dom.HTMLButtonElement ? node : null;
}

async function clickTrigger(selector: string) {
  const trigger = queryButton(container, selector);
  if (!trigger) throw new Error(`Missing trigger: ${selector}`);
  await act(async () => {
    trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
    trigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    trigger.click();
  });
}

async function openMoreMenu() {
  await clickTrigger('[data-preview-more-trigger]');
  const menu = document.querySelector<HTMLElement>('[data-preview-more-menu]');
  if (!menu) throw new Error('Missing stage actions menu');
  return menu;
}

async function openPreviewSetting(setting: 'role' | 'theme') {
  await clickTrigger(`[data-preview-toolbar] [data-preview-${setting}-trigger]`);
}

function queryInput(root: ParentNode | null | undefined, selector: string): HTMLInputElement | null {
  const node = root?.querySelector(selector);
  return node instanceof dom.HTMLInputElement ? node : null;
}

function queryIframe(root: ParentNode | null | undefined, selector: string): HTMLIFrameElement | null {
  const node = root?.querySelector(selector);
  return node instanceof dom.HTMLIFrameElement ? node : null;
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 40; i += 1) {
      await Promise.resolve();
    }
  });
}

async function waitForCondition(predicate: () => boolean): Promise<void> {
  for (let pass = 0; pass < 40; pass += 1) {
    if (predicate()) return;
    await act(async () => {
      await Promise.resolve();
    });
  }
  while (!predicate()) {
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
        const mutationObserver = new MutationObserver(wake);
        observer = mutationObserver;
        mutationObserver.observe(container, { childList: true, subtree: true, attributes: true });
      }
      stateWaiters.add(wake);
    });
    await act(async () => {
      for (let i = 0; i < 10; i += 1) {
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

function setupStudioContext(): void {
  useProjectsStore.setState({
    projects: [{ id: testProjectId, path: '/workspace/shop-app', label: 'shop-app' }],
    activeProjectId: testProjectId,
  });
  useAppStudioStore.setState({
    activeStageTab: 'preview',
    activeProjectId: testProjectId,
    activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
    activeSliceId: 'cart-coupon',
    activeRequirementTitle: '购物车优惠券',
    activeRequirementStatus: stateRecord.sliceStatus,
    activeChatScopeKind: 'requirement',
    previewPath: '/orders',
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
            status: stateRecord.sliceStatus,
            lifecycle: stateRecord.deepAcceptancePassed ? 'accepted' : 'verified',
            worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
            branch: 'slice/cart-coupon',
            main_session_id: 'ses-cart-main',
            prototype_ready: false,
            preview_ready: stateRecord.previewReady,
            preview_dirty: stateRecord.previewDirty,
            fast_verify_passed: stateRecord.previewReady,
            deep_acceptance_passed: stateRecord.deepAcceptancePassed,
            archived: stateRecord.sliceStatus === 'finalized',
          },
        ],
        archived: [],
      },
    },
  });
  useInputStore.getState().setComposerAddress({
    inline: { directory: '/workspace/.worktrees/shop-app/cart-coupon', sessionKey: 'ses-cart-main' },
    attachments: null,
  });
}

type HappyBrowserWindow = Window['window'];

interface AttachedIframeMock {
  frameWindow: HappyBrowserWindow;
  posted: PostedHostMessage[];
}

function attachIframeMockWindow(iframe: HTMLIFrameElement): AttachedIframeMock {
  const frameDom = new Window({ url: 'https://local.test/' });
  extraWindows.push(frameDom);
  const posted: PostedHostMessage[] = [];
  const origPost = frameDom.window.postMessage.bind(frameDom.window);
  spyOn(frameDom.window, 'postMessage').mockImplementation((message: Parameters<typeof origPost>[0]) => {
    const parsed = postedHostMessageSchema.safeParse(message);
    if (parsed.success) {
      posted.push(parsed.data);
    }
  });
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: frameDom.window,
  });
  return { frameWindow: frameDom.window, posted };
}

function dispatchBridgeMessage(
  origin: string,
  source: HappyBrowserWindow | null,
  data: JsonValue,
): void {
  const event = new dom.MessageEvent('message', { origin, source, data });
  dom.window.dispatchEvent(event);
}

afterAll(() => {
  fetchSpy.mockRestore();
  for (const w of extraWindows) {
    void w.happyDOM.close();
  }
  for (const [key] of Object.entries(globals)) {
    const desc = previous.get(key);
    if (desc) Object.defineProperty(globalThis, key, desc);
    else Reflect.deleteProperty(globalThis, key);
  }
  void dom.happyDOM.close();
});

describe('AppStudioStage, LivePreviewPane, CodeWalkthroughDrawer & AppStudioChatCards', () => {
  beforeEach(() => {
    resetFetchState();
    dom.localStorage.clear();
    dom.history.replaceState(null, '', 'https://local.test/?preview-path=%2Forders');
    useAppStudioStore.getState().resetStudioStateForTests();
    useAppStudioStageStore.getState().resetStageStateForTests();
    useInputStore.getState().setComposerAddress(null);
    useInputStore.getState().setPendingInputText(null);
    setupStudioContext();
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

  test('routes replayed smoke failures once to the FDA-bound session', async () => {
    const { dispatchBoundStudioRepair } = await import('@/lib/app-studio/dispatchBoundStudioRepair');
    const { getRuntimeKey } = await import('@/lib/runtime-switch');
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    const id = 'ses-cart-main';
    useSelectionStore.getState().saveSessionModelSelection(id, 'openai', 'model-a');
    const send = spyOn(opencodeClient, 'sendMessage').mockResolvedValue('ok');
    const input = {
      projectDir: '/workspace/shop-app', targetDir: '/workspace/.worktrees/shop-app/cart-coupon',
      sliceId: 'cart-coupon', runtimeKey: getRuntimeKey(), dispatchId: 'preview/2', text: 'smoke failure',
    };
    try {
      await Promise.all([dispatchBoundStudioRepair(input), dispatchBoundStudioRepair(input)]);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0]?.[0]).toMatchObject({ id, directory: input.targetDir, runtimeKey: input.runtimeKey, text: input.text });
    } finally {
      send.mockRestore();
    }
  });

  test('drops old runtime events and registration results after a runtime switch', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { getRuntimeKey, getRuntimeApiBaseUrl, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    const switchAway = () => switchRuntimeEndpoint({ apiBaseUrl: 'https://studio-runtime-two.test', runtimeKey: 'studio-two' });
    const studio = useAppStudioStageStore.getState();
    const workspaceKey = cartPreviewKey();
    const targetDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const tree = spyOn(appStudioApi, 'getProjectRequirements');
    const register = spyOn(appStudioApi, 'registerPreviewTarget');
    const build = spyOn(appStudioApi, 'buildSliceStream').mockImplementation(async (_id, _input, emit) => {
      switchAway();
      emit({ event: 'stage_started', data: { stage: 'service_health' } });
      emit({ event: 'build_finished', data: { status: 'preview_ready', passed: true, preview_ready: true,
        preview_url: 'http://127.0.0.1:55001' } });
    });
    try {
      useAppStudioStore.setState({ activeRequirementStatus: 'clarifying' });
      await studio.confirmAndStartBuild('cart-coupon', targetDir, '/workspace/shop-app');
      expect(register).not.toHaveBeenCalled();
      expect(tree).not.toHaveBeenCalled();
      expect(useAppStudioStageStore.getState().buildStreamByWorkspace[workspaceKey]).toBeUndefined();
      switchRuntimeEndpoint(original);
      build.mockImplementation(async (_id, _input, emit) => {
        emit({ event: 'build_finished', data: { status: 'preview_ready', passed: true, preview_ready: true,
          preview_url: 'http://127.0.0.1:55001' } });
      });
      register.mockImplementation(async () => {
        expect(useAppStudioStageStore.getState().previewTargetRegistration?.()).toBe(true);
        switchAway();
        expect(useAppStudioStageStore.getState().previewTargetRegistration).toBeNull();
        return { target: { workspaceKey, host: '127.0.0.1', port: 55001, protocol: 'http' }, ok: true };
      });
      await studio.confirmAndStartBuild('cart-coupon', targetDir, '/workspace/shop-app');
      expect(register).toHaveBeenCalledTimes(1);
      expect(useAppStudioStageStore.getState().previewTargetRegistration).toBeNull();
      expect(useAppStudioStageStore.getState().previewReloadByWorkspace[workspaceKey]).toBeUndefined();
      expect(useAppStudioStageStore.getState().buildStreamByWorkspace[workspaceKey]).toBeUndefined();
      expect(useAppStudioStore.getState().activeRequirementStatus).toBe('clarifying');
      switchRuntimeEndpoint(original);
      tree.mockImplementation(async () => {
        await Promise.resolve();
        switchAway();
        throw new Error('late stale tree');
      });
      await useAppStudioStore.getState().loadProjectRequirements('/workspace/shop-app', { force: true });
      expect(useAppStudioStore.getState().requirementsLoadingByProject['/workspace/shop-app']).toBe(false);
      expect(useAppStudioStore.getState().requirementsErrorByProject['/workspace/shop-app']).toBeNull();
    } finally {
      switchRuntimeEndpoint(original);
      build.mockRestore();
      register.mockRestore();
      tree.mockRestore();
    }
  });

  test('a deferred build result leaves the selected sibling requirement untouched', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const a = '/workspace/.worktrees/shop-app/cart-coupon';
    let finish!: () => void;
    const deferred = new Promise<void>((resolve) => { finish = resolve; });
    const build = spyOn(appStudioApi, 'buildSliceStream').mockImplementation(async (_slice, _input, emit) => {
      await deferred;
      emit({ event: 'build_finished', data: { passed: true, preview_ready: true, status: 'preview_ready' } });
    });
    try {
      mount(<LivePreviewPane />);
      const result = useAppStudioStageStore.getState().confirmAndStartBuild('cart-coupon', a, '/workspace/shop-app');
      act(() => useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/checkout', activeSliceId: 'checkout', activeRequirementStatus: 'clarifying',
      }));
      const sibling = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
      expect(sibling).toBeTruthy();
      await act(async () => { finish(); await result; });
      expect(useAppStudioStore.getState().activeRequirementStatus).toBe('clarifying');
      expect(queryIframe(container, 'iframe[data-app-preview-iframe="true"]')).toBe(sibling);
      expect(useAppStudioStageStore.getState().buildStreamByWorkspace[cartPreviewKey()]?.status).toBe('preview_ready');
    } finally {
      finish();
      build.mockRestore();
    }
  });

  test('finishes A repair in the background without changing B status or reloading its frame', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    const a = '/workspace/.worktrees/shop-app/cart-coupon';
    const b = '/workspace/.worktrees/another-app/cart-coupon';
    const slice = 'cart-coupon';
    const owner = 'ses-cart-main';
    useSelectionStore.getState().saveSessionModelSelection(owner, 'openai', 'model-a');
    const send = spyOn(opencodeClient, 'sendMessage').mockResolvedValue('ok');
    let completeRepair!: () => void;
    const implementation = new Promise<void>((resolve) => { completeRepair = resolve; });
    const insights = spyOn(appStudioApi, 'getInsights').mockImplementation(async () => {
      await implementation;
      return runInsightsSchema.parse({
        slice_id: slice, lifecycle: 'implemented', implementation_round: 3, workflow_steps: [],
        attempts: [{ order: 3, role: 'implement', stage: 'implement', session_id: 'specialist',
          state: 'completed', started_at: '2026-12-15T00:00:00Z' }],
        eval_summary: null, retro_ledger: {}, retro_items: [], retro_counts_by_layer: {},
      });
    });
    let builds = 0;
    const build = spyOn(appStudioApi, 'buildSliceStream').mockImplementation(async (sliceId, input, emit) => {
      expect([sliceId, input.targetDir]).toEqual([slice, a]);
      builds += 1;
      if (builds === 1) {
        emit({ event: 'build_finished', data: { status: 'failed', passed: false, preview_ready: false,
          auto_repair_context: { slice_id: slice, failed_stage: 'smoke', implementation_round: 2,
            diagnostics: ['smoke failed'], retest_cases: ['cart'], next_action: 'delegate_implement' } } });
      } else {
        emit({ event: 'build_finished', data: { status: 'preview_ready', passed: true,
          preview_ready: true, preview_url: 'http://127.0.0.1:53217' } });
      }
    });
    try {
      mount(<LivePreviewPane />);
      await act(async () => {
        await useAppStudioStageStore.getState().confirmAndStartBuild(slice, a, '/workspace/shop-app');
      });
      expect(send.mock.calls.map(([call]) => [call.id, call.directory])).toEqual([[owner, a]]);
      expect(stateRecord.previewTargetsRegistered).toEqual([]);
      act(() => useAppStudioStore.setState({ activeTargetDirectory: b, activeRequirementStatus: 'clarifying' }));
      const bFrame = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
      expect(bFrame).toBeTruthy();
      completeRepair();
      await waitForCondition(() => (useAppStudioStageStore.getState().previewReloadByWorkspace[cartPreviewKey()] ?? 0) === 1);
      expect(builds).toBe(2);
      expect(send).toHaveBeenCalledTimes(1);
      expect(stateRecord.previewTargetsRegistered).toEqual([{ workspaceKey: cartPreviewKey(), port: 53217 }]);
      expect(useAppStudioStore.getState().activeRequirementStatus).toBe('clarifying');
      expect(queryIframe(container, 'iframe[data-app-preview-iframe="true"]')).toBe(bFrame);
      act(() => useAppStudioStore.setState({ activeTargetDirectory: a }));
      const aFrame = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
      expect(aFrame).not.toBe(bFrame);
      expect(aFrame?.getAttribute('src')).toBe(`/__app_preview/${cartPreviewKey()}/orders`);
    } finally {
      completeRepair();
      send.mockRestore();
      insights.mockRestore();
      build.mockRestore();
    }
  });

  test('binds the verified FDA port after resume only for the active worktree', async () => {
    stateRecord.previewTargetsOverride = { targets: [] };
    stateRecord.managedDirectory = '/workspace/.worktrees/shop-app/cart-coupon/frontend';
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(stateRecord.previewTargetsRegistered).toEqual([{ workspaceKey: cartPreviewKey(), port: 7101 }]);
    expect(queryIframe(container, 'iframe[data-app-preview-iframe="true"]')?.getAttribute('src'))
      .toBe(`/__app_preview/${cartPreviewKey()}/orders`);
  });

  test('replaces an old port occupied by a sibling worktree with the current verified port', async () => {
    stateRecord.managedDirectory = '/workspace/.worktrees/shop-app/cart-coupon/frontend';
    stateRecord.previousDirectory = '/workspace/.worktrees/shop-app/cart-coupon-old';
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(stateRecord.previewTargetsRegistered).toEqual([{ workspaceKey: cartPreviewKey(), port: 7101 }]);
  });

  test('waits for the selected requirement tree and ownership without navigating to the host folder or prototype', async () => {
    const { buildProjectRequirementTree } = await import('../sidebar/projectRequirementModel');
    const { scopeKeyFor } = await import('@/stores/appStudioScope');
    const { requirementsByProject, activeTargetDirectory, activeSliceId } = useAppStudioStore.getState();
    const tree = requirementsByProject['/workspace/shop-app'];
    const sessionId = 'ses-cart-main';
    const previous = useSessionUIStore.getState().currentSessionId;
    let finish: (value: Response) => void = () => {};
    stateRecord.discovery = new Promise<Response>((resolve) => { finish = resolve; });
    const src = () => queryIframe(container, 'iframe[data-app-preview-iframe]')?.getAttribute('src');
    try {
      useSessionUIStore.setState({ currentSessionId: sessionId });
      useAppStudioStore.setState({
        selectedRequirement: { projectId: testProjectId, sessionId, scope: scopeKeyFor(activeTargetDirectory, activeSliceId) },
        activeSliceId: null,
        activeChatScopeKind: 'global-chat',
        activeTargetDirectory: '/workspace/.worktrees/shop-app/previous',
        requirementsByProject: {},
      });
      mount(<AppStudioMainSplit><div>Chat</div></AppStudioMainSplit>);
      await flushMicrotasks();
      expect(src()).toBe('about:blank');
      expect(container?.querySelector('[data-preview-restoring]')).not.toBeNull();
      const ready = { '/workspace/shop-app': { ...tree, active: tree.active.map(item => ({ ...item, prototype_ready: true })) } };
      await act(async () => { useAppStudioStore.setState({ requirementsByProject: ready }); });
      expect(src()).toBe('about:blank');
      const groups = buildProjectRequirementTree(useProjectsStore.getState().projects, [], ready);
      await act(async () => {
        useAppStudioStore.getState().syncScopeFromDirectory('/workspace/.worktrees/shop-app/previous', groups, { currentSessionId: sessionId });
      });
      expect(src()).toBe('about:blank');
      expect(container?.querySelector('[data-draft-prototype-banner]')).toBeNull();
      finish(Response.json({ servers: [
        { port: 5173, url: 'http://localhost:5173/', directory: stateRecord.previousDirectory, command: 'vite' },
      ] }));
      await flushMicrotasks();
      expect(src()).toBe(`/__app_preview/${cartPreviewKey()}/orders`);
      expect(container?.querySelector('[data-preview-restoring]')).toBeNull();
    } finally {
      await act(async () => { useSessionUIStore.setState({ currentSessionId: previous }); });
    }
  });

  test('retries a failed tree and keeps the previous folder closed when the session arrives last', async () => {
    const { buildProjectRequirementTree } = await import('../sidebar/projectRequirementModel');
    const { scopeKeyFor } = await import('@/stores/appStudioScope');
    const { activeTargetDirectory, activeSliceId } = useAppStudioStore.getState();
    const previous = useSessionUIStore.getState().currentSessionId;
    const sessionId = 'ses-cart-main';
    const dir = '/workspace/shop-app';
    const older = '/workspace/.worktrees/shop-app/previous';
    try {
      useSessionUIStore.setState({ currentSessionId: null });
      useAppStudioStore.setState({
        selectedRequirement: { projectId: testProjectId, sessionId, scope: scopeKeyFor(activeTargetDirectory, activeSliceId) },
        activeSliceId: null,
        activeChatScopeKind: 'global-chat',
        activeTargetDirectory: older,
        requirementsByProject: {},
        requirementsErrorByProject: { [dir]: 'offline' },
      });
      mount(<AppStudioMainSplit><div>Chat</div></AppStudioMainSplit>);
      await flushMicrotasks();
      expect(container?.querySelector('[data-preview-unavailable]')).not.toBeNull();
      await act(async () => queryButton(container, '[data-preview-refresh]')?.click());
      await flushMicrotasks();
      const { requirementsByProject } = useAppStudioStore.getState();
      expect(requirementsByProject[dir]?.active[0]?.slice_id).toBe('cart-coupon');
      expect(container?.querySelector('[data-preview-restoring]')).not.toBeNull();
      expect(queryIframe(container, 'iframe[data-app-preview-iframe]')?.getAttribute('src')).toBe('about:blank');
      const groups = buildProjectRequirementTree(useProjectsStore.getState().projects, [], requirementsByProject);
      await act(async () => {
        useSessionUIStore.setState({ currentSessionId: sessionId });
        useAppStudioStore.getState().syncScopeFromDirectory(older, groups, { currentSessionId: sessionId });
      });
      await flushMicrotasks();
      expect(queryIframe(container, 'iframe[data-app-preview-iframe]')?.getAttribute('src'))
        .toBe(`/__app_preview/${cartPreviewKey()}/orders`);
    } finally {
      await act(async () => { useSessionUIStore.setState({ currentSessionId: previous }); });
    }
  });

  test('shows an unavailable registry and recovers with the existing preview refresh control', async () => {
    stateRecord.registryUnavailable = true;
    mount(<AppStudioMainSplit><div>Chat</div></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(container?.querySelector('[data-preview-restoring]')).toBeNull();
    expect(container?.querySelector('[data-preview-unavailable]')).not.toBeNull();
    stateRecord.registryUnavailable = false;
    await act(async () => queryButton(container, '[data-preview-refresh]')?.click());
    await flushMicrotasks();
    expect(queryIframe(container, 'iframe[data-app-preview-iframe]')?.getAttribute('src'))
      .toBe(`/__app_preview/${cartPreviewKey()}/orders`);
  });

  test('waits for ownership before opening a restored preview', async () => {
    let finish: (value: Response) => void = () => {};
    stateRecord.discovery = new Promise<Response>((resolve) => { finish = resolve; });
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    const src = () => queryIframe(container, 'iframe[data-app-preview-iframe]')?.getAttribute('src');
    expect(src()).toBe('about:blank');
    finish(Response.json({ servers: [
      { port: 5173, url: 'http://localhost:5173/', directory: stateRecord.previousDirectory, command: 'vite' },
    ] }));
    await flushMicrotasks();
    expect(src()).toBe(`/__app_preview/${cartPreviewKey()}/orders`);
  });

  test('keeps a restored preview closed if server ownership is unavailable', async () => {
    stateRecord.discovery = Promise.resolve(new Response(null, { status: 503 }));
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(queryIframe(container, 'iframe[data-app-preview-iframe]')?.getAttribute('src')).toBe('about:blank');
    expect(stateRecord.previewTargetsRegistered).toEqual([]);
  });

  test('stops displaying a matching saved port when it is now owned by a sibling', async () => {
    stateRecord.previewTargetsOverride = { targets: [
      { workspaceKey: cartPreviewKey(), port: 7101, host: '127.0.0.1', protocol: 'http' },
    ] };
    stateRecord.managedDirectory = '/workspace/.worktrees/shop-app/cart-coupon-old/frontend';
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(queryIframe(container, 'iframe[data-app-preview-iframe="true"]')?.getAttribute('src')).toBe('about:blank');
    expect(stateRecord.previewTargetsRegistered).toEqual([]);
  });

  test('keeps an explicit live preview owned by the same worktree', async () => {
    stateRecord.managedDirectory = '/workspace/.worktrees/shop-app/cart-coupon/frontend';
    stateRecord.previousDirectory = '/workspace/.worktrees/shop-app/cart-coupon';
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(stateRecord.previewTargetsRegistered).toEqual([]);
  });

  test('rejects a reused preview port from a sibling worktree with a shared prefix', async () => {
    stateRecord.previewTargetsOverride = { targets: [] };
    stateRecord.managedDirectory = '/workspace/.worktrees/shop-app/cart-coupon-old/frontend';
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(stateRecord.previewTargetsRegistered).toEqual([]);
  });

  test('offers workflow progress until the current requirement has a preview', async () => {
    stateRecord.previewReady = false;
    stateRecord.previewTargetsOverride = { targets: [] };
    setupStudioContext();
    mount(<AppStudioMainSplit><div>Chat</div></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(container?.querySelector('[data-preview-empty]')).not.toBeNull();
    expect(container?.querySelector('[data-app-preview-iframe]')).toBeNull();
    expect(container?.querySelectorAll('[data-preview-more-trigger]')).toHaveLength(1);
    await act(async () => queryButton(container, '[data-preview-progress]')?.click());
    expect(useAppStudioStore.getState().activeStageTab).toBe('insights');
    expect(useAppStudioStore.getState().activeInsightsSection).toBe('workflow');
    expect(stateRecord.buildRequests).toBe(0);
  });

  test('replaces the waiting state with the draft as soon as it becomes available', async () => {
    stateRecord.previewReady = false;
    stateRecord.previewTargetsOverride = { targets: [] };
    setupStudioContext();
    mount(<AppStudioMainSplit><div>Chat</div></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(container?.querySelector('[data-preview-empty]')).not.toBeNull();
    const dir = '/workspace/shop-app';
    const tree = useAppStudioStore.getState().requirementsByProject[dir];
    await act(async () => {
      useAppStudioStore.setState({ requirementsByProject: {
        [dir]: { ...tree, active: tree.active.map(item => ({ ...item, prototype_ready: true })) },
      } });
    });
    expect(container?.querySelector('[data-preview-empty]')).toBeNull();
    expect(queryIframe(container, '[data-app-preview-iframe]')?.getAttribute('src')).toContain('/api/fda/studio/prototype?');
  });

  test('shows the explicitly bound workspace while FDA verification is blocked without changing the gate', async () => {
    stateRecord.previewReady = false;
    setupStudioContext();
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(queryIframe(container, 'iframe[data-app-preview-iframe="true"]')?.getAttribute('src'))
      .toBe(`/__app_preview/${cartPreviewKey()}/orders`);
    expect(useAppStudioStore.getState().requirementsByProject['/workspace/shop-app'].active[0].preview_ready).toBe(false);
  });

  test('shows theme and role in the preview toolbar and only code actions in More', async () => {
    mount(<AppStudioMainSplit><div>Chat</div></AppStudioMainSplit>);
    await flushMicrotasks();
    const header = container?.querySelector('[data-stage-topbar]');
    const tabs = header?.querySelectorAll('[role="tab"]');
    expect(tabs).toHaveLength(4);
    for (const tab of tabs ?? []) {
      expect(tab.textContent?.trim()).toBeTruthy();
      expect(Boolean(tab.querySelector('.sr-only'))).toBe(false);
    }
    const toolbar = header?.querySelector('[data-preview-toolbar]');
    for (const action of ['refresh', 'route-input', 'pick-toggle', 'draw-toggle', 'theme-trigger', 'role-trigger', 'open-external']) {
      expect(toolbar?.querySelector(`[data-preview-${action}]`)).toBeTruthy();
    }
    expect(toolbar?.querySelectorAll('[data-preview-viewport]')).toHaveLength(3);
    expect(header?.querySelector('[data-preview-port-trigger], [data-stage-code-drawer-trigger]')).toBeNull();
    const menu = await openMoreMenu();
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(2);
    expect(menu.querySelector('[data-stage-view-code]')).not.toBeNull();
    expect(menu.querySelector('[data-stage-code-drawer-trigger]')).not.toBeNull();
    expect(menu.querySelector('[data-stage-download-zip]')).toBeNull();
  });

  test('hosted desktop keeps the same draft through breakpoints, remounts, locale and focus changes', async () => {
    const { useI18nStore } = await import('@/lib/i18n');
    const original = dom.location.href;
    const matchMedia = window.matchMedia.bind(window);
    const media = matchMedia('(min-width: 900px)');
    const browser = spyOn(window, 'matchMedia').mockImplementation(query =>
      query === media.media ? media : matchMedia(query));
    const resize = (width: number) => {
      Object.defineProperty(media, 'matches', { configurable: true, value: width >= 900 });
      media.dispatchEvent(new Event('change'));
    };
    const meta = document.createElement('meta');
    meta.name = 'app-studio-desktop';
    meta.content = '1';
    const split = () => container?.querySelector<HTMLElement>('[data-app-studio-split]');
    const button = (label: string) => {
      const item = container?.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
      if (!item) throw new Error(`Missing control ${label}`);
      return item;
    };
    const click = (label: string) => act(() => button(label).click());
    const render = (key: number) => mount(
      <AppStudioMainSplit key={key}><textarea data-chat-input defaultValue="draft" /></AppStudioMainSplit>,
    );
    try {
      dom.happyDOM.setURL('https://aba1-studio.localhost/');
      resize(1200);
      render(0);
      await flushMicrotasks();
      expect(container?.querySelector('.ds-chat-bar')).toBeNull();
      document.head.append(meta);
      render(1);
      await flushMicrotasks();
      expect(container?.querySelectorAll('[data-stage-tab] .ds-stage-icon')).toHaveLength(4);
      expect(container?.querySelectorAll('[data-studio-conversations]')).toHaveLength(1);
      expect(container?.querySelector('.ds-preview-size')).not.toBeNull();
      expect(container?.querySelector('.ds-preview-wait')?.textContent).toContain('Retry');
      const input = container?.querySelector<HTMLTextAreaElement>('textarea');
      await click('Widen chat');
      await click('Collapse chat');
      await act(async () => { resize(899); });
      expect(container?.querySelector('.ds-chat-bar')).toBeNull();
      expect(split()?.dataset.dsMode).toBeUndefined();
      await act(async () => { resize(900); });
      expect(split()?.dataset.dsMode).toBe('folded');
      await click('Open and focus composer');
      expect(document.activeElement === input).toBe(true);
      expect(input?.value).toBe('draft');
      expect(split()?.dataset.dsMode).toBe('wide');
      const restore = button('Restore split');
      await act(async () => { await useI18nStore.getState().applyProfileLocale('zh-CN'); });
      expect(button('恢复分栏') === restore).toBe(true);
      await click('收起对话');
      await click('专注模式');
      render(2);
      await flushMicrotasks();
      expect(split()?.dataset.dsMode).toBe('focus');
      const focus = button('退出专注模式 (Esc)');
      const popup = document.createElement('div');
      popup.setAttribute('role', 'dialog');
      document.body.append(popup);
      const escape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      await act(async () => { focus.dispatchEvent(escape()); });
      expect(split()?.dataset.dsMode).toBe('focus');
      popup.remove();
      await act(async () => { document.body.dispatchEvent(escape()); });
      expect(document.activeElement === focus).toBe(true);
      expect(split()?.dataset.dsMode).toBe('folded');
      const attach = document.createElement('button');
      attach.dataset.tableAttachChat = '';
      container?.querySelector('[data-app-studio-stage-shell]')?.append(attach);
      await act(async () => { attach.click(); });
      expect(split()?.dataset.dsMode).toBe('wide');
      await click('恢复分栏');
      expect(split()?.dataset.dsMode).toBeUndefined();

      const tabs = Array.from(container?.querySelectorAll<HTMLButtonElement>('[data-stage-tab]') ?? []);
      tabs[1].disabled = true;
      for (const tab of tabs) Object.defineProperty(tab, 'getClientRects', { value: () => [new dom.DOMRect(0, 0, 48, 28)] });
      const arrow = (key: string, ctrlKey = false) => new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true });
      tabs[0].focus();
      tabs[0].dispatchEvent(arrow('ArrowRight', true));
      expect(document.activeElement === tabs[0]).toBe(true);
      tabs[0].dispatchEvent(arrow('ArrowRight'));
      expect(document.activeElement === tabs[2]).toBe(true);
      expect(tabs[0].getAttribute('aria-selected')).toBe('true');
      tabs[2].dispatchEvent(arrow('End'));
      expect(document.activeElement === tabs[3]).toBe(true);
      tabs[3].dispatchEvent(arrow('Home'));
      expect(document.activeElement === tabs[0]).toBe(true);
      await act(async () => { await useI18nStore.getState().applyProfileLocale('ar'); });
      tabs[0].dispatchEvent(arrow('ArrowRight'));
      expect(document.activeElement === tabs[3]).toBe(true);
    } finally {
      meta.remove();
      await act(async () => {
        await useI18nStore.getState().applyProfileLocale('en');
        browser.mockRestore();
      });
      dom.happyDOM.setURL(original);
    }
  });

  test('hosted More offers view code, view changes, and download code', async () => {
    const originalUrl = dom.location.href;
    try {
      dom.happyDOM.setURL('https://aba1-studio.localhost/');
      mount(<LivePreviewPane drawerTarget="/workspace/shop-app" />);
      await flushMicrotasks();
      const menu = await openMoreMenu();
      expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(3);
      expect(menu.querySelector('[data-stage-view-code]')).not.toBeNull();
      expect(menu.querySelector('[data-stage-code-drawer-trigger]')).not.toBeNull();
      expect(menu.querySelector('[data-stage-download-zip]')).not.toBeNull();
    } finally {
      dom.happyDOM.setURL(originalUrl);
    }
  });

  test('the compact device picker switches viewport without a More menu', async () => {
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    await clickTrigger('[data-preview-viewport-trigger]');
    const phone = document.querySelector<HTMLElement>('[role="menuitem"][data-preview-viewport="mobile"]');
    expect(phone).toBeTruthy();
    await act(async () => phone?.click());
    expect(useAppStudioStageStore.getState().previewViewport).toBe('mobile');
    expect(container?.querySelectorAll('[data-preview-more-trigger]')).toHaveLength(0);
  });

  test('keeps loading through shell load until the active preview renders content', async () => {
    const origin = 'https://preview.example.test';
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    await act(async () => { useAppStudioStageStore.setState({ previewOrigin: origin }); });
    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe]');
    if (!iframe) throw new Error('Missing live frame');
    const { frameWindow } = attachIframeMockWindow(iframe);
    const ready = { source: 'oc-app-preview', type: 'preview-ready', payload: {} };
    const loading = () => container?.querySelector('[data-preview-loading]');
    await act(async () => {
      iframe.dispatchEvent(new Event('load'));
      dispatchBridgeMessage('https://other.example.test', frameWindow, ready);
      dispatchBridgeMessage(origin, dom.window, ready);
    });
    expect(loading()).toBeTruthy();
    await act(async () => dispatchBridgeMessage(origin, frameWindow, ready));
    expect(loading()).toBeNull();
  });

  test('a cross-origin role switch requires the reloaded frame to confirm the current request', async () => {
    const { applyPreviewIdentity } = await import('./previewIdentity');
    const origin = 'https://preview.example.test';
    useAppStudioStageStore.setState({ previewOrigin: origin });
    const iframe = document.createElement('iframe');
    const { frameWindow, posted } = attachIframeMockWindow(iframe);
    const applied = applyPreviewIdentity(iframe, [{ storage: 'sessionStorage', name: 'shop', value: '' }]);
    const requestId = posted[0]?.payload?.requestId;
    if (!requestId) throw new Error('Missing role switch request');
    const receipt = (id: string, ok: boolean) => ({
      source: 'oc-app-preview', type: 'preview-auth-result', payload: { requestId: id, ok },
    });
    dispatchBridgeMessage(origin, frameWindow, receipt(requestId, true));
    iframe.dispatchEvent(new Event('load'));
    expect(posted[1]?.type).toBe('verify-auth-token');
    expect(posted[1]?.payload?.requestId).toBe(requestId);
    dispatchBridgeMessage('https://other.example.test', frameWindow, receipt(requestId, false));
    dispatchBridgeMessage(origin, dom.window, receipt(requestId, false));
    dispatchBridgeMessage(origin, frameWindow, receipt('previous-request', false));
    dispatchBridgeMessage(origin, frameWindow, receipt(requestId, true));
    expect(await applied).toBe(true);
  });

  test('refreshes the actors after generation and verifies the session storage key on reload', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe]');
    if (!iframe) throw new Error('Missing live preview');
    const { frameWindow } = attachIframeMockWindow(iframe);
    const mint = appStudioApi.mintPreviewAuth;
    const mock = spyOn(appStudioApi, 'mintPreviewAuth').mockImplementation(async (input) => {
      const auth = await mint(input);
      return {
        ...auth,
        actors: [...auth.actors, { actor_id: 'seller', label: 'Seller', role: 'seller', available: true, authenticated: true }],
        storage_state: { sessionStorage: [{ name: 'shop', value: auth.access_token ?? '' }] },
      };
    });
    try {
      await openPreviewSetting('role');
      await flushMicrotasks();
      const seller = document.querySelector<HTMLElement>('[data-preview-role-option="seller"]');
      expect(seller).not.toBeNull();
      await act(async () => seller?.click());
      await flushMicrotasks();
      await act(async () => {
        frameWindow.sessionStorage.setItem('shop', 'token-for-seller');
        iframe.dispatchEvent(new Event('load'));
      });
      expect(container?.querySelector('[data-preview-role-trigger]')?.textContent).toContain('Seller');
    } finally {
      mock.mockRestore();
    }
  });

  test('a failed actor change keeps the applied role, reports the failure and sends no credential', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe]');
    if (!iframe) throw new Error('Missing live preview');
    await openPreviewSetting('role');
    const { posted } = attachIframeMockWindow(iframe);
    const mint = spyOn(appStudioApi, 'mintPreviewAuth').mockRejectedValueOnce(new Error('do not expose response'));
    try {
      await act(async () => document.querySelector<HTMLElement>('[data-preview-role-option="admin"]')?.click());
      await flushMicrotasks();
      expect(container?.querySelector('[data-preview-role-error]')?.textContent).toBeTruthy();
      expect(container?.textContent).not.toContain('do not expose response');
      expect(container?.querySelector('[data-preview-role-trigger]')?.textContent).toContain('普通会员');
      expect(posted.filter((m) => m.type === 'apply-auth-token')).toHaveLength(0);
    } finally {
      mint.mockRestore();
    }
  });

  test('AppStudioStage renders a responsive four-tab topbar with merged preview toolbar, dynamic CTA transitions, and opens CodeWalkthroughDrawer', async () => {
    mount(
      <AppStudioMainSplit>
        <div data-mock-chat="true">Chat Pane</div>
      </AppStudioMainSplit>,
    );
    await flushMicrotasks();

    const splitNode = container?.querySelector('[data-app-studio-split="true"]');
    expect(splitNode).not.toBeNull();
    const chatPane = container?.querySelector('[data-app-studio-chat-pane="true"]');
    expect(chatPane?.className).toContain('min-w-[320px]');

    const topbar = container?.querySelector('[data-stage-topbar="true"]');
    expect(topbar?.querySelector('[data-preview-toolbar="true"]')).not.toBeNull();

    const tabs = Array.from(container?.querySelectorAll('[role="tab"]') ?? []);
    expect(tabs.length).toBe(4);
    expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
      'Page preview',
      'Architecture',
      'Build & evaluation',
      'App management',
    ]);
    const { useI18nStore } = await import('@/lib/i18n/store');
    await act(async () => {
      await useI18nStore.getState().setLocale('zh-CN');
    });
    try {
      expect(container?.querySelector('[data-stage-tab="data-backend"]')?.textContent?.trim()).toBe('应用管理');
    } finally {
      await act(async () => {
        await useI18nStore.getState().setLocale('en');
      });
    }
    for (const tab of tabs) {
      expect(tab.className).toContain('whitespace-nowrap');
      expect(tab.className).toContain('shrink-0');
    }

    expect(queryButton(container, '[data-stage-tab="code"]')).toBeNull();
    const previewMoreMenu = await openMoreMenu();
    const viewCodeItem = previewMoreMenu.querySelector<HTMLElement>('[data-stage-view-code]');
    expect(viewCodeItem).not.toBeNull();
    await act(async () => {
      viewCodeItem?.click();
    });
    expect(container?.querySelector('[data-code-workspace-pane="true"]')).not.toBeNull();
    expect(topbar?.querySelector('[data-preview-toolbar="true"]')).toBeNull();
    const codeActions = await openMoreMenu();
    expect(codeActions.querySelector('[data-stage-view-code]')).not.toBeNull();
    expect(codeActions.querySelector('[data-stage-code-drawer-trigger]')).not.toBeNull();
    expect(codeActions.querySelector('[data-preview-port-trigger]')).toBeNull();
    await act(async () => {
      codeActions.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    const specTab = queryButton(container, '[data-stage-tab="spec"]');
    await act(async () => {
      specTab?.click();
    });
    expect(container?.querySelector('[data-feature-diagram-hub="true"]')).not.toBeNull();

    const insightsTab = queryButton(container, '[data-stage-tab="insights"]');
    await act(async () => {
      insightsTab?.click();
    });
    expect(container?.querySelector('[data-run-insights-pane="true"]')).not.toBeNull();
    const testsTab = queryButton(container, '[data-run-insights-nav-item="tests"]');
    await act(async () => {
      testsTab?.click();
    });
    expect(container?.querySelector('[data-tests-hub-pane="true"]')).not.toBeNull();

    const previewTab = queryButton(container, '[data-stage-tab="preview"]');
    await act(async () => {
      previewTab?.click();
    });

    const cta = queryButton(container, '[data-stage-primary-cta="true"]');
    expect(cta?.textContent).toContain('深度验收');
    await act(async () => {
      cta?.click();
    });
    await flushMicrotasks();
    expect(stateRecord.deepAcceptanceRequests).toBe(1);

    const updatedCta = queryButton(container, '[data-stage-primary-cta="true"]');
    expect(updatedCta?.textContent).toContain('Publish');

    await act(async () => {
      updatedCta?.click();
    });
    await flushMicrotasks();
    expect(stateRecord.finalizeRequests).toBe(1);

    const drawerBtn = (await openMoreMenu()).querySelector<HTMLElement>('[data-stage-code-drawer-trigger]');
    expect(drawerBtn).not.toBeNull();
    await act(async () => {
      drawerBtn?.click();
    });
    await flushMicrotasks();

    const drawer = container?.querySelector('[data-app-studio-code-drawer="true"]');
    expect(drawer).not.toBeNull();

    act(() => {
      useAppStudioStageStore.getState().openCodeDrawer({
        mode: 'file',
        filePath: 'frontend/src/Cart.tsx',
      });
    });
    await flushMicrotasks();
    expect(container?.textContent).toContain('frontend/src/Cart.tsx');

    const closeBtn = queryButton(container, '[data-code-drawer-close="true"]');
    await act(async () => {
      closeBtn?.click();
    });
    expect(container?.querySelector('[data-app-studio-code-drawer="true"]')).toBeNull();
  });

  test('LivePreviewPane verifies postMessage origin & source, attaches picked element chip, and syncs ?preview-path=', async () => {
    mount(<LivePreviewPane />);
    await flushMicrotasks();

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('src')).toBe(`/__app_preview/${cartPreviewKey()}/orders`);

    if (!iframe) return;
    const { frameWindow, posted } = attachIframeMockWindow(iframe);

    const pickToggle = queryButton(container, '[data-preview-pick-toggle="true"]');
    expect(pickToggle).not.toBeNull();
    await act(async () => {
      pickToggle?.click();
    });
    expect(
      posted.some(
        (m) =>
          m.source === 'oc-app-preview-host' &&
          m.type === 'set-pick-mode' &&
          m.payload?.enabled === true,
      ),
    ).toBe(true);

    await act(async () => {
      dispatchBridgeMessage('https://evil.example', frameWindow, {
        source: 'oc-app-preview',
        type: 'route-changed',
        payload: { path: '/hijacked' },
      });
    });
    expect(useAppStudioStore.getState().previewPath).toBe('/orders');

    await act(async () => {
      dispatchBridgeMessage(window.location.origin, dom.window, {
        source: 'oc-app-preview',
        type: 'route-changed',
        payload: { path: '/wrong-source' },
      });
    });
    expect(useAppStudioStore.getState().previewPath).toBe('/orders');

    await act(async () => {
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'element-picked',
        payload: {
          selector: 'button.apply-coupon',
          tag: 'button',
          classes: 'apply-coupon',
          text: '使用优惠券',
          outerHTML: '<button class="apply-coupon">使用优惠券</button>',
          styles: { color: '#ffffff' },
          rect: { x: 10, y: 20, width: 120, height: 36 },
          debugSource: {
            fileName: 'src/pages/Cart.tsx',
            lineNumber: 88,
            columnNumber: 4,
            componentName: 'CartPage',
          },
          fileLine: 'src/pages/Cart.tsx:88',
        },
      });
    });

    const pickedChips = useAppStudioStageStore.getState().previewPickedChips;
    expect(pickedChips.length).toBe(1);
    expect(pickedChips[0]).toMatchObject({
      selector: 'button.apply-coupon',
      fileLine: 'src/pages/Cart.tsx:88',
      snippet: '使用优惠券',
    });

    const drafts = useInlineCommentDraftStore.getState().getDrafts({
      directory: '/workspace/.worktrees/shop-app/cart-coupon',
      sessionKey: 'ses-cart-main',
    });
    expect(drafts.length).toBe(1);
    expect(drafts[0]?.source).toBe('preview-annotation');
    expect(drafts[0]?.fileLabel).toBe('src/pages/Cart.tsx:88');
    expect(drafts[0]?.code).toContain('button.apply-coupon');

    await act(async () => {
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'route-changed',
        payload: {
          path: '/checkout?step=2',
          pathname: '/checkout',
          search: '?step=2',
          hash: '',
          title: '结算',
        },
      });
    });
    expect(useAppStudioStore.getState().previewPath).toBe('/checkout?step=2');
    expect(new URLSearchParams(window.location.search).get('preview-path')).toBe('/checkout?step=2');

    const routeInput = queryInput(container, 'input[data-preview-route-input="true"]');
    expect(routeInput?.value).toBe('/checkout?step=2');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(routeInput, '/pricing');
      routeInput?.dispatchEvent(new Event('input', { bubbles: true }));
      routeInput?.dispatchEvent(new Event('change', { bubbles: true }));
      routeInput?.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(useAppStudioStore.getState().previewPath).toBe('/pricing');
    expect(new URLSearchParams(window.location.search).get('preview-path')).toBe('/pricing');
    expect(posted.some((m) => m.type === 'navigate' && m.payload?.path === '/pricing')).toBe(true);
  });

  test('applies the requested diagram role once and waits for the reloaded frame before switching', async () => {
    const workspace = cartPreviewKey();
    const stage = useAppStudioStageStore;
    stage.getState().setDiagramRole(workspace, { roleId: 'admin', pendingPreviewActorId: 'admin' });
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe]');
    if (!iframe) throw new Error('Missing live preview');
    const { frameWindow, posted } = attachIframeMockWindow(iframe);
    await act(async () => { iframe.dispatchEvent(new Event('load')); });
    await flushMicrotasks();
    expect(posted.filter((message) => message.type === 'apply-auth-token')).toHaveLength(1);
    expect(container?.querySelector('[data-preview-role-trigger]')?.textContent).toContain('普通会员');
    await act(async () => {
      frameWindow.localStorage.setItem('access_token', 'token-for-admin');
      iframe.dispatchEvent(new Event('load'));
    });
    expect(container?.querySelector('[data-preview-role-trigger]')?.textContent).toContain('管理员');
    expect(stateRecord.authRequests.filter((input) => input.actor_id)).toHaveLength(1);
    expect(stage.getState().diagramRoleByWorkspace[workspace]).toBeUndefined();
  });

  test('a manual preview choice before the first load replaces the earlier diagram request', async () => {
    useAppStudioStageStore.getState().setDiagramRole(cartPreviewKey(), { roleId: 'admin', pendingPreviewActorId: 'admin' });
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe]');
    if (!iframe) throw new Error('Missing live preview');
    attachIframeMockWindow(iframe);
    await openPreviewSetting('role');
    await act(async () => document.querySelector<HTMLElement>('[data-preview-role-option="guest"]')?.click());
    await flushMicrotasks();
    await act(async () => { iframe.dispatchEvent(new Event('load')); });
    await flushMicrotasks();
    expect(stateRecord.authRequests.map((input) => input.actor_id).filter(Boolean)).toEqual(['guest']);
    expect(container?.querySelector('[data-preview-role-trigger]')?.textContent).toContain('游客');
  });

  test('rejects a stale account mapping and keeps the previous preview identity', async () => {
    useAppStudioStageStore.getState().setDiagramRole(cartPreviewKey(), { roleId: 'seller', pendingPreviewActorId: 'admin' });
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe]');
    if (!iframe) throw new Error('Missing live preview');
    const { posted } = attachIframeMockWindow(iframe);
    await act(async () => { iframe.dispatchEvent(new Event('load')); });
    await flushMicrotasks();
    expect(posted.some((message) => message.type === 'apply-auth-token')).toBe(false);
    expect(container?.querySelector('[data-preview-role-error]')).not.toBeNull();
    expect(container?.querySelector('[data-preview-role-trigger]')?.textContent).toContain('普通会员');
    expect(useAppStudioStageStore.getState().diagramRoleByWorkspace[cartPreviewKey()]).toEqual({ roleId: 'seller' });
  });

  test('does not deliver a managed identity for a different preview port', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe]');
    if (!iframe) throw new Error('Missing live preview');
    await openPreviewSetting('role');
    const { posted } = attachIframeMockWindow(iframe);
    const mint = appStudioApi.mintPreviewAuth;
    const mock = spyOn(appStudioApi, 'mintPreviewAuth').mockImplementationOnce(async (input) => ({
      ...await mint(input), preview_port: 49123,
    }));
    try {
      await act(async () => document.querySelector<HTMLElement>('[data-preview-role-option="admin"]')?.click());
      await flushMicrotasks();
      expect(container?.querySelector('[data-preview-role-error]')).not.toBeNull();
      expect(posted.filter((m) => m.type === 'apply-auth-token')).toHaveLength(0);
    } finally {
      mock.mockRestore();
    }
  });

  test('LivePreviewPane switches preview roles, renders server-sourced theme presets, and shows runtime-error overlay with AI fix button', async () => {
    mount(<LivePreviewPane />);
    await flushMicrotasks();

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;
    const { frameWindow, posted } = attachIframeMockWindow(iframe);

    await openPreviewSetting('role');
    const adminOption = document.querySelector<HTMLElement>('[data-preview-role-option="admin"]');
    expect(adminOption).not.toBeNull();
    await act(async () => {
      adminOption?.click();
    });
    await flushMicrotasks();
    expect(stateRecord.authRequests.some((r) => r.actor_id === 'admin')).toBe(true);
    expect(
      posted.some(
        (m) =>
          m.type === 'apply-auth-token' &&
          m.payload?.token === 'token-for-admin' &&
          m.payload?.reload === true,
      ),
    ).toBe(true);

    // Posting to a loading frame does not mean the new actor was applied.
    expect(container?.querySelector('[data-preview-role-trigger]')?.textContent).toContain('普通会员');
    await act(async () => {
      frameWindow.localStorage.setItem('access_token', 'token-for-admin');
      iframe.dispatchEvent(new Event('load'));
    });
    expect(container?.querySelector('[data-preview-role-trigger]')?.textContent).toContain('管理员');
    await openPreviewSetting('theme');
    const themeOptions = document.querySelectorAll('[data-preview-theme-option]');
    expect(themeOptions?.length).toBe(2);

    const linearOption = queryButton(document, '[data-preview-theme-option="linear-app"]');
    await act(async () => {
      linearOption?.click();
    });
    await flushMicrotasks();
    expect(posted.some((m) => m.type === 'apply-theme-css')).toBe(true);
    expect(stateRecord.settingsUpdates.some((u) => u.theme_preset === 'linear-app')).toBe(true);

    await act(async () => {
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'runtime-error',
        payload: {
          kind: 'http-error',
          status: 500,
          url: '/api/coupons/apply',
          message: 'HTTP 500 from /api/coupons/apply',
        },
      });
    });

    const banner = container?.querySelector('[data-preview-error-banner="true"]');
    expect(banner?.textContent).toContain('HTTP 500 from /api/coupons/apply');
    const fixBtn = queryButton(banner, '[data-preview-ai-fix-btn="true"]');
    expect(fixBtn?.textContent).toContain('一键让 AI 修复');

    await act(async () => {
      fixBtn?.click();
    });
    expect(useInputStore.getState().pendingInputText).toContain('HTTP 500 from /api/coupons/apply');
  });

  test('treats environment variable names as data even when they match object properties', async () => {
    stateRecord.missingEnvKeys = ['constructor', 'toString', '__proto__'];
    mount(<AppStudioMainSplit><AppStudioChatCards /></AppStudioMainSplit>);
    await flushMicrotasks();
    expect(container?.querySelectorAll('[data-missing-env-input]')).toHaveLength(3);
    expect(queryInput(container, '[data-missing-env-input="constructor"]')?.value).toBe('');
    expect(queryButton(container, '[data-missing-env-save]')?.disabled).toBe(true);
  });

  test('AppStudioChatCards handles Plan Confirmation SSE stream, Missing Env card, Global Guard pre-send + upgrade card, and Turn revert/diff actions', async () => {
    stateRecord.sliceStatus = 'clarifying';
    stateRecord.previewReady = false;
    useAppStudioStore.setState({
      activeRequirementStatus: 'clarifying',
      activeChatScopeKind: 'global-chat',
      activeSliceId: null,
    });

    const allowed = await checkGlobalChatEditBeforeSend({
      primaryText: '修改 backend/app/models.py 增加字段',
      attachments: [],
    });
    expect(allowed).toBe(false);
    expect(stateRecord.guardRequests.length).toBe(1);
    const stage = useAppStudioStageStore.getState();
    expect(stage.blockedGlobalEdit?.projectId).toBe(testProjectId);
    expect(await stage.promoteBlockedEditToRequirement('other', '/workspace/other')).toBe(false);
    expect(stateRecord.intakeRequests).toBe(0);
    expect(useAppStudioStageStore.getState().blockedGlobalEdit?.blockedPaths).toEqual([
      'backend/app/models.py',
    ]);

    useAppStudioStore.setState({
      activeChatScopeKind: 'requirement',
      activeSliceId: 'cart-coupon',
      activeRequirementStatus: 'clarifying',
    });

    mount(
      <>
        <AppStudioChatCards />
        <AppStudioTurnActionBar
          directory="/workspace/.worktrees/shop-app/cart-coupon"
          sessionId="ses-cart-main"
          messageId="msg-assistant-1"
          turnId="turn-1"
          changedFilesCount={2}
          changedPaths={['frontend/src/Cart.tsx', 'backend/app/routes.py']}
        />
        <CodeWalkthroughDrawer />
      </>,
    );
    await flushMicrotasks();

    await waitForCondition(
      () => queryButton(container, '[data-app-studio-confirm-build="true"]') !== null,
    );
    const confirmBtn = queryButton(container, '[data-app-studio-confirm-build="true"]');
    expect(confirmBtn?.textContent).toBeTruthy();
    await act(async () => {
      confirmBtn?.click();
    });
    await waitForCondition(
      () =>
        useAppStudioStageStore.getState().buildStreamByWorkspace[cartPreviewKey()]?.status === 'preview_ready' &&
        container?.querySelector('[data-app-studio-build-progress="true"]') !== null,
    );
    expect(stateRecord.buildRequests).toBe(1);
    expect(container?.querySelector('[data-app-studio-build-progress="true"]')).not.toBeNull();

    await waitForCondition(() => Boolean(container?.querySelector('[data-missing-env-card]')));
    const summary = container?.querySelector<HTMLElement>('[data-missing-env-card] summary');
    expect(summary).not.toBeNull();
    expect(summary?.closest('details')?.open).toBe(false);
    await act(async () => summary?.click());
    expect(queryButton(container, '[data-missing-env-save]')?.disabled).toBe(true);
    const envInput = queryInput(container, 'input[data-missing-env-input="STRIPE_SECRET_KEY"]');
    expect(envInput?.type).toBe('password');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(envInput, 'sk_test_123');
      envInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(envInput?.value).toBe('sk_test_123');
    const saveEnvBtn = queryButton(container, '[data-missing-env-save="true"]');
    expect(saveEnvBtn).not.toBeNull();
    expect(saveEnvBtn?.disabled).toBe(false);
    await act(async () => {
      saveEnvBtn?.click();
    });
    await waitForCondition(
      () => stateRecord.settingsUpdates.some((u) => u.env_updates?.STRIPE_SECRET_KEY === 'sk_test_123'),
    );
    expect(stateRecord.settingsUpdates.some((u) => u.env_updates?.STRIPE_SECRET_KEY === 'sk_test_123')).toBe(true);

    const viewDiffBtn = queryButton(container, '[data-app-studio-turn-diff="true"]');
    expect(viewDiffBtn?.textContent).toBe('View changes (2 files)');
    await act(async () => {
      viewDiffBtn?.click();
    });
    expect(container?.querySelector('[data-app-studio-code-drawer="true"]')).not.toBeNull();

    const revertBtn = queryButton(container, '[data-app-studio-turn-revert="true"]');
    expect(revertBtn?.textContent).toBe('Revert to this version');
    await act(async () => {
      revertBtn?.click();
    });
    await waitForCondition(() => stateRecord.revertRequests.length === 1);
    expect(stateRecord.revertRequests.length).toBe(1);

    const upgradeBtn = queryButton(container, '[data-global-guard-upgrade="true"]');
    expect(upgradeBtn).not.toBeNull();
    await act(async () => {
      upgradeBtn?.click();
    });
    await waitForCondition(() => stateRecord.intakeRequests === 1);
    expect(stateRecord.intakeRequests).toBe(1);
    expect(useAppStudioStore.getState().activeSliceId).toBe('coupon-schema');
  });

  test('mobile preview starts a fresh frame after a ticket recheck without replacing it on a normal render', async () => {
    const { PreviewFrame } = await import('./PreviewFrame');
    const iframeRef = React.createRef<HTMLIFrameElement>();
    const render = (src: string) => mount(
      <MobileStudioChatContext.Provider value={() => {}}>
        <PreviewFrame iframeRef={iframeRef} src={src} mode="live" resizing={false} onLoad={() => {}} onRetry={() => {}} />
      </MobileStudioChatContext.Provider>,
    );
    render('/first');
    const initial = iframeRef.current;
    render('about:blank');
    const waiting = iframeRef.current;
    render('/second');
    const ready = iframeRef.current;
    expect(ready?.getAttribute('src')).toBe('/second');
    expect(initial?.isConnected).toBe(false);
    expect(waiting?.isConnected).toBe(false);
    render('/second');
    expect(iframeRef.current === ready).toBe(true);
  });

  test('syncing the preview path leaves the mobile drawer on its Back guard', async () => {
    const { isBackGuardEntry, pushBackGuard } = await import('@/lib/router/backGuard');
    dom.history.replaceState(null, '', 'https://local.test/');
    pushBackGuard();
    const count = dom.history.length;
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    expect(new URLSearchParams(window.location.search).get('preview-path')).toBe('/orders');
    expect(isBackGuardEntry()).toBe(true);
    expect(dom.history.length).toBe(count);
  });

  test('preserves initial ?preview-path=%2Forders when store starts at /, and popstate navigates already-loaded iframe', async () => {
    useAppStudioStore.setState({ previewPath: '/' });
    dom.history.replaceState(null, '', 'https://local.test/?preview-path=%2Forders');

    mount(<LivePreviewPane />);
    await waitForCondition(() => useAppStudioStore.getState().previewPath === '/orders');
    expect(new URLSearchParams(window.location.search).get('preview-path')).toBe('/orders');

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;
    await waitForCondition(
      () => iframe.getAttribute('src') === `/__app_preview/${cartPreviewKey()}/orders`,
    );
    expect(iframe.getAttribute('src')).toBe(`/__app_preview/${cartPreviewKey()}/orders`);

    const { frameWindow, posted } = attachIframeMockWindow(iframe);
    await act(async () => {
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'route-changed',
        payload: { path: '/checkout' },
      });
    });
    expect(useAppStudioStore.getState().previewPath).toBe('/checkout');
    expect(posted.some((m) => m.type === 'navigate')).toBe(false);

    dom.history.replaceState(null, '', 'https://local.test/?preview-path=%2Forders');
    await act(async () => {
      dom.window.dispatchEvent(new dom.Event('popstate'));
    });
    await waitForCondition(
      () => posted.some((m) => m.type === 'navigate' && m.payload?.path === '/orders'),
    );
    expect(useAppStudioStore.getState().previewPath).toBe('/orders');
    expect(posted.some((m) => m.type === 'navigate' && m.payload?.path === '/orders')).toBe(true);
  });

  test('clears previewPickedChips on draft removal and message send, and restores on draft recovery', async () => {
    mount(<LivePreviewPane />);
    await flushMicrotasks();

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;
    const { frameWindow } = attachIframeMockWindow(iframe);

    await act(async () => {
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'element-picked',
        payload: {
          selector: 'button.pay',
          tag: 'button',
          classes: 'pay',
          text: 'Pay Now',
          outerHTML: '<button class="pay">Pay Now</button>',
          fileLine: 'src/Pay.tsx:12',
        },
      });
    });
    const inlineTarget = { directory: '/workspace/.worktrees/shop-app/cart-coupon', sessionKey: 'ses-cart-main' };
    const firstChip = useAppStudioStageStore.getState().previewPickedChips[0];
    expect(firstChip?.inlineDraftId).toBeTruthy();
    expect(container?.querySelector('[data-preview-picked-strip="true"]')).not.toBeNull();

    await act(async () => {
      if (firstChip?.inlineDraftId) {
        useInlineCommentDraftStore.getState().removeDraft(inlineTarget, firstChip.inlineDraftId);
      }
    });
    expect(useAppStudioStageStore.getState().previewPickedChips).toEqual([]);
    expect(container?.querySelector('[data-preview-picked-strip="true"]')).toBeNull();

    await act(async () => {
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'element-picked',
        payload: {
          selector: 'div.summary',
          tag: 'div',
          classes: 'summary',
          text: 'Total Summary',
          outerHTML: '<div class="summary">Total Summary</div>',
          fileLine: 'src/Summary.tsx:5',
        },
      });
    });
    expect(useAppStudioStageStore.getState().previewPickedChips.length).toBe(1);

    let consumedDrafts: ReturnType<ReturnType<typeof useInlineCommentDraftStore.getState>['consumeDrafts']> = [];
    await act(async () => {
      consumedDrafts = useInlineCommentDraftStore.getState().consumeDrafts(inlineTarget);
    });
    expect(useAppStudioStageStore.getState().previewPickedChips).toEqual([]);

    await act(async () => {
      useInlineCommentDraftStore.getState().restoreDrafts(inlineTarget, consumedDrafts);
    });
    expect(useAppStudioStageStore.getState().previewPickedChips.length).toBe(1);

    await act(async () => {
      useAppStudioStageStore.getState().clearPickedElementsForDirectory('/workspace/.worktrees/shop-app/cart-coupon');
    });
    expect(useAppStudioStageStore.getState().previewPickedChips).toEqual([]);
  });

  test('CodeWalkthroughDrawer views files read-only scoped to targetDirectory and rejects path traversal', async () => {
    const readCalls: Array<{ path: string; directory?: string }> = [];
    const unavailable = (): never => {
      throw new Error('Unexpected runtime call');
    };
    const mockRuntime: RuntimeAPIs = {
      runtime: { platform: 'web', isDesktop: false, isVSCode: false },
      get terminal() {
        return unavailable();
      },
      get git() {
        return unavailable();
      },
      files: {
        listDirectory: unavailable,
        search: unavailable,
        createDirectory: unavailable,
        readFile: async (path, options) => {
          readCalls.push({ path, directory: options?.directory });
          return { path, content: 'export const couponRate = 0.2;\nreturn couponRate;' };
        },
      },
      get settings() {
        return unavailable();
      },
      get notifications() {
        return unavailable();
      },
      get sourceControl() {
        return unavailable();
      },
    };

    mount(
      <RuntimeAPIContext.Provider value={mockRuntime}>
        <CodeWalkthroughDrawer />
      </RuntimeAPIContext.Provider>,
    );

    await act(async () => {
      useAppStudioStageStore.getState().openCodeDrawer({
        mode: 'file',
        filePath: 'frontend/src/Cart.tsx',
        targetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
      });
    });

    await waitForCondition(
      () => container?.querySelector('[data-code-drawer-file-viewer="true"]') !== null,
    );
    expect(readCalls).toEqual([
      {
        path: '/workspace/.worktrees/shop-app/cart-coupon/frontend/src/Cart.tsx',
        directory: '/workspace/.worktrees/shop-app/cart-coupon',
      },
    ]);
    const viewer = container?.querySelector('[data-code-drawer-file-viewer="true"]');
    expect(viewer?.getAttribute('data-code-drawer-readonly')).toBe('true');
    expect(viewer?.getAttribute('data-code-drawer-resolved-path')).toBe(
      '/workspace/.worktrees/shop-app/cart-coupon/frontend/src/Cart.tsx',
    );
    expect(viewer?.textContent).toContain('只读预览');
    expect(viewer?.textContent).toContain('export const couponRate = 0.2;');
    expect(viewer?.querySelector('textarea')).toBeNull();

    await act(async () => {
      useAppStudioStageStore.getState().openCodeDrawer({
        mode: 'file',
        filePath: null,
        targetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
      });
    });
    await waitForCondition(
      () => container?.querySelector('[data-code-drawer-empty="true"]') !== null,
    );
    expect(container?.querySelector('[role="alert"]')).toBeNull();
    expect(container?.querySelector('[data-code-drawer-empty="true"]')?.textContent).toContain('Git Diff');

    await act(async () => {
      useAppStudioStageStore.getState().openCodeDrawer({
        mode: 'file',
        filePath: '/workspace/.worktrees/shop-app/cart-coupon/../../etc/passwd',
        targetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
      });
    });
    await waitForCondition(
      () => container?.querySelector('[data-code-drawer-file-error="true"]') !== null,
    );
    expect(readCalls.length).toBe(1);

    await act(async () => {
      useAppStudioStageStore.getState().openCodeDrawer({
        mode: 'file',
        filePath: '../../etc/passwd',
        targetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
      });
    });
    await waitForCondition(
      () => container?.querySelector('[data-code-drawer-file-error="true"]') !== null,
    );
    expect(readCalls.length).toBe(1);
    expect(container?.querySelector('[data-code-drawer-file-error="true"]')?.textContent).toContain('非法');
  });

  test('revertTurn normalizes paths, gates revertCheckpoint on commitSha for active sessions, and surfaces errors', async () => {
    expect(
      normalizeRevertPaths(
        [
          '/workspace/.worktrees/shop-app/cart-coupon/frontend/src/Cart.tsx',
          './backend/app/routes.py',
          '.fda/drafts/cart-coupon/intent.json',
          'qa/.fda-run/state.json',
          '/outside/repo/secret.ts',
        ],
        '/workspace/.worktrees/shop-app/cart-coupon',
      ),
    ).toEqual(['frontend/src/Cart.tsx', 'backend/app/routes.py']);

    const previousSessions = useGlobalSessionsStore.getState().entityById;
    const revertCalls: Array<{ sessionId: string; messageId: string }> = [];
    const revertSpy = spyOn(useSessionUIStore.getState(), 'revertToMessage').mockImplementation(
      async (sessionId, messageId) => {
        revertCalls.push({ sessionId, messageId });
        return { filesUnchanged: false };
      },
    );

    try {
      useGlobalSessionsStore.setState({
        entityById: new Map(previousSessions).set('ses-cart-main', {
          id: 'ses-cart-main',
          projectID: testProjectId,
          directory: '/workspace/.worktrees/shop-app/cart-coupon',
          title: 'Cart Session',
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: 1, updated: 2 },
          metadata: {},
        }),
      });

      const sessionOnlyOk = await useAppStudioStageStore.getState().revertTurn({
        sliceId: 'cart-coupon',
        targetDir: '/workspace/.worktrees/shop-app/cart-coupon',
        projectDir: '/workspace/shop-app',
        sessionId: 'ses-cart-main',
        messageId: 'msg-2',
        turnId: 'turn-2',
        paths: ['/workspace/.worktrees/shop-app/cart-coupon/frontend/src/Cart.tsx'],
      });
      expect(sessionOnlyOk).toBe(true);
      expect(revertCalls).toEqual([{ sessionId: 'ses-cart-main', messageId: 'turn-2' }]);
      expect(stateRecord.revertRequests.length).toBe(0);

      const commitOk = await useAppStudioStageStore.getState().revertTurn({
        sliceId: 'cart-coupon',
        targetDir: '/workspace/.worktrees/shop-app/cart-coupon',
        projectDir: '/workspace/shop-app',
        sessionId: 'ses-cart-main',
        messageId: 'msg-3',
        turnId: 'turn-3',
        commitSha: 'deadbeef1234',
        paths: [
          '/workspace/.worktrees/shop-app/cart-coupon/frontend/src/Cart.tsx',
          '.fda/drafts/cart-coupon/intent.json',
          'qa/.fda-run/state.json',
        ],
      });
      expect(commitOk).toBe(true);
      expect(stateRecord.revertRequests).toEqual([
        {
          target_dir: '/workspace/.worktrees/shop-app/cart-coupon',
          commit_sha: 'deadbeef1234',
          paths: ['frontend/src/Cart.tsx'],
        },
      ]);

      useGlobalSessionsStore.setState({ entityById: previousSessions });
      stateRecord.revertErrorMessage = 'Checkpoint commit deadbeef not found';
      mount(
        <AppStudioTurnActionBar
          directory="/workspace/.worktrees/shop-app/cart-coupon"
          sessionId="ses-cart-main"
          messageId="msg-err"
          turnId="turn-err"
          commitSha="deadbeef"
          changedFilesCount={1}
          changedPaths={['/workspace/.worktrees/shop-app/cart-coupon/frontend/src/Cart.tsx']}
        />,
      );
      const revertBtn = queryButton(container, '[data-app-studio-turn-revert="true"]');
      await act(async () => {
        revertBtn?.click();
      });
      await waitForCondition(
        () => container?.querySelector('[data-app-studio-turn-revert-error="true"]') !== null,
      );
      expect(
        container?.querySelector('[data-app-studio-turn-revert-error="true"]')?.textContent,
      ).toContain('Checkpoint commit deadbeef not found');
    } finally {
      revertSpy.mockRestore();
      useGlobalSessionsStore.setState({ entityById: previousSessions });
    }
  });

  test('delivers the existing exploration attempt once and opens its report after a long run', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    const worktree_path = '/workspace/.worktrees/shop-app/cart-coupon';
    const slice_id = 'cart-coupon';
    const brief = {
      slice_id,
      worktree_path,
      role: 'explore',
      stage: 'exploratory',
      attempt_id: 'att-1234567890abcdef',
      attempt_order: 4,
      prompt: 'Return a JSON array of task indices',
      allowed_fda_tools: ['fda_check'],
      allowed_write_prefixes: [],
      excluded_write_prefixes: ['qa/.fda-run/'],
    };
    useSelectionStore.getState().saveSessionModelSelection('ses-cart-main', 'openai', 'model-a');
    const send = spyOn(opencodeClient, 'sendMessage').mockResolvedValue('ok');
    const stream = spyOn(appStudioApi, 'deepAcceptanceStream').mockImplementation(
      async (_id, _input, emit) => {
        for (let i = 0; i < 2; i++)
          emit({
            event: 'deep_acceptance_finished',
            data: { slice_id, awaiting_exploration: true, next_role_brief: brief, passed: false },
          });
      },
    );
    const timing = await import('@/lib/timing/delay');
    let polls = 0;
    let now = Date.now();
    const clock = spyOn(Date, 'now').mockImplementation(() => now);
    const observed: string[] = [];
    const delay = spyOn(timing, 'delay').mockImplementation(async () => {
      now += 180_000;
      polls += 1;
      if (polls > 3) throw new Error('Unexpected poll after completed report');
      observed.push(useAppStudioStageStore.getState().deepAcceptanceBySlice[cartPreviewKey()].status);
    });
    const insights = spyOn(appStudioApi, 'getInsights').mockImplementation(async () => {
      if (polls === 2) throw new Error('Temporary insights failure');
      const done = send.mock.calls.length > 0 && polls > 2;
      return runInsightsSchema.parse({
        slice_id,
        lifecycle: done ? 'verified' : 'implemented',
        workflow_steps: [],
        attempts: [
          {
            order: 4,
            role: brief.role,
            stage: brief.stage,
            session_id: brief.attempt_id,
            state: done ? 'completed' : 'running',
            started_at: '2026-12-16T00:00:00Z',
          },
        ],
        eval_summary: null,
        retro_ledger: {},
        retro_items: [],
        retro_counts_by_layer: {},
        quality_report: done
          ? {
              slice_id,
              round_number: 1,
              verdict_summary: 'Completed',
              release_recommendation: 'ready',
              issues: [],
            }
          : null,
        quality_report_summary: done
          ? {
              report_sha256: 'e'.repeat(64),
              closure_state: 'sealed',
              sealed: true,
              mandatory_passed: true,
              round_number: 1,
              families: [],
            }
          : null,
      });
    });
    try {
      const tree = await appStudioApi.getProjectRequirements('/workspace/shop-app');
      const unbound = spyOn(appStudioApi, 'getProjectRequirements').mockResolvedValueOnce({
        ...tree,
        active: tree.active.map((item) => ({ ...item, main_session_id: null })),
      });
      try {
        await useAppStudioStageStore
          .getState()
          .runDeepAcceptance(slice_id, worktree_path, '/workspace/shop-app');
        expect(useAppStudioStageStore.getState().deepAcceptanceBySlice[cartPreviewKey()]).toMatchObject({
          status: 'failed',
          summary: '无法定位需求绑定的主会话',
        });
        expect(send).not.toHaveBeenCalled();
      } finally {
        unbound.mockRestore();
      }
      await useAppStudioStageStore
        .getState()
        .runDeepAcceptance(slice_id, worktree_path, '/workspace/shop-app');
      expect(observed).toEqual(['running', 'running', 'running']);
      expect(useAppStudioStageStore.getState().deepAcceptanceBySlice[cartPreviewKey()].status).toBe('passed');
      expect(send).toHaveBeenCalledTimes(1);
      const request = send.mock.calls[0][0];
      expect(request).toMatchObject({ id: 'ses-cart-main', directory: worktree_path });
      expect(request.text).toContain(brief.prompt);
      expect(request.text).toContain(brief.attempt_id);
      expect(request.text).toContain('fda_role_complete(slice_id, attempt_id, actual_model=actual_model, seal=False)');
      expect(request.text).toContain('fda_verify(slice_id, tier="deep_acceptance")');
      expect(request.text).not.toContain('exploration_response');
      expect(useAppStudioStageStore.getState().qualityOpen?.workspace).toBe(cartPreviewKey());
      expect(useAppStudioStore.getState().activeStageTab).toBe('insights');
    } finally {
      delay.mockRestore();
      clock.mockRestore();
      send.mockRestore();
      stream.mockRestore();
      insights.mockRestore();
    }
  });

  test('records skipped checks and keeps an outstanding exploratory role in progress', async () => {
    const { reduceDeepAcceptanceEvent } = await import('@/stores/appStudioStageHelpers');
    const skipped = reduceDeepAcceptanceEvent(undefined, {
      event: 'stage_finished',
      data: { stage: 'e2e', status: 'skipped', passed: false },
    });
    const running = reduceDeepAcceptanceEvent(skipped, {
      event: 'stage_started',
      data: { stage: 'exploratory' },
    });
    const waiting = reduceDeepAcceptanceEvent(running, {
      event: 'deep_acceptance_finished',
      data: { awaiting_exploration: true, passed: false },
    });
    expect(waiting.status).toBe('running');
    expect(waiting.stages.map((s) => s.status)).toEqual(['skipped', 'running']);
    stateRecord.deepAcceptanceStreamEvents = [
      { event: 'stage_started', data: { stage: 'static' } },
      { event: 'deep_acceptance_finished', data: { passed: false, summary: 'Early block' } },
    ];
    await useAppStudioStageStore
      .getState()
      .runDeepAcceptance('cart-coupon', '/workspace/.worktrees/shop-app/cart-coupon', '/workspace/shop-app');
    expect(useAppStudioStore.getState().activeStageTab).toBe('insights');
    expect(useAppStudioStageStore.getState().qualityOpen?.workspace).toBe(cartPreviewKey());
  });

  test('SSE reducers handle real fda boolean stage_finished, singular error, deep_acceptance stage, and AppStudioMainSplit preserves mounted preview on hideStage', async () => {
    let buildState = reduceBuildStreamEvent(undefined, {
      event: 'stage_started',
      data: { stage: 'ignite' },
    });
    buildState = reduceBuildStreamEvent(buildState, {
      event: 'stage_finished',
      data: { stage: 'ignite', ready: true, errors: [] },
    });
    buildState = reduceBuildStreamEvent(buildState, {
      event: 'stage_started',
      data: { stage: 'clarify' },
    });
    buildState = reduceBuildStreamEvent(buildState, {
      event: 'stage_finished',
      data: { stage: 'clarify', valid: true, sealed: false, errors: ['Missing contract route'] },
    });
    expect(buildState.stages).toEqual([
      { stage: 'ignite', status: 'passed', detail: undefined },
      { stage: 'clarify', status: 'failed', detail: 'Missing contract route' },
    ]);

    const erroredBuild = reduceBuildStreamEvent(buildState, {
      event: 'build_finished',
      data: { status: 'error', passed: false, error: 'No active state ledger for slice' },
    });
    expect(erroredBuild.status).toBe('failed');
    expect(erroredBuild.errors).toEqual(['No active state ledger for slice']);
    expect(erroredBuild.summary).toBe('No active state ledger for slice');

    const healthFailure = reduceBuildStreamEvent(buildState, {
      event: 'build_finished',
      data: { status: 'failed', passed: false, preview_ready: false,
        preview_checks: { implementation_check: 'passed', service_health: 'failed', smoke: 'skipped' } },
    });
    expect(healthFailure.status).toBe('failed');
    expect(healthFailure.stages.find((entry) => entry.stage === 'smoke')?.detail).toBe('skipped');

    const mixed = reduceBuildStreamEvent(undefined, {
      event: 'build_started',
      data: { quality_baseline_progress: { api: 'failed' }, preview_checks: { api: 'passed', smoke: 'skipped' } },
    });
    const skipped = reduceBuildStreamEvent(mixed, { event: 'stage_finished', data: { stage: 'smoke', status: 'skipped' } });
    expect(skipped.stages.find((item) => item.stage === 'api')?.status).toBe('passed');
    expect(skipped.stages.find((item) => item.stage === 'smoke')?.status).toBe('skipped');
    expect(skipped.baselineChecks).toEqual({ api: 'failed' });

    const fastApiFailed = reduceBuildStreamEvent(buildState, {
      event: 'stage_finished',
      data: { stage: 'fast_api', passed: false, errors: ['Healthcheck 500'] },
    });
    expect(fastApiFailed.stages.find((item) => item.stage === 'fast_api')?.status).toBe('failed');

    await act(async () => {
      await useAppStudioStageStore
        .getState()
        .runDeepAcceptance('cart-coupon', '/workspace/.worktrees/shop-app/cart-coupon', '/workspace/shop-app');
    });
    const deepState = useAppStudioStageStore.getState().deepAcceptanceBySlice[cartPreviewKey()];
    expect(useAppStudioStore.getState().activeStageTab).toBe('insights');
    expect(deepState?.status).toBe('passed');
    useAppStudioStore.getState().setActiveStageTab('preview');
    expect(deepState?.stages).toEqual([{ stage: 'deep_acceptance', status: 'passed', detail: undefined }]);

    mount(
      <AppStudioMainSplit hideStage={false}>
        <div data-test-chat-child="true">Chat</div>
      </AppStudioMainSplit>,
    );
    await flushMicrotasks();
    const initialIframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(initialIframe).not.toBeNull();

    mount(
      <AppStudioMainSplit hideStage>
        <div data-test-chat-child="true">Chat</div>
      </AppStudioMainSplit>,
    );
    expect(container?.querySelector('[data-app-studio-stage-hidden="true"]')).not.toBeNull();
    expect(queryIframe(container, 'iframe[data-app-preview-iframe="true"]')).toBe(initialIframe);

    mount(
      <AppStudioMainSplit hideStage={false}>
        <div data-test-chat-child="true">Chat</div>
      </AppStudioMainSplit>,
    );
    expect(container?.querySelector('[data-app-studio-stage-hidden="true"]')).toBeNull();
    expect(queryIframe(container, 'iframe[data-app-preview-iframe="true"]')).toBe(initialIframe);
  });

  test('permanent Code tab browses directory tree, opens files, and Preview route dropdown enumerates project + live routes', async () => {
    const worktreeRoot = '/workspace/.worktrees/shop-app/cart-coupon';
    const mockFiles: RuntimeAPIs['files'] = {
      listDirectory: async (dirPath) => {
        if (dirPath === worktreeRoot) {
          return {
            directory: worktreeRoot,
            entries: [
              { name: 'src', path: `${worktreeRoot}/src`, isDirectory: true },
              { name: 'package.json', path: `${worktreeRoot}/package.json`, isDirectory: false },
            ],
          };
        }
        return {
          directory: `${worktreeRoot}/src`,
          entries: [
            { name: 'App.tsx', path: `${worktreeRoot}/src/App.tsx`, isDirectory: false },
          ],
        };
      },
      search: async () => [
        { path: `${worktreeRoot}/src/pages/Products.tsx` },
        { path: `${worktreeRoot}/src/pages/Cart.tsx` },
        { path: `${worktreeRoot}/src/App.tsx` },
        { path: `${worktreeRoot}/src/components/Button.tsx` },
      ],
      createDirectory: async (path) => ({ success: true, path }),
      readFile: async (path) => ({
        path,
        content: path.endsWith('App.tsx')
          ? `<Route path="/checkout" element={<Checkout />} />`
          : `{"name":"shop-app"}`,
      }),
    };
    const unavailable = (): never => {
      throw new Error('Unexpected runtime call');
    };
    const mockRuntime: RuntimeAPIs = {
      runtime: { platform: 'web', isDesktop: false, isVSCode: false },
      get terminal() {
        return unavailable();
      },
      get git() {
        return unavailable();
      },
      files: mockFiles,
      get settings() {
        return unavailable();
      },
      get notifications() {
        return unavailable();
      },
      get sourceControl() {
        return unavailable();
      },
    };

    expect(
      extractRoutesFromFilePaths([
        'src/pages/Products.tsx',
        'src/pages/Cart.tsx',
        'src/routes/_layout/items.tsx',
      ]).map((r) => r.path),
    ).toEqual(['/products', '/cart', '/items']);
    expect(extractRoutesFromRouterSource(`createFileRoute('/checkout')`).map((r) => r.path)).toEqual([
      '/checkout',
    ]);

    mount(
      <RuntimeAPIContext.Provider value={mockRuntime}>
        <AppStudioMainSplit>
          <div data-mock-chat="true">Chat</div>
        </AppStudioMainSplit>
      </RuntimeAPIContext.Provider>,
    );
    await flushMicrotasks();

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;
    const { frameWindow, posted } = attachIframeMockWindow(iframe);

    await act(async () => {
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'routes-discovered',
        payload: {
          routes: [{ path: '/admin', label: '管理后台' }],
        },
      });
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'route-changed',
        payload: { path: '/products/' },
      });
    });

    const routeTrigger = queryButton(container, '[data-preview-route-dropdown-trigger="true"]');
    expect(routeTrigger).not.toBeNull();
    await act(async () => {
      routeTrigger?.click();
    });
    const routeMenu = container?.querySelector('[data-preview-route-menu="true"]');
    expect(routeMenu).not.toBeNull();
    expect(routeMenu?.querySelector('[data-preview-route-option="/products"]')?.getAttribute('aria-selected')).toBe('true');
    expect(routeMenu?.querySelector('[data-preview-route-option="/checkout"]')).not.toBeNull();
    expect(routeMenu?.querySelector('[data-preview-route-option="/admin"]')).not.toBeNull();

    const cartOption = queryButton(routeMenu, '[data-preview-route-option="/cart"]');
    await act(async () => {
      cartOption?.click();
    });
    expect(useAppStudioStore.getState().previewPath).toBe('/cart');
    expect(posted.some((m) => m.type === 'navigate' && m.payload?.path === '/cart')).toBe(true);

    const moreMenu = await openMoreMenu();
    const viewCodeItem = moreMenu.querySelector<HTMLElement>('[data-stage-view-code]');
    expect(viewCodeItem).not.toBeNull();
    await act(async () => {
      viewCodeItem?.click();
    });
    await flushMicrotasks();

    const treeAside = container?.querySelector('[data-code-file-tree="true"]');
    expect(treeAside).not.toBeNull();
    expect(treeAside?.textContent).toContain('package.json');

    const { useFilesViewTabsStore } = await import('@/stores/useFilesViewTabsStore');
    await act(async () => {
      useFilesViewTabsStore.getState().addOpenPath(worktreeRoot, `${worktreeRoot}/package.json`);
      useFilesViewTabsStore.getState().setSelectedPath(worktreeRoot, `${worktreeRoot}/package.json`);
    });
    await flushMicrotasks();

    const openTabsStrip = container?.querySelector('[data-code-open-tabs="true"]');
    expect(openTabsStrip?.textContent).toContain('package.json');

    const closeTabBtn = queryButton(openTabsStrip, 'button[aria-label="关闭 package.json"]');
    expect(closeTabBtn).not.toBeNull();
    await act(async () => {
      closeTabBtn?.click();
    });
    await flushMicrotasks();
    expect(useFilesViewTabsStore.getState().byRoot[worktreeRoot]?.openPaths ?? []).toEqual([]);
  });

  test('AppStudioNextStepSuggestions builds project-aware chips and fills composer input on click', async () => {
    const ecommerceSuggestions = buildProjectNextStepSuggestions({
      projectName: 'volt-shop',
      sessionTitle: '电商网站建设',
      latestAssistantText: '未接入支付，可以先浏览商品并加入购物车。',
    });
    expect(ecommerceSuggestions.length).toBe(3);
    expect(ecommerceSuggestions[0]?.id).toBe('add-checkout-flow');

    const errorSuggestions = buildProjectNextStepSuggestions({
      projectName: 'shop-app',
      hasRuntimeError: true,
      runtimeError: {
        kind: 'error',
        message: 'TypeError: cannot read cart',
        previewPath: '/cart',
        occurredAt: 1,
      },
    });
    expect(errorSuggestions[0]?.id).toBe('fix-runtime-error');

    const runningSuggestions = buildProjectNextStepSuggestions({
      projectName: 'calendar',
      activeStageTab: 'spec',
      primaryCta: 'running',
    });
    expect(runningSuggestions.map((s) => s.id)).not.toContain('spec-generate-code');
    expect(runningSuggestions.map((s) => s.id)).not.toContain('preview-generate-architecture');

    const gate2Suggestions = buildProjectNextStepSuggestions({
      projectName: 'calendar',
      activeStageTab: 'spec',
      primaryCta: 'generate-code',
      lifecycle: 'clarifying',
    });
    expect(gate2Suggestions.map((s) => s.id)).toContain('spec-generate-code');
    expect(gate2Suggestions.map((s) => s.id)).not.toContain('preview-generate-architecture');

    mount(<AppStudioNextStepSuggestions sessionId={null} />);
    await flushMicrotasks();

    const strip = container?.querySelector('[data-app-studio-next-steps="true"]');
    expect(strip).not.toBeNull();
    const firstChip = queryButton(strip, '[data-next-step-chip]');
    expect(firstChip).not.toBeNull();
    await act(async () => {
      firstChip?.click();
    });
    expect(useInputStore.getState().pendingInputText).toBeTruthy();
    expect(useInputStore.getState().pendingInputMode).toBe('replace');
  });

  test('phone actions append instructions to the draft and return to chat for review', async () => {
    const { AppStudioStage } = await import('../AppStudioStage');
    stateRecord.previewReady = false;
    setupStudioContext();
    let returns = 0;
    mount(
      <MobileStudioChatContext.Provider value={() => { returns += 1; }}>
        <AppStudioNextStepSuggestions sessionId={null} />
        <AppStudioStage />
      </MobileStudioChatContext.Provider>,
    );
    await flushMicrotasks();
    await act(async () => queryButton(container, '[data-next-step-chip]')!.click());
    expect(useInputStore.getState().pendingInputMode).toBe('append');
    for (const tab of ['preview', 'spec'] as const) {
      act(() => useAppStudioStore.getState().setActiveStageTab(tab));
      useInputStore.getState().setPendingInputText(null);
      await act(async () => queryButton(container, '[data-stage-primary-cta]')!.click());
      expect(useInputStore.getState().pendingInputMode).toBe('append');
      expect(useInputStore.getState().pendingInputText).toBeTruthy();
    }
    expect(returns).toBe(2);
  });

  test('hosted Studio suggestions append to a draft instead of discarding its text', async () => {
    const originalUrl = dom.location.href;
    try {
      dom.happyDOM.setURL('https://aba1-studio.localhost/');
      mount(<AppStudioNextStepSuggestions sessionId={null} />);
      await flushMicrotasks();
      const chip = queryButton(container, '[data-next-step-chip]');
      await act(async () => { chip?.click(); });
      expect(useInputStore.getState().pendingInputText).toBeTruthy();
      expect(useInputStore.getState().pendingInputMode).toBe('append');
    } finally {
      dom.happyDOM.setURL(originalUrl);
    }
  });

  test('LivePreviewPane uses server defaultTarget when no explicit workspace target is registered and lets explicit overrides win', async () => {
    stateRecord.previewTargetsOverride = {
      targets: [],
      defaultTarget: { host: '127.0.0.1', port: 4173, protocol: 'http' },
    };

    mount(<LivePreviewPane />);
    await waitForCondition(() => useAppStudioStageStore.getState().defaultPreviewTarget?.port === 4173);

    expect(container?.querySelectorAll('[data-preview-more-trigger], [data-preview-port-trigger]')).toHaveLength(0);
    expect(useAppStudioStageStore.getState().previewPortInput).toBe('4173');

    // An explicit port override must survive later refreshes.
    await act(async () => {
      useAppStudioStageStore.getState().setPreviewPortInput('5173');
      await useAppStudioStageStore.getState().loadPreviewTargets();
    });
    expect(useAppStudioStageStore.getState().previewPortInput).toBe('5173');

    const { formatPreviewTargetOrigin } = await import('@/stores/appStudioStageHelpers');
    expect(formatPreviewTargetOrigin({ host: '::1', port: 4173, protocol: 'http' })).toBe('http://[::1]:4173');

    await act(async () => {
      await useAppStudioStageStore.getState().registerPreviewTarget({
        workspaceKey: cartPreviewKey(),
        port: 8080,
      });
    });
    await flushMicrotasks();

    expect(useAppStudioStageStore.getState().previewTargets.find((target) => target.workspaceKey === cartPreviewKey())?.port).toBe(8080);
  });

  test('Unified theme customizer emits standard shadcn/Tailwind tokens, toggles Light/Dark, and persists via FDA studio settings', async () => {
    const {
      buildDraftFromPreset,
      renderUnifiedThemeCss,
    } = await import('./themeTokenBridge');

    const linearPreset = {
      id: 'linear-app',
      name: 'Linear App',
      category: 'dark',
      description: 'Precision dark UI',
      accent: '#5e6ad2',
      bg: '#08090a',
      fg: '#f7f8f8',
    };
    const draft = buildDraftFromPreset(linearPreset);
    expect(draft.mode).toBe('dark');
    const unifiedCss = renderUnifiedThemeCss(draft, linearPreset);
    expect(unifiedCss).toContain('--background:');
    expect(unifiedCss).toContain('--primary:');
    expect(unifiedCss).toContain('--radius:');
    expect(unifiedCss).toContain('--bg:');

    mount(<LivePreviewPane />);
    await flushMicrotasks();

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;
    const { posted } = attachIframeMockWindow(iframe);

    await openPreviewSetting('theme');
    expect(document.querySelector('[data-preview-theme-menu="true"]')).not.toBeNull();

    const linearOption = queryButton(document, '[data-preview-theme-option="linear-app"]');
    await act(async () => {
      linearOption?.click();
    });
    await flushMicrotasks();

    const darkBtn = queryButton(document, '[data-theme-mode="dark"]');
    await act(async () => {
      darkBtn?.click();
    });
    const radiusBtn = queryButton(document, '[data-theme-radius="12"]');
    await act(async () => {
      radiusBtn?.click();
    });

    const themePosts = posted.filter((m) => m.type === 'apply-theme-css');
    expect(themePosts.length).toBeGreaterThanOrEqual(2);
    expect(themePosts[themePosts.length - 1]?.payload?.colorMode).toBe('dark');
    expect(String(themePosts[themePosts.length - 1]?.payload?.cssText ?? '')).toContain('--radius: 12px;');

    const persistBtn = queryButton(document, '[data-theme-persist-css="true"]');
    await act(async () => {
      persistBtn?.click();
    });
    await waitForCondition(() =>
      Boolean(document.querySelector('[data-theme-save-status="true"]')?.textContent?.includes('tokens.css')),
    );
    expect(stateRecord.settingsUpdates.some((u) => u.theme_preset === 'linear-app')).toBe(true);
  });

  test('Visual Inspector navigates ancestor breadcrumbs, live-previews text/styles, patches file:line text directly, and batches styles to AI', async () => {
    const heroPath = '/workspace/.worktrees/shop-app/cart-coupon/src/Hero.tsx';
    const fileStore = new Map<string, string>([
      [
        heroPath,
        [
          'export function Hero() {',
          '  return (',
          '    <section className="hero">',
          '      <button className="cta">Buy Now</button>',
          '    </section>',
          '  );',
          '}',
        ].join('\n'),
      ],
    ]);

    const unavailable = (): never => {
      throw new Error('Unexpected runtime call');
    };
    const mockFiles: RuntimeAPIs['files'] = {
      listDirectory: async (dir) => ({ directory: dir, entries: [] }),
      search: async () => [],
      createDirectory: async (p) => ({ success: true, path: p }),
      readFile: async (p) => {
        const hit = fileStore.get(p);
        if (hit === undefined) throw new Error('ENOENT');
        return { path: p, content: hit };
      },
      writeFile: async (p, content) => {
        fileStore.set(p, content);
        return { success: true, path: p };
      },
    };
    const mockRuntime: RuntimeAPIs = {
      runtime: { platform: 'web', isDesktop: false, isVSCode: false },
      get terminal() { return unavailable(); },
      get git() { return unavailable(); },
      files: mockFiles,
      get settings() { return unavailable(); },
      get notifications() { return unavailable(); },
      get sourceControl() { return unavailable(); },
    };

    mount(
      <RuntimeAPIContext.Provider value={mockRuntime}>
        <LivePreviewPane />
      </RuntimeAPIContext.Provider>,
    );
    await flushMicrotasks();

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;
    const { frameWindow, posted } = attachIframeMockWindow(iframe);

    await act(async () => {
      dispatchBridgeMessage(window.location.origin, frameWindow, {
        source: 'oc-app-preview',
        type: 'element-picked',
        payload: {
          selector: 'section.hero > button.cta',
          tag: 'button',
          classes: 'cta',
          text: 'Buy Now',
          outerHTML: '<button class="cta">Buy Now</button>',
          fileLine: 'src/Hero.tsx:4',
          editableText: true,
          styles: {
            color: 'rgb(255, 255, 255)',
            backgroundColor: 'rgb(37, 99, 235)',
            fontSize: '14px',
            fontWeight: '600',
            borderRadius: '8px',
            padding: '8px 16px',
            margin: '0px',
            textAlign: 'center',
          },
          ancestors: [
            { selector: 'section.hero', tag: 'section', label: 'section.hero', fileLine: 'src/Hero.tsx:3' },
            { selector: 'section.hero > button.cta', tag: 'button', label: 'button.cta', fileLine: 'src/Hero.tsx:4' },
          ],
        },
      });
    });

    const inspector = container?.querySelector('[data-preview-visual-inspector="true"]');
    expect(inspector).not.toBeNull();

    // Clicking parent breadcrumb posts select-element-by-selector to iframe
    const parentCrumb = queryButton(inspector, '[data-inspector-crumb="section.hero"]');
    await act(async () => {
      parentCrumb?.click();
    });
    expect(
      posted.some((m) => m.type === 'select-element-by-selector' && m.payload?.selector === 'section.hero'),
    ).toBe(true);

    // Edit text and font size live
    const textInputNode = inspector?.querySelector('[data-inspector-text-input="true"]');
    const textInput = textInputNode instanceof HTMLTextAreaElement ? textInputNode : null;
    expect(textInput?.value).toBe('Buy Now');
    await act(async () => {
      if (!textInput) return;
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setter?.call(textInput, 'Order Today');
      textInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const weightBtn = queryButton(inspector, '[data-inspector-weight="700"]');
    await act(async () => {
      weightBtn?.click();
    });

    expect(
      posted.some(
        (m) =>
          m.type === 'apply-element-preview-edit' &&
          m.payload?.selector === 'section.hero > button.cta',
      ),
    ).toBe(true);

    // Direct source patch writes text straight into src/Hero.tsx
    const directBtn = queryButton(inspector, '[data-inspector-apply-direct="true"]');
    expect(directBtn).not.toBeNull();
    await act(async () => {
      directBtn?.click();
    });
    await waitForCondition(() => (fileStore.get(heroPath) ?? '').includes('Order Today'));
    expect(fileStore.get(heroPath)).toContain('<button className="cta">Order Today</button>');

    // Verify absolute file:line paths, $ replacement safety, and multi-occurrence line safety
    const { applyDirectTextEditsToSource } = await import('./visualEditTypes');
    const absPath = '/repo/src/Price.tsx';
    const absStore = new Map<string, string>([
      [absPath, 'export const Price = () => (\n  <div>\n    <span>$99</span>\n    <button aria-label="Save">Save</button>\n  </div>\n);\n'],
    ]);
    const absFiles: RuntimeAPIs['files'] = {
      listDirectory: async (dir) => ({ directory: dir, entries: [] }),
      search: async () => [],
      createDirectory: async (p) => ({ success: true, path: p }),
      readFile: async (p) => ({ path: p, content: absStore.get(p) ?? '' }),
      writeFile: async (p, c) => {
        absStore.set(p, c);
        return { success: true, path: p };
      },
    };
    const patchRes = await applyDirectTextEditsToSource({
      targetDirectory: '/repo',
      filesApi: absFiles,
      edits: [
        {
          selector: 'span',
          tag: 'span',
          fileLine: '/repo/src/Price.tsx:3',
          originalText: '$99',
          nextText: '$$19',
          originalStyles: {},
          nextStyles: {},
        },
        {
          selector: 'button',
          tag: 'button',
          fileLine: '/repo/src/Price.tsx:4',
          originalText: 'Save',
          nextText: 'Submit',
          originalStyles: {},
          nextStyles: {},
        },
      ],
    });
    expect(patchRes.appliedCount).toBe(1);
    expect(absStore.get(absPath)).toContain('<span>$$19</span>');
    expect(absStore.get(absPath)).toContain('<button aria-label="Save">Save</button>');
    expect(patchRes.remainingEdits.length).toBe(1);

    // Remaining style edit dispatches cleanly to AI composer
    const aiBatchBtn = queryButton(inspector, '[data-inspector-apply-ai="true"]');
    expect(aiBatchBtn?.disabled).toBe(false);
    await act(async () => {
      aiBatchBtn?.click();
    });
    expect(useInputStore.getState().pendingInputText).toContain('fontWeight');
    expect(useInputStore.getState().pendingInputText).toContain('src/Hero.tsx:4');
  });

  test('Draw annotation overlay and tablet/custom responsive viewport controls work cleanly', async () => {
    mount(<LivePreviewPane />);
    await flushMicrotasks();

    const tabletBtn = queryButton(container, '[data-preview-viewport="tablet"]');
    expect(tabletBtn).not.toBeNull();
    await act(async () => {
      tabletBtn?.click();
    });
    expect(container?.querySelector('[data-preview-viewport-frame="tablet"]')).not.toBeNull();

    await act(async () => {
      useAppStudioStageStore.getState().setPreviewCustomWidth(620);
    });
    expect(container?.querySelector('[data-preview-viewport-frame="custom"]')).not.toBeNull();
    expect(container?.querySelector('[data-preview-viewport-width-badge="true"]')?.textContent).toContain('620px');

    const drawToggle = queryButton(container, '[data-preview-draw-toggle="true"]');
    expect(drawToggle).not.toBeNull();
    await act(async () => {
      drawToggle?.click();
    });
    const overlay = container?.querySelector('[data-preview-draw-overlay="true"]');
    expect(overlay).not.toBeNull();

    const { buildAnnotationPromptText } = await import('./previewAnnotationCapture');
    const prompt = buildAnnotationPromptText({
      previewPath: '/listing',
      viewportWidth: 620,
      strokesCount: 2,
      note: '把这两个卡片改成两列对齐',
      touchedElements: [{ selector: 'div.product-card', tag: 'div', text: 'VOLT Headphones' }],
    });
    expect(prompt).toContain('/listing');
    expect(prompt).toContain('620px');
    expect(prompt).toContain('把这两个卡片改成两列对齐');
    expect(prompt).toContain('div.product-card');
  });

  test('renders draft HTML prototype banner and sandboxes iframe when enabled is false and draftPrototypeUrl is set', async () => {
    mount(
      <LivePreviewPane
        enabled={false}
        draftPrototypeUrl="/api/app-studio/studio/prototype?targetDir=%2Fworkspace%2Fshop-app"
      />,
    );
    await flushMicrotasks();

    const banner = container?.querySelector('[data-draft-prototype-banner="true"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('草稿 HTML 原型预览');

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('src')).toBe(
      '/api/app-studio/studio/prototype?targetDir=%2Fworkspace%2Fshop-app',
    );
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts allow-forms');
  });

  test('switches preview role and route via postMessage and role query param in draft HTML prototype mode without error', async () => {
    const targetDir = useAppStudioStore.getState().activeTargetDirectory ?? '/workspace/.worktrees/shop-app/cart-coupon';
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const actors = spyOn(appStudioApi, 'mintPreviewAuth').mockImplementationOnce(async ({ targetDir: directory }) => {
      stateRecord.authRequests.push({ target_dir: directory });
      return {
        schema_version: '1',
        selected_actor_id: null,
        authenticated: false,
        access_token: null,
        token_type: 'bearer',
        headers: {},
        storage_state: {},
        preview_port: null,
        actors: [
          { actor_id: 'admin', label: 'Admin', role: 'admin', available: false, authenticated: true },
          { actor_id: 'user', label: 'Buyer', role: 'user', available: false, authenticated: true },
          { actor_id: 'guest', label: 'Guest', role: 'anonymous', available: true, authenticated: false },
        ],
      };
    });
    try {
      mount(
        <LivePreviewPane
          enabled={false}
          draftPrototypeUrl="/api/fda/studio/prototype?targetDir=%2Fworkspace%2Fshop-app&sliceId=demo"
        />,
      );
      await flushMicrotasks();
    } finally {
      actors.mockRestore();
    }
    expect(stateRecord.authRequests).toEqual([{ target_dir: targetDir }]);

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    const posted: PostedHostMessage[] = [];
    Object.defineProperty(iframe, 'contentWindow', {
      configurable: true,
      value: {
        postMessage(message: unknown, targetOrigin: string) {
          const parsed = postedHostMessageSchema.safeParse(message);
          if (targetOrigin === '*' && parsed.success) posted.push(parsed.data);
        },
      },
    });

    await openPreviewSetting('role');
    const adminOption = document.querySelector<HTMLElement>('[data-preview-role-option="admin"]');
    expect(adminOption).not.toBeNull();
    expect(adminOption?.getAttribute('aria-disabled')).not.toBe('true');

    await act(async () => {
      adminOption?.click();
    });
    await flushMicrotasks();

    expect(container?.querySelector('[data-preview-role-error]')).toBeNull();
    expect(useAppStudioStageStore.getState().draftActorIdByDir[targetDir]).toBe('admin');
    expect(useAppStudioStageStore.getState().selectedActorIdByDir[targetDir]).toBeNull();
    expect(stateRecord.authRequests).toHaveLength(1);
    expect(iframe?.getAttribute('src')).toBe(
      '/api/fda/studio/prototype?targetDir=%2Fworkspace%2Fshop-app&sliceId=demo&role=admin',
    );
    expect(posted.some((m) => m.type === 'set-preview-actor' && m.payload?.actorId === 'admin')).toBe(true);
    await act(async () => {
      iframe?.dispatchEvent(new Event('load'));
    });
    expect(posted.some((m) => m.type === 'set-preview-route' && m.payload?.path === '/orders')).toBe(true);
  });

  test('loads draft prototype routes and roles from prototype-meta and syncs role switching with role-gated pages', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const targetDir = '/workspace/.worktrees/shop-app/cart-coupon';
    useAppStudioStore.setState({
      activeSliceId: 'cart-coupon',
      activeTargetDirectory: targetDir,
      previewPath: '/',
    });
    useAppStudioStageStore.setState({
      draftActorIdByDir: {},
      selectedActorIdByDir: {},
    });
    const metaSpy = spyOn(appStudioApi, 'getPrototypeMeta').mockResolvedValue({
      schema_version: '1',
      slice_id: 'cart-coupon',
      roles: [
        { actor_id: 'guest', label: '游客', role: 'guest', authenticated: false, available: true, landing_path: '/' },
        { actor_id: 'buyer', label: '普通买家', role: 'buyer', authenticated: true, available: true, landing_path: '/' },
        { actor_id: 'merchant', label: '商家', role: 'merchant', authenticated: true, available: true, landing_path: '/merchant' },
        { actor_id: 'admin', label: '管理员', role: 'admin', authenticated: true, available: true, landing_path: '/admin' },
      ],
      routes: [
        { path: '/', label: '首页', roles: [] },
        { path: '/phones', label: '全部手机', roles: [] },
        { path: '/merchant', label: '商家工作台', roles: ['merchant'] },
        { path: '/admin', label: '平台总览', roles: ['admin'] },
      ],
    });

    try {
      mount(
        <LivePreviewPane
          enabled={false}
          draftPrototypeUrl="/api/fda/studio/prototype?targetDir=%2Fworkspace%2Fshop-app&sliceId=cart-coupon"
        />,
      );
      await waitForCondition(() =>
        Boolean(queryButton(container, '[data-preview-role-trigger="true"]')?.textContent?.includes('游客')),
      );

      const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
      expect(iframe).not.toBeNull();
      const posted: PostedHostMessage[] = [];
      Object.defineProperty(iframe, 'contentWindow', {
        configurable: true,
        value: {
          postMessage(message: PostedHostMessage, targetOrigin: string) {
            const parsed = postedHostMessageSchema.safeParse(message);
            if (targetOrigin === '*' && parsed.success) posted.push(parsed.data);
          },
        },
      });

      const routeTrigger = queryButton(container, '[data-preview-route-dropdown-trigger="true"]');
      await act(async () => {
        routeTrigger?.click();
      });
      await flushMicrotasks();

      const merchantRoute = queryButton(container, '[data-preview-route-option="/merchant"]');
      expect(merchantRoute?.textContent).toContain('商家工作台');
      expect(merchantRoute?.textContent).toContain('商家');
      expect(queryButton(container, '[data-preview-route-option="/phones"]')).not.toBeNull();

      await act(async () => {
        merchantRoute?.click();
      });
      await flushMicrotasks();

      expect(useAppStudioStore.getState().previewPath).toBe('/merchant');
      expect(useAppStudioStageStore.getState().draftActorIdByDir[targetDir]).toBe('merchant');
      expect(posted.some((m) => m.type === 'set-preview-actor' && m.payload?.actorId === 'merchant')).toBe(true);
      expect(posted.some((m) => m.type === 'set-preview-route' && m.payload?.path === '/merchant')).toBe(true);

      useAppStudioStore.setState({ previewPath: '/' });
      await openPreviewSetting('role');
      const adminOption = document.querySelector<HTMLElement>('[data-preview-role-option="admin"]');
      expect(adminOption?.textContent).toContain('管理员');
      await act(async () => {
        adminOption?.click();
      });
      await flushMicrotasks();

      expect(useAppStudioStageStore.getState().draftActorIdByDir[targetDir]).toBe('admin');
      expect(useAppStudioStore.getState().previewPath).toBe('/admin');
    } finally {
      metaSpy.mockRestore();
    }
  });

  test('dispatchBoundStudioRepair clears sending lock after sendMessage failure so retry succeeds with normalized worktree path', async () => {
    const { dispatchBoundStudioRepair } = await import('@/lib/app-studio/dispatchBoundStudioRepair');
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    const { getRuntimeKey } = await import('@/lib/runtime-switch');

    useSelectionStore.getState().saveSessionModelSelection('ses-cart-main', 'openai', 'gpt-test');
    let attempts = 0;
    const messageIds: string[] = [];
    const sendSpy = spyOn(opencodeClient, 'sendMessage').mockImplementation(async (params) => {
      attempts += 1;
      if (params.messageId) messageIds.push(params.messageId);
      if (attempts === 1) throw new Error('transient network error');
      return 'ok';
    });

    const input = {
      projectDir: '/workspace/shop-app',
      targetDir: '/workspace/.worktrees/shop-app/cart-coupon/',
      sliceId: 'cart-coupon',
      runtimeKey: getRuntimeKey(),
      dispatchId: 'retry-after-error',
      text: 'retry repair payload',
    };

    try {
      await expect(dispatchBoundStudioRepair(input)).rejects.toThrow('transient network error');
      await dispatchBoundStudioRepair(input);
      expect(attempts).toBe(2);
      expect(messageIds[0]).toBe(messageIds[1]);
      await dispatchBoundStudioRepair(input);
      expect(attempts).toBe(2);
    } finally {
      sendSpy.mockRestore();
    }
  });

  test('confirmAndStartBuild marks build failed instead of staying stuck in building when SSE closes without build_finished', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const streamSpy = spyOn(appStudioApi, 'buildSliceStream').mockImplementation(async (_slice, _input, emit) => {
      emit({ event: 'stage_started', data: { stage: 'ignite' } });
    });
    let previewResult: boolean | null = null;
    try {
      await useAppStudioStageStore.getState().confirmAndStartBuild(
        'cart-coupon',
        '/workspace/.worktrees/shop-app/cart-coupon',
        '/workspace/shop-app',
        (ok) => {
          previewResult = ok;
        },
      );
      const progress = useAppStudioStageStore.getState().buildStreamByWorkspace[cartPreviewKey()];
      expect(progress?.status).toBe('failed');
      expect(progress?.errors).toContain('FDA stream interrupted');
      expect(previewResult).toBe(false);
    } finally {
      streamSpy.mockRestore();
    }
  });

  test('reduceDeepAcceptanceEvent keeps running status when next_role_brief is present without awaiting_exploration', async () => {
    const { reduceDeepAcceptanceEvent } = await import('@/stores/appStudioStageHelpers');
    const next = reduceDeepAcceptanceEvent(
      { status: 'running', stages: [{ stage: 'verify', status: 'passed' }], summary: '', errors: [] },
      {
        event: 'deep_acceptance_finished',
        data: { passed: false, next_role_brief: { attempt_id: 'att-0123456789abcdef' } },
      },
    );
    expect(next.status).toBe('running');
  });

  test('AppStudioStage handles previewReloadNonce once without entering an infinite requirements fetch loop', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { AppStudioStage } = await import('../AppStudioStage');
    stateRecord.previewReady = false;
    stateRecord.previewTargetsOverride = { targets: [] };
    let requirementFetches = 0;
    const reqSpy = spyOn(appStudioApi, 'getProjectRequirements').mockImplementation(async () => {
      requirementFetches += 1;
      return {
        schema_version: '1',
        project_dir: '/workspace/shop-app',
        project_name: 'shop-app',
        worktrees_bucket: '/workspace/.worktrees/shop-app',
        active: [
          {
            slice_id: 'cart-coupon',
            title: '购物车优惠券',
            requirement: '优惠券',
            track: 'feature',
            scope: 'fullstack',
            status: 'clarifying',
            lifecycle: 'clarifying',
            worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
            branch: 'slice/cart-coupon',
            main_session_id: 'ses-cart-main',
            prototype_ready: true,
            preview_ready: false,
            preview_dirty: false,
            fast_verify_passed: false,
            deep_acceptance_passed: false,
            archived: false,
          },
        ],
        archived: [],
      };
    });

    try {
      await useAppStudioStore.getState().loadProjectRequirements('/workspace/shop-app', { force: true });
      requirementFetches = 0;
      mount(<AppStudioStage />);
      await flushMicrotasks();

      await act(async () => {
        useAppStudioStageStore.getState().bumpPreviewReload(cartPreviewKey());
      });
      await flushMicrotasks();
      await flushMicrotasks();

      expect(requirementFetches).toBe(1);
    } finally {
      reqSpy.mockRestore();
    }
  });

  test('clears studio requirement, warmup, settings, and preview auth caches on runtime switch', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    const warmupSpy = spyOn(appStudioApi, 'warmupProject').mockResolvedValue({
      ok: true,
      status: 'warmed',
      project_dir: '/workspace/shop-app',
    });
    try {
      await useAppStudioStore.getState().loadProjectRequirements('/workspace/shop-app', { force: true });
      await useAppStudioStore.getState().warmupProjectSilent('/workspace/shop-app');
      await useAppStudioStageStore.getState().loadSettings('/workspace/.worktrees/shop-app/cart-coupon', { force: true });
      await useAppStudioStageStore.getState().loadPreviewActors('/workspace/.worktrees/shop-app/cart-coupon');

      expect(Object.keys(useAppStudioStore.getState().requirementsByProject).length).toBeGreaterThan(0);
      expect(useAppStudioStore.getState().warmedProjectDirs['/workspace/shop-app']).toBe(true);
      expect(Object.keys(useAppStudioStageStore.getState().settingsByDir).length).toBeGreaterThan(0);
      expect(Object.keys(useAppStudioStageStore.getState().previewAuthByDir).length).toBeGreaterThan(0);

      switchRuntimeEndpoint({ apiBaseUrl: 'https://studio-runtime-reset.test', runtimeKey: 'studio-reset' });

      expect(useAppStudioStore.getState().requirementsByProject).toEqual({});
      expect(useAppStudioStore.getState().warmedProjectDirs).toEqual({});
      expect(useAppStudioStageStore.getState().settingsByDir).toEqual({});
      expect(useAppStudioStageStore.getState().previewAuthByDir).toEqual({});
    } finally {
      warmupSpy.mockRestore();
      switchRuntimeEndpoint(original);
    }
  });

  test('verifies cross-origin hosted preview role switches via bridge receipt and surfaces errors on failure', async () => {
    mount(<LivePreviewPane />);
    await flushMicrotasks();
    useAppStudioStageStore.setState({ previewOrigin: 'https://app-1-preview.demoso.example.com' });

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;

    const posted: Array<{ message: Record<string, unknown>; targetOrigin: string }> = [];
    const crossOriginWindow = {
      postMessage: (message: Record<string, unknown>, targetOrigin: string) => {
        posted.push({ message, targetOrigin });
      },
      get localStorage(): never {
        throw new Error('SecurityError: cross-origin frame');
      },
    };
    Object.defineProperty(iframe, 'contentWindow', {
      configurable: true,
      get: () => crossOriginWindow,
    });

    await openPreviewSetting('role');
    await act(async () => {
      document.querySelector<HTMLElement>('[data-preview-role-option="admin"]')?.click();
    });
    await flushMicrotasks();
    const firstMsg = posted.find((entry) => entry.message.type === 'apply-auth-token');
    expect(firstMsg?.targetOrigin).toBe('https://app-1-preview.demoso.example.com');
    const firstPayload = firstMsg?.message.payload as { requestId?: string } | undefined;
    expect(typeof firstPayload?.requestId).toBe('string');

    // Reload triggers verify-auth-token; a negative receipt surfaces the role switch error.
    await act(async () => {
      iframe.dispatchEvent(new Event('load'));
    });
    await flushMicrotasks();
    const verifyFailMsg = posted.find((entry) => entry.message.type === 'verify-auth-token');
    expect(verifyFailMsg?.targetOrigin).toBe('https://app-1-preview.demoso.example.com');
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://app-1-preview.demoso.example.com',
          source: crossOriginWindow as unknown as MessageEventSource,
          data: {
            source: 'oc-app-preview',
            type: 'preview-auth-result',
            payload: { requestId: firstPayload?.requestId, ok: false },
          },
        }),
      );
    });
    await flushMicrotasks();
    expect(container?.querySelector('[data-preview-role-error]')).not.toBeNull();

    // Retry with verified preview-auth-result receipt after reload.
    posted.length = 0;
    await openPreviewSetting('role');
    await act(async () => {
      document.querySelector<HTMLElement>('[data-preview-role-option="admin"]')?.click();
    });
    await flushMicrotasks();
    const retryMsg = posted.find((entry) => entry.message.type === 'apply-auth-token');
    const retryPayload = retryMsg?.message.payload as { requestId?: string } | undefined;

    await act(async () => {
      iframe.dispatchEvent(new Event('load'));
    });
    await flushMicrotasks();
    const verifyRetryMsg = posted.find((entry) => entry.message.type === 'verify-auth-token');
    expect(verifyRetryMsg?.targetOrigin).toBe('https://app-1-preview.demoso.example.com');
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://app-1-preview.demoso.example.com',
          source: crossOriginWindow as unknown as MessageEventSource,
          data: {
            source: 'oc-app-preview',
            type: 'preview-auth-result',
            payload: { requestId: retryPayload?.requestId, ok: true },
          },
        }),
      );
    });
    await flushMicrotasks();

    expect(container?.querySelector('[data-preview-role-error]')).toBeNull();
    expect(
      useAppStudioStageStore.getState().selectedActorIdByDir['/workspace/.worktrees/shop-app/cart-coupon'],
    ).toBe('admin');
  });

  test('loads and switches preview roles using project directory when activeTargetDirectory is null', async () => {
    useAppStudioStore.setState({
      activeSliceId: null,
      activeTargetDirectory: null,
      activeChatScopeKind: 'global-chat',
    });
    mount(<LivePreviewPane />);
    await flushMicrotasks();

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;
    const { frameWindow, posted } = attachIframeMockWindow(iframe);

    await openPreviewSetting('role');
    const adminOption = document.querySelector<HTMLElement>('[data-preview-role-option="admin"]');
    expect(adminOption).not.toBeNull();
    await act(async () => {
      adminOption?.click();
    });
    await flushMicrotasks();
    expect(posted.some((m) => m.type === 'apply-auth-token' && m.payload?.token === 'token-for-admin')).toBe(
      true,
    );

    await act(async () => {
      frameWindow.localStorage.setItem('access_token', 'token-for-admin');
      iframe.dispatchEvent(new Event('load'));
    });
    await flushMicrotasks();
    expect(useAppStudioStageStore.getState().selectedActorIdByDir['/workspace/shop-app']).toBe('admin');
  });

  test('supports element picking and red-box annotation capture over opaque origin postMessage in draft HTML prototype mode', async () => {
    mount(
      <LivePreviewPane
        enabled={false}
        draftPrototypeUrl="/api/fda/studio/prototype?target_dir=%2Fworkspace%2Fshop-app&slice_id=cart-coupon"
      />,
    );
    await flushMicrotasks();

    const iframe = queryIframe(container, 'iframe[data-app-preview-iframe="true"]');
    expect(iframe).not.toBeNull();
    if (!iframe) return;

    const frameDom = new Window({ url: 'https://local.test/' });
    extraWindows.push(frameDom);
    const posted: Array<{ message: PostedHostMessage; targetOrigin: string }> = [];
    const origPost = frameDom.window.postMessage.bind(frameDom.window);
    spyOn(frameDom.window, 'postMessage').mockImplementation(
      (message: Parameters<typeof origPost>[0], targetOrigin?: string) => {
        const parsed = postedHostMessageSchema.safeParse(message);
        if (parsed.success) {
          posted.push({ message: parsed.data, targetOrigin: targetOrigin ?? '' });
          if (parsed.data.type === 'capture-annotation-snapshot' && parsed.data.payload?.requestId) {
            const reqId = parsed.data.payload.requestId;
            queueMicrotask(() => {
              dispatchBridgeMessage('null', frameDom.window, {
                source: 'oc-app-preview',
                type: 'annotation-snapshot-result',
                payload: {
                  requestId: reqId,
                  bodyBg: '#ffffff',
                  boxes: [
                    {
                      left: 20,
                      top: 20,
                      width: 160,
                      height: 40,
                      bg: '#111827',
                      color: '#ffffff',
                      fontSize: 14,
                      tag: 'BUTTON',
                      label: '立即选购',
                    },
                  ],
                  touchedElements: [{ selector: '#hero-cta', tag: 'button', text: '立即选购' }],
                },
              });
            });
          }
        }
      },
    );
    Object.defineProperty(iframe, 'contentWindow', { configurable: true, value: frameDom.window });
    Object.defineProperty(iframe, 'contentDocument', { configurable: true, get: () => null });

    const pickToggle = queryButton(container, '[data-preview-pick-toggle="true"]');
    expect(pickToggle).not.toBeNull();
    await act(async () => {
      pickToggle?.click();
    });
    expect(
      posted.some(
        (entry) =>
          entry.message.type === 'set-pick-mode' &&
          entry.message.payload?.enabled === true &&
          entry.targetOrigin === '*',
      ),
    ).toBe(true);

    await act(async () => {
      dispatchBridgeMessage('null', frameDom.window, {
        source: 'oc-app-preview',
        type: 'element-picked',
        payload: {
          selector: '#hero-cta',
          tag: 'button',
          classes: 'btn-primary',
          text: '立即选购',
          outerHTML: '<button id="hero-cta">立即选购</button>',
          styles: { color: 'rgb(255, 255, 255)' },
          editableText: true,
          attachToChat: true,
        },
      });
    });
    await flushMicrotasks();

    expect(container?.querySelector('[data-preview-picked-strip="true"]')?.textContent).toContain('#hero-cta');
    expect(container?.querySelector('[data-preview-visual-inspector="true"]')).not.toBeNull();

    const drawToggle = queryButton(container, '[data-preview-draw-toggle="true"]');
    expect(drawToggle).not.toBeNull();
    await act(async () => {
      drawToggle?.click();
    });

    const canvas = container?.querySelector<HTMLCanvasElement>('[data-preview-draw-canvas="true"]');
    expect(canvas).not.toBeNull();
    if (!canvas) return;
    canvas.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      right: 600,
      bottom: 400,
      width: 600,
      height: 400,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await act(async () => {
      canvas.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 20, clientY: 20, bubbles: true }));
      canvas.dispatchEvent(new PointerEvent('pointermove', { button: 0, pointerId: 1, clientX: 180, clientY: 60, bubbles: true }));
      canvas.dispatchEvent(new PointerEvent('pointerup', { button: 0, pointerId: 1, clientX: 180, clientY: 60, bubbles: true }));
    });

    const attachBtn = queryButton(container, '[data-draw-attach-btn="true"]');
    expect(attachBtn).not.toBeNull();
    expect(attachBtn?.disabled).toBe(false);
    await act(async () => {
      attachBtn?.click();
      await flushMicrotasks();
      await flushMicrotasks();
    });

    expect(
      posted.some((entry) => entry.message.type === 'capture-annotation-snapshot' && entry.targetOrigin === '*'),
    ).toBe(true);
    const pendingText = useInputStore.getState().pendingInputText ?? '';
    expect(pendingText).toContain('标注命中的页面元素：');
    expect(pendingText).toContain('#hero-cta');
    expect(pendingText).toContain('立即选购');
  });

  test('confirmAndStartBuild dispatches bound main session on awaiting_agent_stage using config fallback model', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    const { useConfigStore } = await import('@/stores/useConfigStore');
    const prevConfig = {
      currentProviderId: useConfigStore.getState().currentProviderId,
      currentModelId: useConfigStore.getState().currentModelId,
    };
    useSelectionStore.setState({ sessionModelSelections: new Map(), lastUsedProvider: null });
    useConfigStore.setState({ currentProviderId: 'litellm', currentModelId: 'deepseek-chat' });

    const sent: Array<{ id: string; directory?: string | null; text: string; providerID?: string }> = [];
    const sendSpy = spyOn(opencodeClient, 'sendMessage').mockImplementation(async (params) => {
      sent.push({ id: params.id, directory: params.directory, text: params.text, providerID: params.providerID });
      return 'ok';
    });
    const streamSpy = spyOn(appStudioApi, 'buildSliceStream').mockImplementation(async (_slice, _input, emit) => {
      emit({ event: 'stage_finished', data: { stage: 'clarify', valid: true, sealed: true } });
      emit({
        event: 'build_finished',
        data: {
          status: 'awaiting_agent_stage',
          passed: true,
          blocking_step: 'ignite',
          pending_action: {
            kind: 'awaiting_agent_stage',
            target_role: 'spec-author',
            tool_or_endpoint: 'fda_role_prepare',
            reason: "Awaiting host stage 'skeleton'",
          },
        },
      });
    });

    try {
      await useAppStudioStageStore.getState().confirmAndStartBuild(
        'cart-coupon',
        '/workspace/.worktrees/shop-app/cart-coupon',
        '/workspace/shop-app',
      );
      expect(sent).toHaveLength(1);
      expect(sent[0]?.id).toBe('ses-cart-main');
      expect(sent[0]?.providerID).toBe('litellm');
      expect(sent[0]?.text).toContain('fda_ignite(slice_id="cart-coupon", auto_prepare=True)');
      expect(sent[0]?.text).toContain('spec-author');
    } finally {
      sendSpy.mockRestore();
      streamSpy.mockRestore();
      useConfigStore.setState(prevConfig);
    }
  });

  test('confirmAndStartBuild dispatches spec-seal and implement prompt when stage_progress shows spec waiting after spec-review passed', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    const { useConfigStore } = await import('@/stores/useConfigStore');
    const prevConfig = {
      currentProviderId: useConfigStore.getState().currentProviderId,
      currentModelId: useConfigStore.getState().currentModelId,
    };
    useSelectionStore.setState({ sessionModelSelections: new Map(), lastUsedProvider: null });
    useConfigStore.setState({ currentProviderId: 'litellm', currentModelId: 'deepseek-chat' });

    const sent: Array<{ id: string; text: string }> = [];
    const sendSpy = spyOn(opencodeClient, 'sendMessage').mockImplementation(async (params) => {
      sent.push({ id: params.id, text: params.text });
      return 'ok';
    });
    let streamMode: 'lock-spec' | 'review-pending' = 'lock-spec';
    const streamSpy = spyOn(appStudioApi, 'buildSliceStream').mockImplementation(async (_slice, _input, emit) => {
      if (streamMode === 'lock-spec') {
        emit({
          event: 'stage_progress',
          data: {
            blocking_step: 'spec',
            steps: [
              { stage: 'clarify', status: 'passed' },
              { stage: 'spec', status: 'waiting' },
              { stage: 'spec-review', status: 'passed' },
              { stage: 'implement', status: 'pending' },
            ],
          },
        });
        emit({
          event: 'build_finished',
          data: {
            status: 'awaiting_agent_stage',
            passed: true,
            blocking_step: 'spec',
            pending_action: {
              kind: 'awaiting_agent_stage',
              target_role: 'spec-author',
              reason: "Awaiting host stage 'spec'",
            },
          },
        });
        return;
      }
      emit({
        event: 'stage_progress',
        data: {
          blocking_step: 'spec-review',
          steps: [
            { stage: 'clarify', status: 'passed' },
            { stage: 'spec', status: 'passed' },
            { stage: 'spec-review', status: 'pending' },
          ],
        },
      });
      emit({
        event: 'build_finished',
        data: {
          status: 'awaiting_agent_stage',
          passed: true,
          blocking_step: 'spec-review',
          pending_action: {
            kind: 'awaiting_agent_stage',
            target_role: 'reviewer',
            reason: "Awaiting host stage 'spec-review'",
          },
        },
      });
    });

    try {
      await useAppStudioStageStore.getState().confirmAndStartBuild(
        'cart-coupon',
        '/workspace/.worktrees/shop-app/cart-coupon',
        '/workspace/shop-app',
      );
      expect(sent).toHaveLength(1);
      expect(sent[0]?.text).toContain('fda_check(slice_id="cart-coupon", stage="spec", seal=True, red_check=True)');
      expect(sent[0]?.text).toContain('fda_ignite(slice_id="cart-coupon", before_implementation=True)');
      expect(sent[0]?.text).toContain('implement');
      expect(sent[0]?.text).not.toContain('spec-author');

      streamMode = 'review-pending';
      await useAppStudioStageStore.getState().confirmAndStartBuild(
        'cart-coupon',
        '/workspace/.worktrees/shop-app/cart-coupon',
        '/workspace/shop-app',
      );
      expect(sent).toHaveLength(2);
      expect(sent[1]?.text).toContain('reviewer');
      expect(sent[1]?.text).toContain('spec-review');
    } finally {
      sendSpy.mockRestore();
      streamSpy.mockRestore();
      useConfigStore.setState(prevConfig);
    }
  });
});
