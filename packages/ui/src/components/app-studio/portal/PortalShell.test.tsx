import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'https://portal.example.com/new' });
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
const {
  buildPortalNavigationUrl,
  platformApi,
  setCachedPortalOrigin,
} = await import('@/lib/app-studio/platformApi');
const { isPlatformPortalPath } = await import('./renderPlatformPortal');
const { useConsumeHostedInitialPrompt } = await import('@/hooks/usePlatformPortal');
const { usePreviewIframeNavigation } = await import('@/hooks/useAppStudioPreviewBridge');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const { PortalShell } = await import('./PortalShell');
const { HostedAppSwitcher, HostedSidebarFooterNav } = await import('./HostedAppSwitcher');
const { HostedNewView } = await import('./HostedNewView');
const { useHostedNewViewStore } = await import('./hostedNewViewState');
const { AppStudioMainSplit } = await import('@/components/app-studio/AppStudioMainSplit');
const { notifyAppStudioComposerSubmitted } = await import(
  '@/components/app-studio/host/composerSubmitHooks'
);
const { useUIStore } = await import('@/stores/useUIStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { OpenCode } = await import('@opencode/client');

const SAMPLE_USER = {
  id: 'user-1',
  email: 'founder@example.com',
  full_name: 'Ada Lovelace',
  is_active: true,
  is_superuser: false,
};

const SAMPLE_CREDITS = {
  monthly_spend_usd: 1.8,
  monthly_budget_usd: 25,
  renews_at: '2026-06-01T00:00:00Z',
  daily_spend_usd: 0.4,
  daily_limit_usd: 5,
};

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
    created_at: '2026-05-03T10:00:00Z',
    updated_at: '2026-05-04T10:00:00Z',
  },
];

let container: HTMLDivElement | null = null;
let root: Root | null = null;
const spies: Array<{ mockRestore: () => void }> = [];
let createAppSpy: ReturnType<typeof spyOn>;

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
  el.dispatchEvent(new dom.Event('input', { bubbles: true }));
  el.dispatchEvent(new dom.Event('change', { bubbles: true }));
}

beforeEach(() => {
  useHostedNewViewStore.setState(useHostedNewViewStore.getInitialState());
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  dom.happyDOM.setURL('https://portal.example.com/new');

  createAppSpy = spyOn(platformApi, 'createApp').mockResolvedValue(SAMPLE_APPS[1]);
  spies.push(
    spyOn(platformApi, 'getMe').mockResolvedValue(SAMPLE_USER),
    spyOn(platformApi, 'getCredits').mockResolvedValue(SAMPLE_CREDITS),
    spyOn(platformApi, 'listApps').mockResolvedValue({
      data: SAMPLE_APPS,
      count: SAMPLE_APPS.length,
    }),
    createAppSpy,
    spyOn(platformApi, 'deleteApp').mockResolvedValue({ message: 'Deleted' }),
    spyOn(platformApi, 'logout').mockResolvedValue({ message: 'Logged out' }),
  );
});

afterEach(async () => {
  while (spies.length > 0) {
    spies.pop()?.mockRestore();
  }
  if (root) {
    await act(async () => {
      root?.unmount();
    });
    root = null;
  }
  container?.remove();
  container = null;
});

afterAll(() => {
  for (const [key, descriptor] of previous.entries()) {
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  }
});

