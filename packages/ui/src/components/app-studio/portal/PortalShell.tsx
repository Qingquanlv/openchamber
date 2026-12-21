import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { useDismissOnOutsideOrEscape } from '@/hooks/useAppStudioPreviewBridge';
import {
  usePortalPopstateSync,
  usePortalWorkspaceData,
} from '@/hooks/usePlatformPortal';
import { platformApi } from '@/lib/app-studio/platformApi';
import { cn } from '@/lib/utils';
import { AccountPopover } from './AccountPopover';
import { AdminView } from './AdminView';
import { AllAppsView } from './AllAppsView';
import { NewAppView } from './NewAppView';
import { PlatformLoginView } from './PlatformLoginView';
import { WorkspaceWakeView } from './WorkspaceWakeView';

export interface PortalShellProps {
  initialPath?: string;
  onNavigate?: (nextPath: string) => void;
  onDownloadApp?: (downloadUrl: string) => void;
  onWakeRedirect?: (url: string) => void;
}

type PortalRoute =
  | { kind: 'root' }
  | { kind: 'login' }
  | { kind: 'new' }
  | { kind: 'apps' }
  | { kind: 'admin' }
  | { kind: 'wake'; appId: string };

function parsePortalRoute(pathname: string): PortalRoute {
  const clean = pathname.split('?', 1)[0]?.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '') return { kind: 'root' };
  if (clean === '/login') return { kind: 'login' };
  if (clean === '/new') return { kind: 'new' };
  if (clean === '/apps') return { kind: 'apps' };
  if (clean === '/admin') return { kind: 'admin' };
  const wakeMatch = /^\/wake\/([^/]+)$/.exec(clean);
  if (wakeMatch?.[1]) {
    return { kind: 'wake', appId: decodeURIComponent(wakeMatch[1]) };
  }
  return { kind: 'root' };
}

