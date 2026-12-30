import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'https://portal.example.com/' });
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
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  HTMLButtonElement: dom.HTMLButtonElement,
  Node: dom.Node,
  Event: dom.Event,
  MouseEvent: dom.MouseEvent,
  KeyboardEvent: dom.KeyboardEvent,
  PointerEvent: dom.PointerEvent,
  CustomEvent: dom.CustomEvent,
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

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { shortcutRegistry } = await import('@/lib/shortcuts');
const {
  buildPortalNavigationUrl,
  getHostCapabilities,
  setCachedPortalOrigin,
} = await import('@/lib/app-studio/hostCapabilities');
const { studioHostApi } = await import('@/lib/app-studio/studioHostApi');
const { useConsumeHostedInitialPrompt } = await import('@/hooks/useHostedInitialPrompt');
const { usePreviewIframeNavigation } = await import('@/hooks/useAppStudioPreviewBridge');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const { HostedAppSwitcher, HostedSidebarFooterNav, HostedStudioTitlebarControls } = await import('./HostedAppSwitcher');
const { SessionSwitcherDropdown } = await import('@/components/session/SessionSwitcherDropdown');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { HostedNewView } = await import('./HostedNewView');
const { useHostedNewViewStore } = await import('./hostedNewViewState');
const { AppStudioMainSplit } = await import('@/components/app-studio/AppStudioMainSplit');
const { notifyAppStudioComposerSubmitted } = await import(
  '@/components/app-studio/host/composerSubmitHooks'
);
const { useUIStore } = await import('@/stores/useUIStore');
const { useInputStore } = await import('@/sync/input-store');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { OpenCode } = await import('@opencode/client');

const SAMPLE_APPS = [
  {
    id: 'app-1',
    slug: 'crm-app',
    name: 'CRM Dashboard',
    initial_prompt: 'Build a CRM dashboard',
    initial_prompt_consumed: true,
    template_repo: 'templates/base-fullstack',
    gitlab_project_id: 101,
    gitlab_path_with_namespace: 'apps/crm-app',
    gitlab_http_url: 'http://gitlab.local/apps/crm-app.git',
    status: 'active',
    owner_id: 'user-1',
    owner_is_superuser: false,
    switcher_apps: [],
    created_at: '2026-05-01T10:00:00Z',
    updated_at: '2026-05-02T10:00:00Z',
  },
  {
    id: 'app-2',
    slug: 'invoice-tracker',
    name: 'Invoice Tracker',
    initial_prompt: 'Track invoices',
    initial_prompt_consumed: false,
    template_repo: 'templates/base-fullstack',
    gitlab_project_id: 102,
    gitlab_path_with_namespace: 'apps/invoice-tracker',
    gitlab_http_url: 'http://gitlab.local/apps/invoice-tracker.git',
    status: 'active',
    owner_id: 'user-1',
    owner_is_superuser: false,
    switcher_apps: [],
    created_at: '2026-05-03T10:00:00Z',
    updated_at: '2026-05-04T10:00:00Z',
  },
];

let container: HTMLDivElement | null = null;
let root: Root | null = null;
const spies: Array<{ mockRestore: () => void }> = [];

async function flushUi(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 20; i += 1) {
      await Promise.resolve();
    }
  });
}

function setTextareaValue(el: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    dom.HTMLTextAreaElement.prototype,
    'value',
  )?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
  setCachedPortalOrigin(null);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
  while (spies.length > 0) {
    spies.pop()?.mockRestore();
  }
  setCachedPortalOrigin(null);
});

afterAll(() => {
  for (const [key, desc] of previous.entries()) {
    if (desc) {
      Object.defineProperty(globalThis, key, desc);
    } else {
      delete (globalThis as Record<string, unknown>)[key];
    }
  }
  dom.happyDOM.close();
});