describe('PortalShell', () => {
  test('sidebar renders strictly New, All apps with count, and Account trigger without Base44 bloat', async () => {
    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell initialPath="/new" />
        </I18nProvider>,
      );
    });
    await flushUi();

    const sidebar = container?.querySelector('[data-portal-sidebar="true"]');
    expect(sidebar).not.toBeNull();
    const sidebarText = sidebar?.textContent ?? '';
    expect(sidebarText).toContain('New');
    expect(sidebarText).toContain('All apps');
    expect(sidebarText).toContain('2');
    expect(sidebar?.querySelector('[data-portal-account-trigger="true"]')).not.toBeNull();

    const fullText = container?.textContent ?? '';
    for (const forbidden of [
      'Explore',
      'Templates',
      'Community',
      'Connectors',
      'Upgrade your plan',
    ]) {
      expect(fullText).not.toContain(forbidden);
    }
  });

  test('opening AccountPopover shows Credits monthly and daily bars, email, Preferences, and Sign out', async () => {
    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell initialPath="/new" />
        </I18nProvider>,
      );
    });
    await flushUi();

    const trigger = container?.querySelector<HTMLButtonElement>('[data-portal-account-trigger="true"]');
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger?.click();
    });
    await flushUi();

    const popover = container?.querySelector('[data-portal-account-popover="true"]');
    expect(popover).not.toBeNull();
    const popoverText = popover?.textContent ?? '';
    expect(popoverText).toContain('Credits');
    expect(popoverText).toContain('1.8 / 25');
    expect(popoverText).toContain('0.4 / 5');
    expect(popoverText).toContain('Daily limit');
    expect(popoverText).toContain('founder@example.com');
    expect(popoverText).toContain('Preferences');
    expect(popoverText).toContain('Sign out');
  });

  test('submitting a prompt on NewAppView calls platformApi.createApp with initial_prompt', async () => {
    const navigatedPaths: string[] = [];

    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell
            initialPath="/new"
            onNavigate={(nextPath) => {
              navigatedPaths.push(nextPath);
            }}
          />
        </I18nProvider>,
      );
    });
    await flushUi();

    const textarea = container?.querySelector<HTMLTextAreaElement>(
      '[data-portal-prompt-input="true"]',
    );
    const form = textarea?.closest('form');
    expect(textarea).not.toBeNull();
    expect(form).not.toBeNull();

    await act(async () => {
      if (textarea) {
        setTextareaValue(textarea, 'Build a minimalist habit tracker with streaks');
      }
    });
    await act(async () => {
      form?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushUi();

    expect(createAppSpy).toHaveBeenCalledWith({
      initial_prompt: 'Build a minimalist habit tracker with streaks',
    });
    expect(navigatedPaths).toContain('/wake/app-2');
  });

  test('AllAppsView card triggers download URL and renders no Deploy button', async () => {
    const downloadedUrls: string[] = [];

    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell
            initialPath="/apps"
            onDownloadApp={(url) => {
              downloadedUrls.push(url);
            }}
          />
        </I18nProvider>,
      );
    });
    await flushUi();

    const text = container?.textContent ?? '';
    expect(text).toContain('CRM Dashboard');
    expect(text).toContain('Invoice Tracker');
    expect(text).not.toContain('Deploy');

    const downloadBtn = container?.querySelector<HTMLButtonElement>(
      '[data-portal-app-download="app-1"]',
    );
    expect(downloadBtn).not.toBeNull();
    await act(async () => {
      downloadBtn?.click();
    });
    await flushUi();

    expect(downloadedUrls).toEqual(['/api/platform/v1/apps/app-1/download']);
  });

  test('useConsumeHostedInitialPrompt consumes initial_prompt once under StrictMode', async () => {
    const getAppSpy = spyOn(platformApi, 'getApp').mockResolvedValue(SAMPLE_APPS[1]);
    const consumeSpy = spyOn(platformApi, 'consumeInitialPrompt').mockResolvedValue({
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
  });

  test('usePreviewIframeNavigation mints preview ticket under StrictMode without unticketed flash', async () => {
    const mintSpy = spyOn(platformApi, 'mintTicket').mockResolvedValue({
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

  test('transient listApps failure keeps authenticated user signed in and surfaces error', async () => {
    const listSpy = spyOn(platformApi, 'listApps').mockRejectedValue(
      new Error('Control plane temporarily unavailable'),
    );
    spies.push(listSpy);

    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell initialPath="/apps" />
        </I18nProvider>,
      );
    });
    await flushUi();

    expect(container?.querySelector('[data-portal-sidebar="true"]')).not.toBeNull();
    expect(container?.querySelector('[data-portal-login="true"]')).toBeNull();
    expect(container?.textContent ?? '').toContain('Control plane temporarily unavailable');
  });

  test('PlatformLoginView renders Continue with Google pointing to /api/platform/v1/login/google/start when enabled', async () => {
    const meSpy = spyOn(platformApi, 'getMe').mockRejectedValue(new Error('Unauthorized'));
    const providersSpy = spyOn(platformApi, 'getProviders').mockResolvedValue({
      password: true,
      google: true,
    });
    const assignSpy = spyOn(dom.location, 'assign').mockImplementation(() => {});
    spies.push(meSpy, providersSpy, assignSpy);

    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell initialPath="/new" />
        </I18nProvider>,
      );
    });
    await flushUi();

    const loginView = container?.querySelector('[data-portal-login="true"]');
    expect(loginView).not.toBeNull();
    const googleButton = Array.from(loginView?.querySelectorAll('button') ?? []).find((btn) =>
      btn.textContent?.includes('Continue with Google'),
    );
    expect(googleButton).toBeDefined();

    await act(async () => {
      googleButton?.click();
    });
    expect(assignSpy).toHaveBeenCalledWith('/api/platform/v1/login/google/start');
  });

  test('isPlatformPortalPath handles root / and auto-enters latest app when apps exist, or NewAppView when empty', async () => {
    expect(isPlatformPortalPath('/', 'localhost')).toBe(true);
    expect(isPlatformPortalPath('/new', 'portal.example.com')).toBe(true);
    expect(isPlatformPortalPath('/admin', 'portal.example.com')).toBe(true);
    expect(isPlatformPortalPath('/wake/app-1', 'portal.example.com')).toBe(true);
    expect(
      isPlatformPortalPath('/', '12345678-1234-1234-1234-1234567890ab-studio.localhost'),
    ).toBe(false);

    const startSpy = spyOn(platformApi, 'startWorkspace').mockResolvedValue({
      app_id: 'app-1',
      status: 'running',
    });
    const mintSpy = spyOn(platformApi, 'mintTicket').mockResolvedValue({
      ticket: 'studio-ticket-1',
      redirect_url: 'http://app-1-studio.portal.example.com/api/v1/gateway/redeem?ticket=studio-ticket-1',
    });
    spies.push(startSpy, mintSpy);

    const redirected: string[] = [];
    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell
            initialPath="/"
            onWakeRedirect={(url) => {
              redirected.push(url);
            }}
          />
        </I18nProvider>,
      );
    });
    await flushUi();

    expect(container?.querySelector('[data-portal-sidebar="true"]')).toBeNull();
    expect(container?.querySelector('[data-portal-prompt-input="true"]')).toBeNull();
    expect(container?.querySelector('[data-portal-wake-view="true"]')).not.toBeNull();
    expect(startSpy).toHaveBeenCalledWith('app-1');
    expect(mintSpy).toHaveBeenCalledWith('app-1', 'studio');
    expect(redirected).toEqual([
      'http://app-1-studio.portal.example.com/api/v1/gateway/redeem?ticket=studio-ticket-1',
    ]);

    // Brand-new user with 0 apps lands on NewAppView onboarding
    const emptyListSpy = spyOn(platformApi, 'listApps').mockResolvedValue({
      data: [],
      count: 0,
    });
    spies.push(emptyListSpy);

    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell key="empty-root" initialPath="/" />
        </I18nProvider>,
      );
    });
    await flushUi();

    expect(container?.querySelector('[data-portal-sidebar="true"]')).not.toBeNull();
    expect(container?.querySelector('[data-portal-prompt-input="true"]')).not.toBeNull();
  });

  test('buildPortalNavigationUrl prefers cached portal origin and falls back to host stripping', () => {
    dom.happyDOM.setURL('http://12345678-1234-1234-1234-1234567890ab-studio.localhost/');
    setCachedPortalOrigin(null);
    expect(buildPortalNavigationUrl('/apps')).toBe('http://localhost/apps');

    setCachedPortalOrigin('http://localhost:5180/');
    expect(buildPortalNavigationUrl('/apps')).toBe('http://localhost:5180/apps');
    setCachedPortalOrigin(null);
  });

  test('Admin navigation is hidden for normal users and renders AdminView for superusers', async () => {
    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell initialPath="/new" />
        </I18nProvider>,
      );
    });
    await flushUi();

    const sidebarButtonsRegular = Array.from(
      container?.querySelectorAll('[data-portal-sidebar="true"] nav button') ?? [],
    ).map((btn) => btn.textContent?.trim() ?? '');
    expect(sidebarButtonsRegular.some((text) => text === 'Admin')).toBe(false);

    const meSpy = spyOn(platformApi, 'getMe').mockResolvedValue({
      id: 'admin-1',
      email: 'admin@demoso.example.com',
      full_name: 'Admin User',
      is_active: true,
      is_superuser: true,
      monthly_budget_usd: 100,
      daily_limit_usd: 20,
    });
    const usersSpy = spyOn(platformApi, 'adminListUsers').mockResolvedValue({
      data: [
        {
          id: 'admin-1',
          email: 'admin@demoso.example.com',
          full_name: 'Admin User',
          is_active: true,
          is_superuser: true,
          monthly_budget_usd: 100,
          daily_limit_usd: 20,
        },
      ],
      count: 1,
    });
    const appsSpy = spyOn(platformApi, 'adminListApps').mockResolvedValue({
      data: [],
      count: 0,
    });
    const wsSpy = spyOn(platformApi, 'adminListWorkspaces').mockResolvedValue({
      data: [],
      count: 0,
    });
    spies.push(meSpy, usersSpy, appsSpy, wsSpy);

    await act(async () => {
      root?.render(
        <I18nProvider>
          <PortalShell key="admin-shell" initialPath="/admin" />
        </I18nProvider>,
      );
    });
    await flushUi();

    const sidebarButtonsAdmin = Array.from(
      container?.querySelectorAll('[data-portal-sidebar="true"] nav button') ?? [],
    ).map((btn) => btn.textContent?.trim() ?? '');
    expect(sidebarButtonsAdmin.some((text) => text === 'Admin')).toBe(true);
    expect(container?.textContent ?? '').toContain('Users & Quotas (1)');
    expect(container?.textContent ?? '').toContain('admin@demoso.example.com');
  });

  test('HostedAppSwitcher keeps dropdown to apps only with app and settings links in the footer', async () => {
    useHostedNewViewStore.setState({ hostedNewOpen: false, hostedAppInfo: null });
    const getAppSpy = spyOn(platformApi, 'getApp').mockResolvedValue({
      ...SAMPLE_APPS[0],
      id: 'app-1',
      name: 'Invoice Tracker',
      portal_origin: 'http://43.133.109.79.nip.io',
      owner_is_superuser: true,
      switcher_apps: [
        { id: 'app-1', slug: 'invoice-tracker', name: 'Invoice Tracker' },
        { id: 'app-2', slug: 'crm-board', name: 'CRM Board' },
      ],
    });
    spies.push(getAppSpy);

    await act(async () => {
      root?.render(
        <I18nProvider>
          <HostedAppSwitcher appId="app-1" />
          <HostedSidebarFooterNav />
        </I18nProvider>,
      );
    });
    await flushUi();

    const newNavBtn = container?.querySelector<HTMLButtonElement>('[data-hosted-new-nav="true"]');
    expect(newNavBtn?.textContent).toContain('New request');
    await act(async () => {
      newNavBtn?.click();
    });
    expect(useHostedNewViewStore.getState().hostedNewOpen).toBe(true);
    expect(newNavBtn?.getAttribute('aria-current')).toBe('page');

    const trigger = container?.querySelector<HTMLButtonElement>(
      '[data-hosted-app-switcher-trigger="true"]',
    );
    expect(trigger?.textContent).toContain('Invoice Tracker');

    await act(async () => {
      trigger?.click();
    });
    await flushUi();

    const menu = document.querySelector('[data-hosted-app-switcher-menu="true"]');
    expect(menu).not.toBeNull();
    expect(menu?.querySelector('[aria-current="page"]')?.textContent).toContain('Invoice Tracker');
    expect(menu?.textContent).toContain('CRM Board');
    expect(menu?.textContent).not.toContain('New workspace');
    expect(menu?.textContent).not.toContain('All apps');
    expect(menu?.textContent).not.toContain('Admin');
    const crmLink = Array.from(menu?.querySelectorAll('a') ?? []).find((a) =>
      a.textContent?.includes('CRM Board'),
    );
    expect(crmLink?.getAttribute('href')).toBe('http://43.133.109.79.nip.io/wake/app-2');

    const footerApps = container?.querySelector<HTMLAnchorElement>('[data-hosted-footer-apps="true"]');
    const footerAdmin = container?.querySelector<HTMLAnchorElement>('[data-hosted-footer-admin="true"]');
    expect(footerApps?.textContent).toContain('All apps');
    expect(footerApps?.getAttribute('href')).toBe('http://43.133.109.79.nip.io/apps');
    expect(footerAdmin?.textContent).toContain('Settings');
    expect(footerAdmin?.getAttribute('href')).toBe('http://43.133.109.79.nip.io/admin');
    setCachedPortalOrigin(null);
  });

  test('a quick start edits the draft, survives leaving the page, and retries a failed creation once', async () => {
    const app = { ...SAMPLE_APPS[0], portal_origin: null, owner_is_superuser: false, switcher_apps: [] };
    useHostedNewViewStore.setState({ hostedNewOpen: true, hostedAppInfo: app });
    const create = spyOn(platformApi, 'createSiblingApp')
      .mockRejectedValueOnce(new Error('Project limit reached'))
      .mockResolvedValue({ ...app, id: 'new-studio' });
    spies.push(create);
    const destinations: string[] = [];
    const show = async () => {
      await act(async () => {
        root?.render(
          <I18nProvider>
            <HostedNewView appId="app-1" onNavigateToUrl={(href) => destinations.push(href)} />
          </I18nProvider>,
        );
      });
      await flushUi();
    };
    await show();
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-hosted-new-project]')?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-hosted-example]')?.click();
    });
    const input = () => container?.querySelector<HTMLTextAreaElement>('[data-hosted-new-prompt-input]');
    expect(input()?.value).toBe('Build a landing page');
    expect(create).toHaveBeenCalledTimes(0);

    await act(async () => {
      const el = input();
      if (el) setTextareaValue(el, '  Make a catalog  ');
    });
    await act(async () => { root?.render(null); });
    await show();
    expect(input()?.value).toBe('  Make a catalog  ');
    expect(container?.querySelector('[data-hosted-project-picker-trigger]')?.textContent).toContain('New project');

    const send = () => container?.querySelector<HTMLButtonElement>('[data-hosted-new-submit]')?.click();
    await act(async () => { send(); });
    expect(container?.querySelector('[role="alert"]')?.textContent).toContain('Project limit reached');
    expect(input()?.value).toBe('  Make a catalog  ');
    expect(destinations).toEqual([]);
    await act(async () => { send(); });
    expect(create).toHaveBeenCalledTimes(2);
    expect(destinations).toHaveLength(1);
    expect(useHostedNewViewStore.getState().draft).toBeNull();
  });

  test('HostedNewView project picker switches between existing projects and New Project creation', async () => {
    setCachedPortalOrigin('http://43.133.109.79.nip.io');
    useHostedNewViewStore.setState({
      hostedNewOpen: true,
      hostedAppInfo: {
        ...SAMPLE_APPS[0],
        id: 'app-1',
        name: 'Invoice Tracker',
        portal_origin: 'http://43.133.109.79.nip.io',
        owner_is_superuser: true,
        switcher_apps: [
          { id: 'app-1', slug: 'invoice-tracker', name: 'Invoice Tracker' },
          { id: 'app-2', slug: 'crm-board', name: 'CRM Board' },
        ],
      },
    });
    const siblingSpy = spyOn(platformApi, 'createSiblingApp').mockResolvedValue({
      ...SAMPLE_APPS[1],
      id: 'app-3',
      name: 'Landing Page',
    });
    const queueSpy = spyOn(platformApi, 'queueSiblingAppPrompt').mockResolvedValue({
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

    // Open dropdown, pick existing project app-2, submit -> calls queueSiblingAppPrompt
    await act(async () => {
      pickerTrigger?.click();
    });
    await flushUi();
    const search = document.querySelector<HTMLInputElement>('[data-hosted-project-search]');
    expect(search).not.toBeNull();
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
      setValue?.call(search, 'crm-board');
      search?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flushUi();
    expect(document.querySelector('[data-hosted-project-option="app-1"]')).toBeNull();
    const crmOption = document.querySelector<HTMLElement>(
      '[data-hosted-project-option="app-2"]',
    );
    expect(crmOption?.textContent).toContain('CRM Board');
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
      promptInput?.closest('form')?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushUi();

    expect(queueSpy).toHaveBeenCalledWith('app-1', 'app-2', {
      initial_prompt: 'Add CSV export',
    });
    expect(navigatedUrls).toEqual(['http://43.133.109.79.nip.io/wake/app-2']);

    // Switch dropdown to + 新建项目 and submit -> calls createSiblingApp
    await act(async () => {
      pickerTrigger?.click();
    });
    await flushUi();
    expect(document.querySelector<HTMLInputElement>('[data-hosted-project-search]')?.value).toBe('');
    const newProjOption = document.querySelector<HTMLElement>(
      '[data-hosted-project-option="__new__"]',
    );
    expect(newProjOption?.textContent).toContain('New project');
    await act(async () => {
      newProjOption?.click();
    });
    await flushUi();
    await act(async () => {
      if (promptInput) setTextareaValue(promptInput, 'Build a landing page');
    });
    await act(async () => {
      promptInput?.closest('form')?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushUi();

    expect(siblingSpy).toHaveBeenCalledWith('app-1', {
      initial_prompt: 'Build a landing page',
    });
    expect(navigatedUrls).toEqual([
      'http://43.133.109.79.nip.io/wake/app-2',
      'http://43.133.109.79.nip.io/wake/app-3',
    ]);
    useHostedNewViewStore.setState({ hostedNewOpen: false, hostedAppInfo: null });
    setCachedPortalOrigin(null);
  });

  test('AppStudioMainSplit hides stage on empty welcome chat and reveals stage while collapsing sidebar on submit', async () => {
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
        sdk: { getSessionMessages: async () => [] },
        runtimeKey,
      }),
      currentDirectory: { get: () => '/workspace/app', subscribe: () => () => {} },
    };

    useUIStore.getState().setSidebarOpen(false);
    useAppStudioStore.setState({ activeSliceId: null });
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: '/workspace/app',
      newSessionDraft: { open: true, directoryOverride: null, parentID: null, initialPrompt: '' },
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

    // Landing on empty chat: stage hidden, left sidebar open
    expect(
      container
        ?.querySelector('[data-app-studio-stage-shell="true"]')
        ?.getAttribute('data-app-studio-stage-hidden'),
    ).toBe('true');
    expect(container?.querySelector('[data-app-studio-resizer="true"]')).toBeNull();
    expect(useUIStore.getState().isSidebarOpen).toBe(true);

    // Submitting a message reveals split stage and auto-collapses left sidebar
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
    childStores.disposeAll();
  });
});