export const PortalShell: React.FC<PortalShellProps> = ({
  initialPath,
  onNavigate,
  onDownloadApp,
  onWakeRedirect,
}) => {
  const [pathname, setPathname] = React.useState<string>(() =>
    initialPath ?? (globalThis.window?.location?.pathname || '/'),
  );
  const {
    user,
    authChecked,
    credits,
    apps,
    appsLoading,
    appsLoadError,
    setUser,
    setCredits,
    setApps,
    reload,
  } = usePortalWorkspaceData();
  const [creatingApp, setCreatingApp] = React.useState(false);
  const [deletingAppId, setDeletingAppId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [accountOpen, setAccountOpen] = React.useState(false);
  const accountContainerRef = React.useRef<HTMLDivElement | null>(null);

  const navigate = React.useCallback(
    (nextPath: string) => {
      setPathname(nextPath);
      setActionError(null);
      if (onNavigate) {
        onNavigate(nextPath);
      } else if (globalThis.window?.location?.pathname !== nextPath) {
        globalThis.window?.history?.pushState(null, '', nextPath);
      }
    },
    [onNavigate],
  );

  usePortalPopstateSync(setPathname);
  useDismissOnOutsideOrEscape(accountOpen, accountContainerRef, () => {
    setAccountOpen(false);
  });

  const handleAuthenticated = () => {
    void reload().then(() => {
      const current = parsePortalRoute(pathname);
      if (current.kind === 'login') {
        navigate('/');
      }
    });
  };

  const handleSignOut = async () => {
    setAccountOpen(false);
    try {
      await platformApi.logout();
    } finally {
      setUser(null);
      setApps([]);
      setCredits(null);
      navigate('/login');
    }
  };

  const handleCreateApp = async (initialPrompt: string) => {
    setCreatingApp(true);
    setActionError(null);
    try {
      const created = await platformApi.createApp({ initial_prompt: initialPrompt });
      setApps((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      navigate(`/wake/${encodeURIComponent(created.id)}`);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Unable to create app. Please try again.',
      );
    } finally {
      setCreatingApp(false);
    }
  };

  const handleDeleteApp = async (appId: string) => {
    setDeletingAppId(appId);
    setActionError(null);
    try {
      await platformApi.deleteApp(appId);
      setApps((prev) => prev.filter((item) => item.id !== appId));
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Unable to delete app. Please try again.',
      );
    } finally {
      setDeletingAppId(null);
    }
  };

  const handleDownloadApp = (downloadUrl: string) => {
    if (onDownloadApp) {
      onDownloadApp(downloadUrl);
      return;
    }
    window.location.assign(downloadUrl);
  };

  const route = parsePortalRoute(pathname);

  if (!authChecked) {
    return (
      <div
        data-portal-loading-splash="true"
        className="flex min-h-screen w-full items-center justify-center bg-background text-muted-foreground"
      >
        <OpenChamberLogo width={40} height={40} isAnimated />
      </div>
    );
  }

  if (!user || route.kind === 'login') {
    return <PlatformLoginView onAuthenticated={handleAuthenticated} />;
  }

  if (route.kind === 'wake') {
    const matchedApp = apps.find((item) => item.id === route.appId);
    return (
      <WorkspaceWakeView
        appId={route.appId}
        appName={matchedApp?.name}
        onBackToApps={() => navigate('/apps')}
        onRedirect={onWakeRedirect}
      />
    );
  }

  if (route.kind === 'root') {
    if (appsLoading) {
      return (
        <div
          data-portal-loading-splash="true"
          className="flex min-h-screen w-full items-center justify-center bg-background text-muted-foreground"
        >
          <OpenChamberLogo width={44} height={44} isAnimated />
        </div>
      );
    }
    const recentApp = apps[0];
    if (recentApp && !appsLoadError) {
      return (
        <WorkspaceWakeView
          appId={recentApp.id}
          appName={recentApp.name}
          onBackToApps={() => navigate('/apps')}
          onRedirect={onWakeRedirect}
        />
      );
    }
  }

  const isNewPage = route.kind === 'new' || route.kind === 'root';

  return (
    <div className="flex h-screen min-h-screen w-full overflow-hidden bg-background text-foreground">
      <aside
        data-portal-sidebar="true"
        aria-label="Portal navigation"
        className="flex w-56 shrink-0 flex-col justify-between bg-[var(--surface-muted)] p-3 shadow-[inset_-0.5px_0_0_var(--oc-edge-strong)]"
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2 px-2 pt-0.5">
            <OpenChamberLogo width={20} height={20} className="shrink-0" />
            <span className="truncate text-xs font-semibold tracking-tight text-foreground">
              OpenChamber
            </span>
          </div>

          <nav className="flex flex-col gap-0.5">
            <button
              type="button"
              aria-current={isNewPage ? 'page' : undefined}
              onClick={() => navigate('/new')}
              className={cn(
                'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-start text-xs font-medium transition-colors',
                isNewPage
                  ? 'bg-interactive-selection text-interactive-selection-foreground'
                  : 'text-foreground/80 hover:bg-interactive-hover hover:text-foreground',
              )}
            >
              <Icon name="add" className="size-3.5 shrink-0" />
              <span>New</span>
            </button>

            <button
              type="button"
              aria-current={route.kind === 'apps' ? 'page' : undefined}
              onClick={() => navigate('/apps')}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start text-xs font-medium transition-colors',
                route.kind === 'apps'
                  ? 'bg-interactive-selection text-interactive-selection-foreground'
                  : 'text-foreground/80 hover:bg-interactive-hover hover:text-foreground',
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Icon name="apps" className="size-3.5 shrink-0" />
                <span>All apps</span>
              </span>
              <span className="oc-tile-inset rounded px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                {apps.length}
              </span>
            </button>

            {user.is_superuser ? (
              <button
                type="button"
                aria-current={route.kind === 'admin' ? 'page' : undefined}
                onClick={() => navigate('/admin')}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-start text-xs font-medium transition-colors',
                  route.kind === 'admin'
                    ? 'bg-interactive-selection text-interactive-selection-foreground'
                    : 'text-foreground/80 hover:bg-interactive-hover hover:text-foreground',
                )}
              >
                <Icon name="shield-user" className="size-3.5 shrink-0" />
                <span>Admin</span>
              </button>
            ) : null}
          </nav>
        </div>

        <div ref={accountContainerRef} className="relative pt-2">
          {accountOpen ? (
            <AccountPopover
              user={user}
              credits={credits}
              onSignOut={() => void handleSignOut()}
              onClose={() => setAccountOpen(false)}
            />
          ) : null}

          <button
            type="button"
            data-portal-account-trigger="true"
            aria-expanded={accountOpen}
            aria-pressed={accountOpen}
            onClick={() => setAccountOpen((prev) => !prev)}
            className={cn(
              'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-medium transition-colors',
              accountOpen
                ? 'bg-interactive-selection text-interactive-selection-foreground'
                : 'oc-tile oc-tile-hover text-foreground',
            )}
          >
            <span className="oc-tile-inset flex size-6 shrink-0 items-center justify-center rounded-full text-foreground">
              <Icon name="user" className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1 truncate">
              {user.full_name?.trim() || user.email}
            </span>
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto bg-background">
        {route.kind === 'admin' && user.is_superuser ? (
          <AdminView currentUserId={user.id} />
        ) : route.kind === 'apps' ? (
          <AllAppsView
            apps={apps}
            loading={appsLoading}
            deletingAppId={deletingAppId}
            errorMessage={actionError ?? appsLoadError}
            onCreateNew={() => navigate('/new')}
            onOpenApp={(appId) => navigate(`/wake/${encodeURIComponent(appId)}`)}
            onDownloadApp={handleDownloadApp}
            onDeleteApp={handleDeleteApp}
          />
        ) : (
          <NewAppView
            user={user}
            recentApps={apps}
            creating={creatingApp}
            errorMessage={actionError ?? appsLoadError}
            onCreateApp={handleCreateApp}
            onOpenApp={(appId) => navigate(`/wake/${encodeURIComponent(appId)}`)}
            onViewAllApps={() => navigate('/apps')}
          />
        )}
      </main>
    </div>
  );
};
