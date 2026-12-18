import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { useDismissOnOutsideOrEscape } from '@/hooks/useAppStudioPreviewBridge';
import {
  buildPortalNavigationUrl,
  platformApi,
  setCachedPortalOrigin,
  subscribePortalOrigin,
} from '@/lib/app-studio/platformApi';
import { cn } from '@/lib/utils';
import { useHostedNewViewStore } from './hostedNewViewState';

export interface HostedAppSwitcherProps {
  appId: string;
}

export const HostedAppSwitcher: React.FC<HostedAppSwitcherProps> = ({ appId }) => {
  const appInfo = useHostedNewViewStore((state) => state.hostedAppInfo);
  const setHostedAppInfo = useHostedNewViewStore((state) => state.setHostedAppInfo);
  const hostedNewOpen = useHostedNewViewStore((state) => state.hostedNewOpen);
  const openHostedNewView = useHostedNewViewStore((state) => state.openHostedNewView);

  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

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
    let cancelled = false;
    void platformApi
      .getApp(appId)
      .then((data) => {
        if (cancelled) return;
        if (data.portal_origin) {
          setCachedPortalOrigin(data.portal_origin);
        }
        setHostedAppInfo(data);
      })
      .catch(() => {
        // Keep fallback navigation links usable even if metadata fetch fails
      });
    return () => {
      cancelled = true;
    };
  }, [appId, setHostedAppInfo]);

  const currentLabel = appInfo?.name?.trim() || 'Workspace';
  const switcherApps = appInfo?.switcher_apps ?? [];

  return (
    <div
      data-hosted-app-switcher="true"
      className="flex shrink-0 flex-col gap-1.5 px-2.5 pt-2 pb-1"
    >
      <button
        type="button"
        data-hosted-new-nav="true"
        aria-current={hostedNewOpen ? 'page' : undefined}
        onClick={() => {
          setOpen(false);
          openHostedNewView();
        }}
        className={cn(
          'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-xs font-medium transition-colors',
          hostedNewOpen
            ? 'bg-interactive-selection text-interactive-selection-foreground'
            : 'text-foreground/85 hover:bg-interactive-hover hover:text-foreground',
        )}
      >
        <Icon name="add" className="size-3.5 shrink-0" />
        <span>New</span>
      </button>

      <div ref={containerRef} className="relative">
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
            className="oc-glass-popover oc-glass-floating absolute start-0 end-0 top-full z-40 mt-1 flex flex-col gap-0.5 rounded-xl p-1.5 text-xs text-foreground"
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
      </div>
    </div>
  );
};