describe('HostCapabilities & Hosted Studio', () => {
  test('getHostCapabilities resolves hosted studio subdomain vs local mode', () => {
    const localCaps = getHostCapabilities({
      protocol: 'http:',
      hostname: 'localhost',
      port: '3000',
    });
    expect(localCaps).toEqual({
      isHostedStudio: false,
      studioAppId: null,
      portalOrigin: null,
      allowMultiProject: true,
      allowDirectoryControls: true,
      allowSessionRestore: true,
    });

    const hostedCaps = getHostCapabilities({
      protocol: 'https:',
      hostname: '12345678-1234-1234-1234-1234567890ab-studio.demoso.example.com',
      port: '',
    });
    expect(hostedCaps).toEqual({
      isHostedStudio: true,
      studioAppId: '12345678-1234-1234-1234-1234567890ab',
      portalOrigin: 'https://demoso.example.com',
      allowMultiProject: false,
      allowDirectoryControls: false,
      allowSessionRestore: true,
    });
  });

  test('a host with accounts and shared pages disabled starts without probing either service', async () => {
    const { useAccountStoreConnection } = await import('@/hooks/useAccountStoreConnection');
    const { useAccountConsentRequest } = await import('@/hooks/useAccountConsentRequest');
    const { useReceivedPagesStore } = await import('@/components/chat/sharePages/received/receivedPagesStore');
    const { useWaitingAnswersStore } = await import('@/components/chat/sharePages/waitingAnswersStore');
    const disabled = document.createElement('meta');
    disabled.name = 'app-studio-disabled-services';
    disabled.content = 'accounts shared-pages';
    document.head.appendChild(disabled);
    const services = new Set([
      '/api/openchamber-account/status',
      '/api/openchamber/node/account-consent',
      '/api/openchamber/received-pages',
      '/api/openchamber/share-pages/waiting',
    ]);
    const paths: string[] = [];
    const request = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      paths.push(new URL(input instanceof Request ? input.url : String(input), location.href).pathname);
      return new Response(null, { status: 404 });
    });
    spies.push(request);
    function Probe() {
      useAccountStoreConnection();
      useAccountConsentRequest();
      return null;
    }
    try {
      await act(async () => root?.render(<I18nProvider><Probe /></I18nProvider>));
      await flushUi();
      expect(paths.filter((path) => services.has(path))).toEqual([]);
      expect(useReceivedPagesStore.getState().turnedOff).toBe(true);
      expect(useWaitingAnswersStore.getState().turnedOff).toBe(true);
    } finally {
      disabled.remove();
    }
  });

  test('only hosts that manage OpenChamber updates skip the polling timer', async () => {
    const { useUpdatePolling } = await import('@/hooks/useUpdatePolling');
    function Probe() {
      useUpdatePolling();
      return null;
    }
    const disabled = document.createElement('meta');
    disabled.name = 'app-studio-disabled-services';
    disabled.content = 'accounts update-polling shared-pages';
    document.head.appendChild(disabled);
    const schedule = spyOn(dom, 'setTimeout');
    spies.push(schedule);
    try {
      await act(async () => root?.render(<Probe />));
      expect(schedule).not.toHaveBeenCalled();
      disabled.content = 'accounts shared-pages';
      await act(async () => root?.render(<Probe key="self-managed" />));
      expect(schedule).toHaveBeenCalledTimes(1);
    } finally {
      disabled.remove();
    }
  });

  test('the host can suppress installation without recording a dismissal', async () => {
    const { usePwaInstallPrompt } = await import('@/hooks/usePwaInstallPrompt');
    const { toast } = await import('sonner');
    function Probe() {
      usePwaInstallPrompt(true);
      return null;
    }
    function requestInstall() {
      const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => {},
      });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    }
    const policy = document.createElement('meta');
    policy.name = 'app-studio-disabled-services';
    policy.content = 'accounts pwa-install-prompt update-polling';
    document.head.appendChild(policy);
    const before = toast.getHistory().length;
    try {
      await act(async () => root?.render(<I18nProvider><Probe /></I18nProvider>));
      await act(async () => {
        requestInstall();
        window.dispatchEvent(new Event('appinstalled'));
      });
      expect(toast.getHistory()).toHaveLength(before);
      expect(window.sessionStorage.getItem('pwa-install-toast-shown')).toBeNull();
      expect(localStorage.getItem('pwa-install-toast-dismissed')).toBeNull();

      policy.content = 'accounts update-polling';
      await act(async () => root?.render(<I18nProvider><Probe key="default" /></I18nProvider>));
      requestInstall();
      expect(toast.getHistory()).toHaveLength(before + 1);
    } finally {
      policy.remove();
      window.sessionStorage.removeItem('pwa-install-toast-shown');
    }
  });

  test('buildPortalNavigationUrl prefers cached portal origin and falls back to host stripping', () => {
    dom.happyDOM.setURL('http://12345678-1234-1234-1234-1234567890ab-studio.localhost/');
    setCachedPortalOrigin(null);
    expect(buildPortalNavigationUrl('/apps')).toBe('http://localhost/apps');

    setCachedPortalOrigin('http://localhost:5180/');
    expect(buildPortalNavigationUrl('/apps')).toBe('http://localhost:5180/apps');
    setCachedPortalOrigin(null);
  });

  test('useConsumeHostedInitialPrompt consumes initial_prompt once under StrictMode', async () => {
    const getAppSpy = spyOn(studioHostApi, 'getApp').mockResolvedValue(SAMPLE_APPS[1]);
    const consumeSpy = spyOn(studioHostApi, 'consumeInitialPrompt').mockResolvedValue({
      ...SAMPLE_APPS[1],
      initial_prompt_consumed: true,
    });
    const createReqSpy = spyOn(
      useAppStudioStore.getState(),
      'createRequirementFromMessage',
    ).mockResolvedValue(null);
    spies.push(getAppSpy, consumeSpy, createReqSpy);

    const Probe: React.FC = () => {
      useConsumeHostedInitialPrompt('app-2', { id: 'proj-1', path: '/workspace' });
      return <div data-probe="ok" />;
    };

    await act(async () => {
      root?.render(
        <React.StrictMode>
          <Probe />
        </React.StrictMode>,
      );
    });
    await flushUi();

    expect(consumeSpy).toHaveBeenCalledTimes(1);
    expect(consumeSpy).toHaveBeenCalledWith('app-2');
    expect(createReqSpy).toHaveBeenCalledWith({
      projectId: 'proj-1',
      projectDirectory: '/workspace',
      firstMessage: 'Track invoices',
    });
    expect(useInputStore.getState().pendingInputText).toBeNull();
    expect(useInputStore.getState().pendingDraftSubmit).toEqual({
      draftId: useSessionUIStore.getState().newSessionDraft.draftId,
      text: 'Track invoices',
    });
    useInputStore.setState({ pendingDraftSubmit: null });
  });

  test('usePreviewIframeNavigation mints preview ticket under StrictMode without unticketed flash', async () => {
    const mintSpy = spyOn(studioHostApi, 'mintTicket').mockResolvedValue({
      ticket: 'preview-ticket-xyz',
      redirect_url: 'https://app-2-preview.example.com/api/v1/gateway/redeem?ticket=preview-ticket-xyz',
    });
    spies.push(mintSpy);

    const observedSrcs: string[] = [];
    const Probe: React.FC = () => {
      const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
      const { frameSrc } = usePreviewIframeNavigation({
        enabled: true,
        workspaceKey: 'ws-1',
        previewReloadNonce: 0,
        previewPath: '/orders',
        iframeRef,
        previewOrigin: 'https://app-2-preview.example.com',
        studioAppId: 'app-2',
      });
      observedSrcs.push(frameSrc);
      return <div data-frame-src={frameSrc} />;
    };

    await act(async () => {
      root?.render(
        <React.StrictMode>
          <Probe />
        </React.StrictMode>,
      );
    });
    await flushUi();

    expect(mintSpy).toHaveBeenCalledWith('app-2', 'preview');
    expect(observedSrcs).not.toContain('https://app-2-preview.example.com/orders');
    expect(container?.querySelector('[data-frame-src]')?.getAttribute('data-frame-src')).toBe(
      'https://app-2-preview.example.com/api/v1/gateway/redeem?ticket=preview-ticket-xyz&next=%2Forders',
    );
  });

  describe('preview tickets', () => {
    const origin = 'https://app-2-preview.example.com';
    const issued = (ticket: string) => ({ ticket, redirect_url: origin + '/api/v1/gateway/redeem?ticket=' + ticket });
    const redeemed = (ticket: string, path = '/orders') => issued(ticket).redirect_url + '&next=' + encodeURIComponent(path);

    function observeNavigation() {
      const sources: string[] = [];
      type Options = { enabled?: boolean; workspaceKey?: string; reload?: number; path?: string };
      function Probe({ enabled = true, workspaceKey = 'a', reload = 0, path = '/orders' }: Options) {
        const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
        const { frameSrc } = usePreviewIframeNavigation({
          enabled, workspaceKey, previewPath: path, previewReloadNonce: reload,
          previewOrigin: origin, studioAppId: 'app-2', iframeRef,
        });
        sources.push(frameSrc);
        return null;
      }

      async function render(props: Options = {}) {
        await act(async () => { root?.render(<Probe {...props} />); });
        await flushUi();
        return sources.at(-1);
      }

      const mint = spyOn(studioHostApi, 'mintTicket');
      spies.push(mint);
      return { mint, render, sources };
    }

    test('rechecks ownership without assuming the previous ticket set a cookie', async () => {
      const { mint, render, sources } = observeNavigation();
      mint.mockResolvedValueOnce(issued('first')).mockResolvedValueOnce(issued('second'));
      expect(await render()).toBe(redeemed('first'));
      sources.length = 0;
      await render({ enabled: false });
      expect(await render()).toBe(redeemed('second'));
      expect(mint).toHaveBeenCalledTimes(2);
      expect([...new Set(sources)]).toEqual(['about:blank', redeemed('second')]);
    });

    test('keeps the frame blank after a failed mint until retry', async () => {
      const { mint, render, sources } = observeNavigation();
      mint.mockRejectedValueOnce(new Error('Ticket service unavailable')).mockResolvedValueOnce(issued('fresh'));
      expect(await render()).toBe('about:blank');
      expect(await render({ reload: 1 })).toBe(redeemed('fresh'));
      expect([...new Set(sources)]).toEqual(['about:blank', redeemed('fresh')]);
    });

    test('rejects a late ticket when returning to a previous workspace', async () => {
      const { mint, render, sources } = observeNavigation();
      let completeSecond!: (value: ReturnType<typeof issued>) => void;
      const pending = new Promise<ReturnType<typeof issued>>((resolve) => { completeSecond = resolve; });
      mint.mockResolvedValueOnce(issued('original')).mockImplementationOnce(() => pending).mockResolvedValueOnce(issued('replacement'));
      expect(await render()).toBe(redeemed('original'));
      sources.length = 0;
      expect(await render({ workspaceKey: 'b' })).toBe('about:blank');
      expect(await render()).toBe(redeemed('replacement'));
      await act(async () => { completeSecond(issued('stale')); });
      await flushUi();
      expect(sources.at(-1)).toBe(redeemed('replacement'));
      expect([...new Set(sources)]).toEqual(['about:blank', redeemed('replacement')]);
    });

    test('a route change before the frame loads also needs its own ticket', async () => {
      const { mint, render, sources } = observeNavigation();
      mint.mockResolvedValueOnce(issued('first')).mockResolvedValueOnce(issued('second'));
      expect(await render()).toBe(redeemed('first'));
      expect(await render({ path: '/items?new=1' })).toBe(redeemed('second', '/items?new=1'));
      expect(sources).not.toContain(origin + '/items?new=1');
    });
  });

  test('the titlebar and sidebar share pending reads, hide stale admin links and retry failed loads', async () => {
    const [first, second] = SAMPLE_APPS;
    let available = false;
    useHostedNewViewStore.setState({ hostedAppInfo: null });
    const paths: string[] = [];
    const request = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
      paths.push(path);
      if (path.endsWith('/app-1')) return Response.json({ ...first, owner_is_superuser: true });
      if (available && path.endsWith('/app-2')) return Response.json(second);
      return new Response(null, { status: 503 });
    });
    spies.push(request);
    const show = async (appId: string) => {
      await act(async () => {
        root?.render(
          <React.StrictMode>
            <I18nProvider>
              <HostedStudioTitlebarControls appId={appId} />
              <HostedAppSwitcher appId={appId} />
              <HostedSidebarFooterNav appId={appId} />
            </I18nProvider>
          </React.StrictMode>,
        );
      });
      await flushUi();
    };
    await show(first.id);
    expect(container?.querySelector('[data-hosted-footer-admin]')).toBeTruthy();
    expect(container?.querySelector('[data-hosted-app-switcher-trigger]')?.textContent).toContain(first.name);
    await show(second.id);
    expect(Boolean(container?.querySelector('[data-hosted-footer-admin]'))).toBe(false);
    expect(container?.querySelector('[data-hosted-app-switcher-trigger]')?.textContent).not.toContain(first.name);
    expect(container?.querySelector('[data-hosted-footer-apps]')).toBeTruthy();
    await act(async () => { root?.render(null); });
    available = true;
    await show(second.id);
    expect(container?.querySelector('[data-hosted-app-switcher-trigger]')?.textContent).toContain(second.name);
    expect(paths.filter((path) => path.startsWith('/api/platform/v1/apps/'))).toEqual([
      '/api/platform/v1/apps/app-1',
      '/api/platform/v1/apps/app-2',
      '/api/platform/v1/apps/app-2',
    ]);
  });

  test('HostedAppSwitcher keeps dropdown to apps only while HostedSidebarFooterNav renders All apps and 配置 at bottom', async () => {
    useHostedNewViewStore.setState({ hostedNewOpen: false, hostedAppInfo: null });
    const getAppSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({
      ...SAMPLE_APPS[0],
      id: 'app-1',
      name: 'Invoice Tracker',
      portal_origin: 'http://192.0.2.10.example.test',
      owner_is_superuser: true,
      switcher_apps: [
        { id: 'app-1', slug: 'invoice-tracker', name: 'Invoice Tracker' },
        { id: 'app-2', slug: 'crm-board', name: 'CRM Board' },
      ],
    }));
    spies.push(getAppSpy);

    await act(async () => {
      root?.render(
        <I18nProvider>
          <HostedAppSwitcher appId="app-1" />
          <HostedSidebarFooterNav appId="app-1" />
        </I18nProvider>,
      );
    });
    await flushUi();

    const newNavBtn = container?.querySelector<HTMLButtonElement>('[data-hosted-new-nav="true"]');
    expect(newNavBtn?.textContent).toContain('New');
    await act(async () => {
      newNavBtn?.click();
    });
    expect(useHostedNewViewStore.getState().hostedNewOpen).toBe(true);

    const trigger = container?.querySelector<HTMLButtonElement>(
      '[data-hosted-app-switcher-trigger="true"]',
    );
    expect(trigger?.textContent).toContain('Invoice Tracker');

    await act(async () => {
      trigger?.click();
    });
    await flushUi();

    const menu = container?.querySelector('[data-hosted-app-switcher-menu="true"]');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).toContain('CRM Board');
    const crmLink = Array.from(menu?.querySelectorAll('a') ?? []).find((a) =>
      a.textContent?.includes('CRM Board'),
    );
    expect(crmLink?.getAttribute('href')).toBe('http://192.0.2.10.example.test/wake/app-2');

    const footerApps = container?.querySelector<HTMLAnchorElement>('[data-hosted-footer-apps="true"]');
    const footerAdmin = container?.querySelector<HTMLAnchorElement>('[data-hosted-footer-admin="true"]');
    expect(footerApps?.textContent).toContain('All apps');
    expect(footerApps?.getAttribute('href')).toBe('http://192.0.2.10.example.test/apps');
    expect(footerAdmin?.textContent).toContain('配置');
    expect(footerAdmin?.getAttribute('href')).toBe('http://192.0.2.10.example.test/admin');
  });

  test('the titlebar lists projects, labels portal links and omits admin access for a regular user', async () => {
    setCachedPortalOrigin('https://portal.example.com');
    const app = { ...SAMPLE_APPS[0], switcher_apps: SAMPLE_APPS };
    useHostedNewViewStore.setState({ hostedAppInfo: app });
    spies.push(spyOn(studioHostApi, 'getApp').mockResolvedValue(app));
    await act(async () => {
      root?.render(<I18nProvider><HostedStudioTitlebarControls appId={app.id} /></I18nProvider>);
    });
    const trigger = container?.querySelector<HTMLButtonElement>('[data-hosted-titlebar-switcher-trigger]');
    expect(trigger?.textContent).toContain(app.name);
    await act(async () => {
      trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
      trigger?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      trigger?.click();
    });
    const menu = document.querySelector('[data-hosted-titlebar-switcher-menu]');
    expect(shortcutRegistry.isSuspended()).toBe(true);
    expect(menu?.querySelector('[aria-current="page"]')?.textContent).toContain(app.name);
    expect(menu?.querySelector('[role="menuitem"]')?.textContent).toContain('Invoice Tracker');
    expect(menu?.querySelector('a[href="https://portal.example.com/wake/app-2"]')?.textContent).toContain('Invoice Tracker');
    expect(menu?.querySelector('[data-hosted-menu-new]')?.textContent).toBe('New project');
    expect(menu?.querySelector('[data-hosted-menu-apps]')?.textContent).toBe('All apps');
    expect(menu?.querySelector('[data-hosted-menu-admin]')).toBeNull();
    await act(async () => {
      menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(shortcutRegistry.isSuspended()).toBe(false);
  });

  test('Studio history searches beyond the ten recent sessions and clears the filter on close', async () => {
    const previousSessions = useGlobalSessionsStore.getState();
    const previousProjects = useProjectsStore.getState();
    const sessions = Array.from({ length: 13 }, (_, index) => ({
      id: 'ses_' + index,
      title: index === 12 ? 'Review inventory' : index === 11 ? 'Coupon rules' : 'Order ' + index,
      parentID: index === 12 ? 'ses_1' : undefined,
      directory: '/workspace', projectID: 'project', cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 20 - index, updated: 20 - index },
    }));
    const open = async (value: boolean) => act(async () => useUIStore.getState().setSessionDropdownOpen(value));
    try {
      useProjectsStore.setState({ projects: [{ id: 'project', path: '/workspace' }] });
      useGlobalSessionsStore.getState().applySnapshot(sessions, []);
      useGlobalSessionsStore.setState({ loadSessions: async () => ({ activeSessions: sessions, archivedSessions: [] }) });
      await act(async () => {
        root?.render(
          <I18nProvider>
            <SessionSwitcherDropdown variant="studio"><button type="button">History</button></SessionSwitcherDropdown>
          </I18nProvider>,
        );
      });
      await open(true);
      const results = () => document.querySelectorAll('[data-switcher-item-id]');
      expect(results().length).toBe(10);
      expect(document.querySelector('[cmdk-list]')?.textContent).not.toContain('Coupon rules');
      const input = document.querySelector<HTMLInputElement>('[cmdk-input]');
      const search = async (text: string) => act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
        input?.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await search('COUPON');
      expect(results().length).toBe(1);
      expect(results()[0]?.textContent).toContain('Coupon rules');
      await search('inventory');
      expect(results().length).toBe(1);
      expect(results()[0]?.getAttribute('data-switcher-item-id')).toBe('ses_12');
      await open(false);
      await open(true);
      expect(results().length).toBe(10);
    } finally {
      await open(false);
      useGlobalSessionsStore.setState(previousSessions, true);
      useProjectsStore.setState(previousProjects, true);
    }
  });

  test('HostedNewView project picker switches between existing projects and New Project creation', async () => {
    setCachedPortalOrigin('http://192.0.2.10.example.test');
    useHostedNewViewStore.setState({
      hostedNewOpen: true,
      hostedAppInfo: {
        ...SAMPLE_APPS[0],
        id: 'app-1',
        name: 'Invoice Tracker',
        portal_origin: 'http://192.0.2.10.example.test',
        owner_is_superuser: true,
        switcher_apps: [
          { id: 'app-1', slug: 'invoice-tracker', name: 'Invoice Tracker' },
          { id: 'app-2', slug: 'crm-board', name: 'CRM Board' },
        ],
      },
    });
    const siblingSpy = spyOn(studioHostApi, 'createSiblingApp').mockResolvedValue({
      ...SAMPLE_APPS[1],
      id: 'app-3',
      name: 'Landing Page',
    });
    const queueSpy = spyOn(studioHostApi, 'queueSiblingAppPrompt').mockResolvedValue({
      ...SAMPLE_APPS[1],
      id: 'app-2',
      name: 'CRM Board',
    });
    spies.push(siblingSpy, queueSpy);

    const navigatedUrls: string[] = [];
    await act(async () => {
      root?.render(
        <I18nProvider>
          <HostedNewView
            appId="app-1"
            onNavigateToUrl={(url) => {
              navigatedUrls.push(url);
            }}
          />
        </I18nProvider>,
      );
    });
    await flushUi();

    const pickerTrigger = container?.querySelector<HTMLButtonElement>(
      '[data-hosted-project-picker-trigger="true"]',
    );
    expect(pickerTrigger?.textContent).toContain('Invoice Tracker');

    await act(async () => {
      pickerTrigger?.click();
    });
    await flushUi();
    const crmOption = container?.querySelector<HTMLButtonElement>(
      '[data-hosted-project-option="app-2"]',
    );
    await act(async () => {
      crmOption?.click();
    });
    await flushUi();

    const promptInput = container?.querySelector<HTMLTextAreaElement>(
      '[data-hosted-new-prompt-input="true"]',
    );
    await act(async () => {
      if (promptInput) setTextareaValue(promptInput, 'Add CSV export');
    });
    await act(async () => {
      promptInput?.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushUi();

    expect(queueSpy).toHaveBeenCalledWith('app-1', 'app-2', {
      initial_prompt: 'Add CSV export',
    });
    expect(navigatedUrls).toEqual(['http://192.0.2.10.example.test/wake/app-2']);

    await act(async () => {
      pickerTrigger?.click();
    });
    await flushUi();
    const newProjOption = container?.querySelector<HTMLButtonElement>(
      '[data-hosted-project-option="__new__"]',
    );
    await act(async () => {
      newProjOption?.click();
    });
    await flushUi();
    await act(async () => {
      if (promptInput) setTextareaValue(promptInput, 'Build a landing page');
    });
    await act(async () => {
      promptInput?.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushUi();

    expect(siblingSpy).toHaveBeenCalledWith('app-1', {
      initial_prompt: 'Build a landing page',
    });
    expect(navigatedUrls).toEqual([
      'http://192.0.2.10.example.test/wake/app-2',
      'http://192.0.2.10.example.test/wake/app-3',
    ]);
    useHostedNewViewStore.setState({ hostedNewOpen: false, hostedAppInfo: null });
  });

  test('Studio keeps chat mounted while switching between the desktop split and phone stage views', async () => {
    const childStores = new ChildStoreManager();
    const runtimeKey = 'app-studio-split-test';
    const sdk = OpenCode.make({
      baseUrl: 'https://portal.example.com',
      fetch: async () => new Response('{}', { status: 200 }),
    });
    const syncRuntime = {
      childStores,
      runtimeKey,
      sdk,
      messageLoader: new SessionMessageLoader(childStores, {
        sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) },
        runtimeKey,
      }),
      currentDirectory: { get: () => '/workspace/app', subscribe: () => () => {} },
    };

    dom.happyDOM.setURL('https://portal.example.com/');
    useUIStore.getState().setSidebarOpen(false);
    useAppStudioStore.setState({ activeSliceId: null });
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: '/workspace/app',
      newSessionDraft: {
        draftId: 1,
        open: true,
        directoryOverride: null,
        parentID: null,
        initialPrompt: '',
        target: 'project',
      },
    });

    await act(async () => {
      root?.render(
        <I18nProvider>
          <SyncRuntimeContext.Provider value={syncRuntime}>
            <AppStudioMainSplit>
              <div data-test-chat="true">Welcome composer</div>
            </AppStudioMainSplit>
          </SyncRuntimeContext.Provider>
        </I18nProvider>,
      );
    });
    await flushUi();

    expect(
      container
        ?.querySelector('[data-app-studio-stage-shell="true"]')
        ?.getAttribute('data-app-studio-stage-hidden'),
    ).toBe('true');
    expect(container?.querySelector('[data-app-studio-resizer="true"]')).toBeNull();
    expect(useUIStore.getState().isSidebarOpen).toBe(true);

    await act(async () => {
      notifyAppStudioComposerSubmitted();
    });
    await flushUi();

    expect(
      container
        ?.querySelector('[data-app-studio-stage-shell="true"]')
        ?.getAttribute('data-app-studio-stage-hidden'),
    ).toBeNull();
    expect(container?.querySelector('[data-app-studio-resizer="true"]')).not.toBeNull();
    expect(useUIStore.getState().isSidebarOpen).toBe(false);

    // Hosted Studio subdomain always shows chat + stage immediately without opening the sidebar
    dom.happyDOM.setURL('https://12345678-1234-1234-1234-1234567890ab-studio.home.example.test/');
    useUIStore.getState().setSidebarOpen(false);
    await act(async () => {
      root?.render(
        <I18nProvider>
          <SyncRuntimeContext.Provider value={syncRuntime}>
            <AppStudioMainSplit key="hosted">
              <div data-test-chat="true">Hosted chat</div>
            </AppStudioMainSplit>
          </SyncRuntimeContext.Provider>
        </I18nProvider>,
      );
    });
    await flushUi();

    expect(
      container
        ?.querySelector('[data-app-studio-stage-shell="true"]')
        ?.getAttribute('data-app-studio-stage-hidden'),
    ).toBeNull();
    expect(container?.querySelector('[data-app-studio-resizer="true"]')).not.toBeNull();
    expect(useUIStore.getState().isSidebarOpen).toBe(false);

    const { HostedMobileStudio } = await import('@/apps/HostedMobileStudio');
    useAppStudioStore.setState({ activeSliceId: null, activeStageTab: 'preview' });
    await act(async () => {
      root?.render(
        <I18nProvider>
          <SyncRuntimeContext.Provider value={syncRuntime}>
            <HostedMobileStudio appId="12345678-1234-1234-1234-1234567890ab">
              <input data-test-chat="" defaultValue="Draft" />
            </HostedMobileStudio>
          </SyncRuntimeContext.Provider>
        </I18nProvider>,
      );
    });
    const open = container!.querySelector<HTMLButtonElement>('[data-studio-mobile-open]')!;
    const drawer = container!.querySelector<HTMLElement>('#studio-stage')!;
    expect(open).not.toBeNull();
    expect(open.getAttribute('aria-expanded')).toBe('false');
    expect(container!.querySelector('[role="tablist"], [data-app-studio-stage]')).toBeNull();
    const draft = container!.querySelector<HTMLInputElement>('[data-test-chat]')!;
    draft.value = 'Unsent edits';
    await act(async () => open.click());
    await flushUi();
    expect(open.getAttribute('aria-expanded')).toBe('true');
    expect(draft.closest('[inert]')).not.toBeNull();
    expect(drawer.getAttribute('role')).toBe('dialog');
    const tabs = Array.from(drawer.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((tab) => tab.closest('[data-sortable-tab-id]')?.getAttribute('data-sortable-tab-id')))
      .toEqual(['preview', 'spec', 'insights', 'data-backend']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(container?.querySelector('[data-app-studio-stage]')).not.toBeNull();
    expect(container?.querySelector('[data-preview-more-trigger], [data-stage-tab]')).toBeNull();
    const { useAppStudioStageStore } = await import('@/stores/useAppStudioStageStore');
    await act(async () => useAppStudioStageStore.getState().openCodeDrawer({ mode: 'file', filePath: 'src/app.ts' }));
    await flushUi();
    expect(container?.querySelector('[data-code-drawer-mode="file"]')).not.toBeNull();
    expect(container?.querySelector('[data-code-drawer-tab]')).toBeNull();
    await act(async () => container!.querySelector<HTMLButtonElement>('[data-code-drawer-close]')!.click());
    await act(async () => {
      tabs[0].focus();
      tabs[0].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(document.activeElement).toBe(tabs[1]);
    expect(useAppStudioStore.getState().activeStageTab).toBe('spec');
    await act(async () => drawer.querySelector<HTMLButtonElement>('[data-studio-mobile-close]')!.click());
    expect(open.getAttribute('aria-expanded')).toBe('false');
    expect(drawer.querySelector('[data-app-studio-stage]')).toBeNull();
    expect(draft.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(open);
    await act(async () => open.click());
    expect(drawer.querySelector('[data-sortable-tab-id="spec"] [role="tab"]')?.getAttribute('aria-selected')).toBe('true');
    await act(async () => { drawer.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(open.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(open);
    expect(container?.querySelector<HTMLInputElement>('[data-test-chat]')?.value).toBe('Unsent edits');
    dom.happyDOM.setURL('https://portal.example.com/');
    childStores.disposeAll();
  });

  test('usePreviewIframeNavigation appends __oc_ws for registered worktree targets and resets to default when leaving', async () => {
    const { useAppStudioStageStore } = await import('@/stores/useAppStudioStageStore');
    const prevTargets = useAppStudioStageStore.getState().previewTargets;
    const mintSpy = spyOn(studioHostApi, 'mintTicket').mockResolvedValue({
      ticket: 'wt-ticket-1',
      redirect_url: 'https://app-2-preview.example.com/api/v1/gateway/redeem?ticket=wt-ticket-1',
    });
    spies.push(mintSpy);

    const Probe: React.FC<{ workspaceKey: string }> = ({ workspaceKey }) => {
      const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
      const { frameSrc } = usePreviewIframeNavigation({
        enabled: true,
        workspaceKey,
        previewReloadNonce: 0,
        previewPath: '/admin',
        iframeRef,
        previewOrigin: 'https://app-2-preview.example.com',
        studioAppId: 'app-2',
      });
      return <div data-frame-src={frameSrc} />;
    };

    try {
      useAppStudioStageStore.setState({
        previewTargets: [
          { workspaceKey: 'slice-1-abc', host: '127.0.0.1', port: 41234, protocol: 'http' },
        ],
      });

      await act(async () => {
        root?.render(<Probe workspaceKey="slice-1-abc" />);
      });
      await flushUi();
      expect(container?.querySelector('[data-frame-src]')?.getAttribute('data-frame-src')).toBe(
        'https://app-2-preview.example.com/api/v1/gateway/redeem?ticket=wt-ticket-1&next=%2Fadmin%3F__oc_ws%3Dslice-1-abc',
      );

      await act(async () => {
        root?.render(<Probe key="fresh-root" workspaceKey="root-app" />);
      });
      await flushUi();
      expect(container?.querySelector('[data-frame-src]')?.getAttribute('data-frame-src')).toBe(
        'https://app-2-preview.example.com/api/v1/gateway/redeem?ticket=wt-ticket-1&next=%2Fadmin%3F__oc_ws%3Ddefault',
      );
    } finally {
      useAppStudioStageStore.setState({ previewTargets: prevTargets });
    }
  });

  test('hosted mobile web opens a project draft and hands off a pending brief with the drawer closed', async () => {
    const { useMobileSessionSync } = await import('@/apps/useMobileSessionSync');
    const { useAutoOpenDraft } = await import('@/components/chat/column/useChatColumnSelection');
    const prevSessions = useGlobalSessionsStore.getState();
    const prevProjects = useProjectsStore.getState();
    const prevUi = useSessionUIStore.getState();
    const Probe = ({ native }: { native: boolean }) => {
      const appId = useMobileSessionSync(native);
      useAutoOpenDraft({ autoOpenDraft: true, liveSessionId: null, draftOpen: false });
      return <div data-mobile-studio={appId ?? undefined} />;
    };
    let reads = 0;
    const opened: Array<string | null> = [];
    const id = '12345678-1234-4234-9234-123456789012';
    const app = { ...SAMPLE_APPS[1], id };
    const consumed = { ...app, initial_prompt_consumed: true };
    const getApp = spyOn(studioHostApi, 'getApp').mockResolvedValue(app);
    const consume = spyOn(studioHostApi, 'consumeInitialPrompt').mockResolvedValue(consumed);
    const intake = spyOn(useAppStudioStore.getState(), 'createRequirementFromMessage').mockResolvedValue(null);
    const prevInput = useInputStore.getState();
    const mobile = document.createElement('meta');
    mobile.name = 'app-studio-mobile';
    mobile.content = '1';
    document.head.append(mobile);
    spies.push(getApp, consume, intake);
    try {
      useProjectsStore.setState({ projects: [{ id: 'repo', path: '/workspace' }], activeProjectId: 'repo' });
      useSessionUIStore.setState({
        currentSessionId: null,
        newSessionDraft: { ...prevUi.newSessionDraft, open: false },
        openNewSessionDraft: (options) => {
          if (options?.automatic) opened.push(options.directoryOverride ?? null);
        },
      });
      useGlobalSessionsStore.setState({
        hasLoaded: false, status: 'idle', activeSessions: [], authoritativeSessions: null,
        loadSessions: async () => {
          reads += 1;
          useGlobalSessionsStore.setState({ hasLoaded: true, status: 'ready', authoritativeSessions: [] });
          return { activeSessions: [], archivedSessions: [] };
        },
      });
      dom.happyDOM.setURL('https://portal.example.com/');
      await act(async () => { root?.render(<Probe key="ordinary" native={false} />); });
      expect(opened).toEqual([null]);
      expect(container?.querySelector('[data-mobile-studio]')).toBeNull();
      opened.length = 0;
      dom.happyDOM.setURL('https://' + id + '-studio.home.example.test/mobile.html');
      await act(async () => { root?.render(<Probe key="native" native />); });
      expect(reads).toBe(0);
      expect(opened).toEqual([]);
      expect(getApp).not.toHaveBeenCalled();
      expect(container?.querySelector('[data-mobile-studio]')).toBeNull();
      useProjectsStore.setState({ projects: [], activeProjectId: null, hasServerSnapshot: true });
      await act(async () => { root?.render(<Probe key="hosted" native={false} />); });
      await flushUi();
      expect(reads).toBe(1);
      expect(container?.querySelector('[data-mobile-studio]')?.getAttribute('data-mobile-studio')).toBe(id);
      expect(opened).toEqual([]);
      expect(getApp).not.toHaveBeenCalled();
      await act(async () => {
        useProjectsStore.setState({ projects: [{ id: 'repo', path: '/workspace' }], activeProjectId: 'repo' });
      });
      await flushUi();
      expect(opened).toEqual(['/workspace']);
      expect(consume).toHaveBeenCalledWith(id);
      expect(intake).toHaveBeenCalledWith({
        projectId: 'repo', projectDirectory: '/workspace', firstMessage: app.initial_prompt,
      });
      getApp.mockResolvedValue(consumed);
      mobile.remove();
      await act(async () => { root?.render(<Probe key="reopen" native={false} />); });
      await flushUi();
      expect(consume).toHaveBeenCalledTimes(1);
      expect(intake).toHaveBeenCalledTimes(1);
      expect(container?.querySelector('[data-mobile-studio]')).toBeNull();
    } finally {
      mobile.remove();
      await act(async () => { root?.render(null); });
      dom.happyDOM.setURL('https://portal.example.com/');
      useGlobalSessionsStore.setState(prevSessions, true);
      useProjectsStore.setState(prevProjects, true);
      useSessionUIStore.setState(prevUi, true);
      useInputStore.setState(prevInput, true);
    }
  });

  test('a hosted chat uses the saved second root when the list renders before launch restore completes', async () => {
    const { useAutoOpenDraft } = await import('@/components/chat/column/useChatColumnSelection');
    const { getRuntimeKey } = await import('@/lib/runtime-switch');
    const { clearLastActiveSession, persistLastActiveSession, readLastActiveSession } = await import('@/sync/last-session-cache');
    const { beginLastSessionRestore } = await import('@/sync/last-session-restore');
    const prevSessions = useGlobalSessionsStore.getState();
    const prevProjects = useProjectsStore.getState();
    const prevUi = useSessionUIStore.getState();
    const sessions = ['ses_first', 'ses_last'].map((id, index) => ({
      id, projectID: 'repo', directory: '/workspace', title: id, cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 2 - index, updated: 2 - index },
    }));
    const Probe = () => {
      const id = useSessionUIStore((s) => s.currentSessionId);
      useAutoOpenDraft({ autoOpenDraft: true, liveSessionId: id, draftOpen: false });
      return null;
    };
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    dom.happyDOM.setURL('https://12345678-1234-4234-9234-123456789012-studio.home.example.test/');
    const key = getRuntimeKey();
    try {
      persistLastActiveSession(key, { sessionId: 'ses_last', directory: '/workspace' });
      useProjectsStore.setState({ projects: [{ id: 'repo', path: '/workspace' }], activeProjectId: 'repo' });
      useSessionUIStore.setState({
        currentSessionId: null,
        newSessionDraft: { ...prevUi.newSessionDraft, open: false },
        setCurrentSession: (id, dir) => {
          useSessionUIStore.setState({ currentSessionId: id, currentSessionDirectory: dir ?? null });
          if (id) persistLastActiveSession(key, { sessionId: id, directory: dir ?? null });
        },
      });
      useGlobalSessionsStore.setState({
        hasLoaded: false, status: 'loading', activeSessions: [],
        loadSessions: async () => {
          await pending;
          return { activeSessions: sessions, archivedSessions: [] };
        },
      });
      const restore = beginLastSessionRestore({ selectNow: true, refresh: false })();
      await act(async () => { root?.render(<Probe />); });
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
      await act(async () => {
        useGlobalSessionsStore.setState({ hasLoaded: true, status: 'error', activeSessions: sessions.slice(0, 1) });
      });
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
      await act(async () => {
        useGlobalSessionsStore.setState({ hasLoaded: true, status: 'ready', activeSessions: sessions });
      });
      release();
      await restore;
      expect(useSessionUIStore.getState().currentSessionId).toBe('ses_last');
      expect(readLastActiveSession(key)?.sessionId).toBe('ses_last');
    } finally {
      release();
      await act(async () => { root?.render(null); });
      clearLastActiveSession(key);
      dom.happyDOM.setURL('https://portal.example.com/');
      useGlobalSessionsStore.setState(prevSessions, true);
      useProjectsStore.setState(prevProjects, true);
      useSessionUIStore.setState(prevUi, true);
    }
  });

  test('useAutoOpenDraft relocates a Hosted Studio session from a deleted slice worktree to the app root instead of leaving a blank pane', async () => {
    const { useAutoOpenDraft } = await import('@/components/chat/column/useChatColumnSelection');
    const { opencodeClient } = await import('@/lib/opencode/client');
    const prevSessions = useGlobalSessionsStore.getState();
    const prevProjects = useProjectsStore.getState();
    const prevUi = useSessionUIStore.getState();

    const deletedWorktree = '/var/lib/demoso-state/fda/worktrees/app/slice-28fa3228';
    const appRoot = '/workspace/app';
    const mergedSession = {
      id: 'ses_merged_1',
      projectID: 'proj-1',
      title: '极简公告板应用',
      directory: deletedWorktree,
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 100, updated: 200 },
    };

    const availSpy = spyOn(opencodeClient, 'getDirectoryAvailability').mockImplementation(async (dir: string) =>
      dir === deletedWorktree ? 'missing' : dir === appRoot ? 'available' : 'unknown',
    );
    const moveSpy = spyOn(opencodeClient, 'moveSession').mockResolvedValue(undefined);
    const setCurrentSpy = spyOn(useSessionUIStore.getState(), 'setCurrentSession').mockImplementation(
      (id, dir) => {
        useSessionUIStore.setState({
          currentSessionId: id,
          currentSessionDirectory: dir ?? null,
        });
      },
    );
    spies.push(availSpy, moveSpy, setCurrentSpy);

    const Probe: React.FC = () => {
      const currentSessionId = useSessionUIStore((s) => s.currentSessionId);
      const draftOpen = useSessionUIStore((s) => s.newSessionDraft.open);
      useAutoOpenDraft({ autoOpenDraft: true, liveSessionId: currentSessionId, draftOpen });
      return <div data-selected-session={currentSessionId ?? ''} />;
    };

    try {
      dom.happyDOM.setURL('https://12345678-1234-4234-9234-123456789012-studio.home.example.test/');
      useProjectsStore.setState({
        projects: [{ id: 'proj-1', path: appRoot, label: 'App' }],
        activeProjectId: 'proj-1',
        hasServerSnapshot: true,
        serverSnapshotFailed: false,
      });
      useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionDirectory: null,
        availableWorktreesByProject: new Map(),
        newSessionDraft: {
          draftId: 1,
          open: false,
          directoryOverride: null,
          parentID: null,
          initialPrompt: '',
          target: 'project',
        },
      });
      useGlobalSessionsStore.getState().applySnapshot([mergedSession], [], 'ready');
      useGlobalSessionsStore.setState({ hasLoaded: true });

      await act(async () => {
        root?.render(<Probe />);
      });
      await flushUi();

      expect(moveSpy).toHaveBeenCalledTimes(1);
      expect(moveSpy.mock.calls[0]).toEqual([
        'ses_merged_1',
        appRoot,
        { fromDirectory: deletedWorktree },
      ]);
      expect(useSessionUIStore.getState().currentSessionId).toBe('ses_merged_1');
      expect(useSessionUIStore.getState().currentSessionDirectory).toBe(appRoot);
    } finally {
      dom.happyDOM.setURL('https://portal.example.com/');
      useGlobalSessionsStore.setState(prevSessions, true);
      useProjectsStore.setState(prevProjects, true);
      useSessionUIStore.setState(prevUi, true);
    }
  });
});
