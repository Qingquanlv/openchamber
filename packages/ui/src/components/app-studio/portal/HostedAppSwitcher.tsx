import React from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { useDismissOnOutsideOrEscape } from '@/hooks/useAppStudioPreviewBridge';
import {
  buildPortalNavigationUrl,
  platformApi,
  setCachedPortalOrigin,
  subscribePortalOrigin,
  type StudioApp,
} from '@/lib/app-studio/platformApi';
import { cn } from '@/lib/utils';

export interface HostedAppSwitcherProps {
  appId: string;
  onNavigateToUrl?: (url: string) => void;
}

export const HostedAppSwitcher: React.FC<HostedAppSwitcherProps> = ({
  appId,
  onNavigateToUrl,
}) => {
  const [appInfo, setAppInfo] = React.useState<StudioApp | null>(null);
  const [open, setOpen] = React.useState(false);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [prompt, setPrompt] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const modalTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const portalAppsHref = React.useSyncExternalStore(
    subscribePortalOrigin,
    () => buildPortalNavigationUrl('/apps'),
    () => '/apps',
  );
  const portalAdminHref = React.useSyncExternalStore(
    subscribePortalOrigin,
    () => buildPortalNavigationUrl('/admin'),
    () => '/admin',
  );

  useDismissOnOutsideOrEscape(open, containerRef, () => setOpen(false));

  React.useEffect(() => {
    if (!createOpen) return;
    const timer = window.setTimeout(() => {
      modalTextareaRef.current?.focus();
    }, 0);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !creating) {
        setCreateOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [createOpen, creating]);

  React.useEffect(() => {
    let cancelled = false;
    void platformApi
      .getApp(appId)
      .then((data) => {
        if (cancelled) return;
        if (data.portal_origin) {
          setCachedPortalOrigin(data.portal_origin);
        }
        setAppInfo(data);
      })
      .catch(() => {
        // Keep fallback navigation links usable even if metadata fetch fails
      });
    return () => {
      cancelled = true;
    };
  }, [appId]);

  const navigateTopLevel = React.useCallback(
    (url: string) => {
      if (onNavigateToUrl) {
        onNavigateToUrl(url);
        return;
      }
      window.location.assign(url);
    },
    [onNavigateToUrl],
  );

  const submitNewWorkspace = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const created = await platformApi.createSiblingApp(appId, {
        initial_prompt: trimmed,
      });
      setCreateOpen(false);
      setPrompt('');
      navigateTopLevel(buildPortalNavigationUrl(`/wake/${encodeURIComponent(created.id)}`));
    } catch (error) {
      setCreateError(
        error instanceof Error ? error.message : 'Unable to create workspace. Please try again.',
      );
    } finally {
      setCreating(false);
    }
  };

  const handleModalSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitNewWorkspace();
  };

  const handleModalTextareaKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submitNewWorkspace();
    }
  };

  const currentLabel = appInfo?.name?.trim() || 'Workspace';
  const switcherApps = appInfo?.switcher_apps ?? [];

  const createModal =
    createOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            data-hosted-new-workspace-backdrop="true"
            onClick={(event) => {
              if (event.target === event.currentTarget && !creating) {
                setCreateOpen(false);
              }
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="hosted-new-workspace-title"
              data-hosted-new-workspace-modal="true"
              className="oc-surface-floating oc-glass-floating oc-composer-sheen w-full max-w-lg rounded-xl p-4 text-foreground"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <OpenChamberLogo width={22} height={22} isAnimated={creating} />
                  <div>
                    <h2
                      id="hosted-new-workspace-title"
                      className="text-sm font-medium text-foreground"
                    >
                      New workspace
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      Describe what to build to launch a new isolated container
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  disabled={creating}
                  onClick={() => setCreateOpen(false)}
                  className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground disabled:opacity-50"
                >
                  <Icon name="close" className="size-4" />
                </button>
              </div>

              <form onSubmit={handleModalSubmit} className="flex flex-col gap-3">
                <textarea
                  ref={modalTextareaRef}
                  data-hosted-new-workspace-input="true"
                  rows={4}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  onKeyDown={handleModalTextareaKeyDown}
                  disabled={creating}
                  placeholder="Describe the app you want to build..."
                  className="oc-recessed w-full resize-none rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                />

                {createError ? (
                  <div
                    role="alert"
                    className="rounded-lg bg-[var(--status-error-background)] px-3 py-1.5 text-xs text-[var(--status-error-text)]"
                  >
                    {createError}
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground">
                    Ctrl/Cmd + Enter
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={creating}
                      onClick={() => setCreateOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      data-hosted-new-workspace-submit="true"
                      disabled={creating || !prompt.trim()}
                    >
                      {creating ? (
                        <>
                          <Icon name="loader-4" className="size-3.5 animate-spin" />
                          <span>Creating</span>
                        </>
                      ) : (
                        <>
                          <Icon name="arrow-up" className="size-3.5" />
                          <span>Create & open</span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      ref={containerRef}
      data-hosted-app-switcher="true"
      className="relative shrink-0 px-2.5 pt-2 pb-1"
    >
      <button
        type="button"
        data-hosted-app-switcher-trigger="true"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-start text-xs font-medium transition-colors',
          open
            ? 'bg-interactive-selection text-interactive-selection-foreground'
            : 'oc-tile oc-tile-hover text-foreground',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <OpenChamberLogo width={18} height={18} className="shrink-0" />
          <span className="truncate font-semibold tracking-tight">{currentLabel}</span>
        </span>
        <Icon
          name={open ? 'arrow-up-s' : 'arrow-down-s'}
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      </button>

      {open ? (
        <div
          role="menu"
          data-hosted-app-switcher-menu="true"
          className="oc-glass-popover oc-glass-floating absolute start-2.5 end-2.5 top-full z-40 mt-1 flex flex-col gap-0.5 rounded-xl p-1.5 text-xs text-foreground"
        >
          {switcherApps.length > 0 ? (
            <>
              <div className="px-2 py-1 text-[11px] text-muted-foreground">Apps</div>
              <div className="max-h-44 space-y-0.5 overflow-y-auto">
                {switcherApps.map((item) => {
                  const isCurrent = item.id === appId;
                  return isCurrent ? (
                    <div
                      key={item.id}
                      role="menuitem"
                      aria-current="page"
                      className="flex items-center justify-between gap-2 rounded-md bg-interactive-selection px-2 py-1.5 font-medium text-interactive-selection-foreground"
                    >
                      <span className="truncate">{item.name}</span>
                      <Icon name="check" className="size-3.5 shrink-0" />
                    </div>
                  ) : (
                    <a
                      key={item.id}
                      role="menuitem"
                      href={buildPortalNavigationUrl(`/wake/${encodeURIComponent(item.id)}`)}
                      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground/85 hover:bg-interactive-hover hover:text-foreground"
                    >
                      <Icon name="code-box" className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{item.name}</span>
                    </a>
                  );
                })}
              </div>
              <div className="my-1 border-t border-edge-muted" />
            </>
          ) : null}

          <button
            type="button"
            role="menuitem"
            data-hosted-new-workspace-trigger="true"
            onClick={() => {
              setOpen(false);
              setCreateError(null);
              setCreateOpen(true);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-foreground/85 hover:bg-interactive-hover hover:text-foreground"
          >
            <Icon name="add" className="size-3.5 shrink-0 text-muted-foreground" />
            <span>New workspace</span>
          </button>

          <a
            role="menuitem"
            href={portalAppsHref}
            className="flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground/85 hover:bg-interactive-hover hover:text-foreground"
          >
            <Icon name="apps" className="size-3.5 shrink-0 text-muted-foreground" />
            <span>All apps</span>
          </a>

          {appInfo?.owner_is_superuser ? (
            <a
              role="menuitem"
              href={portalAdminHref}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground/85 hover:bg-interactive-hover hover:text-foreground"
            >
              <Icon name="shield-user" className="size-3.5 shrink-0 text-muted-foreground" />
              <span>Admin</span>
            </a>
          ) : null}
        </div>
      ) : null}

      {createModal}
    </div>
  );
};
