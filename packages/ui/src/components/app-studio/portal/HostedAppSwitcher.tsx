import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useDismissOnOutsideOrEscape } from '@/hooks/useAppStudioUiUtils';
import {
  buildPortalNavigationUrl,
  setCachedPortalOrigin,
  subscribePortalOrigin,
} from '@/lib/app-studio/hostCapabilities';
import { studioHostApi } from '@/lib/app-studio/studioHostApi';
import { useI18n } from '@/lib/i18n';
import { useWidthMorph } from '@/lib/motion/useSizeMorph';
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

  useDismissOnOutsideOrEscape(open, containerRef, () => setOpen(false));

  React.useEffect(() => {
    let cancelled = false;
    void studioHostApi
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
      className="flex shrink-0 flex-col gap-1 px-2.5 pt-2 pb-1.5"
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
          'flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-[13px] font-medium transition-colors',
          hostedNewOpen
            ? 'bg-interactive-selection text-interactive-selection-foreground'
            : 'text-foreground/85 hover:bg-interactive-hover hover:text-foreground',
        )}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          <Icon name="add-circle" className="size-4" />
        </span>
        <span className="truncate leading-none">New</span>
      </button>

      <div ref={containerRef} className="relative">
        <button
          type="button"
          data-hosted-app-switcher-trigger="true"
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            'flex h-8 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-start text-[13px] font-medium transition-colors',
            open
              ? 'bg-interactive-selection text-interactive-selection-foreground'
              : 'oc-tile oc-tile-hover text-foreground',
          )}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-4 shrink-0 items-center justify-center">
              <OpenChamberLogo width={16} height={16} />
            </span>
            <span className="truncate leading-none font-medium tracking-tight">{currentLabel}</span>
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
            className="oc-glass-popover oc-glass-floating absolute start-0 end-0 top-full z-40 mt-1.5 flex flex-col gap-0.5 rounded-xl p-1.5 text-[13px] text-foreground"
          >
            <div className="px-2.5 py-1 text-[11px] font-medium text-muted-foreground">Apps</div>
            <div className="max-h-48 space-y-0.5 overflow-y-auto">
              {switcherApps.length > 0 ? (
                switcherApps.map((item) => {
                  const isCurrent = item.id === appId;
                  return isCurrent ? (
                    <div
                      key={item.id}
                      role="menuitem"
                      aria-current="page"
                      className="flex h-8 items-center justify-between gap-2 rounded-lg bg-interactive-selection px-2.5 font-medium text-interactive-selection-foreground"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="flex size-4 shrink-0 items-center justify-center">
                          <Icon name="code-box" className="size-4" />
                        </span>
                        <span className="truncate leading-none">{item.name}</span>
                      </span>
                      <Icon name="check" className="size-3.5 shrink-0" />
                    </div>
                  ) : (
                    <a
                      key={item.id}
                      role="menuitem"
                      href={buildPortalNavigationUrl(`/wake/${encodeURIComponent(item.id)}`)}
                      className="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-foreground/85 hover:bg-interactive-hover hover:text-foreground"
                    >
                      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
                        <Icon name="code-box" className="size-4" />
                      </span>
                      <span className="truncate leading-none">{item.name}</span>
                    </a>
                  );
                })
              ) : (
                <div
                  role="menuitem"
                  aria-current="page"
                  className="flex h-8 items-center justify-between gap-2 rounded-lg bg-interactive-selection px-2.5 font-medium text-interactive-selection-foreground"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      <Icon name="code-box" className="size-4" />
                    </span>
                    <span className="truncate leading-none">{currentLabel}</span>
                  </span>
                  <Icon name="check" className="size-3.5 shrink-0" />
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};

export const HostedSidebarFooterNav: React.FC = () => {
  const appInfo = useHostedNewViewStore((state) => state.hostedAppInfo);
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

  return (
    <div data-hosted-sidebar-footer-nav="true" className="shrink-0">
      <div className="mx-2.5 h-px bg-border/50" />
      <nav aria-label="Workspace links" className="flex flex-col gap-1 px-2.5 py-2">
        <a
          data-hosted-footer-apps="true"
          href={portalAppsHref}
          className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-[13px] font-medium text-foreground/85 transition-colors hover:bg-interactive-hover hover:text-foreground"
        >
          <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
            <Icon name="apps" className="size-4" />
          </span>
          <span className="truncate leading-none">All apps</span>
        </a>

        {appInfo?.owner_is_superuser ? (
          <a
            data-hosted-footer-admin="true"
            href={portalAdminHref}
            className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-[13px] font-medium text-foreground/85 transition-colors hover:bg-interactive-hover hover:text-foreground"
          >
            <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
              <Icon name="shield-user" className="size-4" />
            </span>
            <span className="truncate leading-none">配置</span>
          </a>
        ) : null}
      </nav>
    </div>
  );
};

export const HostedStudioTitlebarControls: React.FC<HostedAppSwitcherProps> = ({ appId }) => {
  const { t } = useI18n();
  const appInfo = useHostedNewViewStore((state) =>
    state.hostedAppInfo?.id === appId ? state.hostedAppInfo : null,
  );
  const setHostedAppInfo = useHostedNewViewStore((state) => state.setHostedAppInfo);
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  useWidthMorph(triggerRef);

  React.useEffect(() => {
    let cancelled = false;
    void studioHostApi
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

  const portalHomeHref = React.useSyncExternalStore(
    subscribePortalOrigin,
    () => buildPortalNavigationUrl('/'),
    () => '/',
  );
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

  const currentLabel = appInfo?.name?.trim() || t('chat.chatInput.draftPicker.projectTitle');
  const switcherApps = appInfo?.switcher_apps?.length
    ? appInfo.switcher_apps
    : [{ id: appId, name: currentLabel }];

  return (
    <div data-hosted-titlebar-controls="true" className="flex min-w-0 items-center gap-1.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <a
            href={portalHomeHref}
            data-hosted-titlebar-home="true"
            aria-label={t('sessions.sidebar.header.projectDisplay.all')}
            className="app-region-no-drag inline-flex size-7 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-interactive-hover"
          >
            <OpenChamberLogo width={18} height={18} />
          </a>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>{t('sessions.sidebar.header.projectDisplay.all')}</p>
        </TooltipContent>
      </Tooltip>

      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          ref={triggerRef}
          data-hosted-titlebar-switcher-trigger="true"
          aria-label={t('sessions.sidebar.project.selectAria', { project: currentLabel })}
          className={cn(
            dropdownTriggerVariants(),
            'min-w-0 max-w-[min(13rem,30vw)] pointer-coarse:min-h-11',
          )}
        >
          <span dir="auto" title={currentLabel} className="oc-ui-start-align min-w-0 flex-1 truncate font-medium">
            {currentLabel}
          </span>
          <Icon name={open ? 'arrow-up-s' : 'arrow-down-s'} className="size-4 shrink-0" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          data-hosted-titlebar-switcher-menu="true"
          align="start"
          className="w-72 max-w-[calc(100vw-2rem)]"
        >
          <DropdownMenuLabel>{t('mobile.sessions.section.projects')}</DropdownMenuLabel>
          {switcherApps.map((item) => {
            const current = item.id === appId;
            return (
              <DropdownMenuItem
                key={item.id}
                label={item.name}
                disabled={current}
                aria-current={current ? 'page' : undefined}
                render={current ? undefined : (
                  <a href={buildPortalNavigationUrl(`/wake/${encodeURIComponent(item.id)}`)} />
                )}
                className={cn(
                  'min-w-0 pointer-coarse:min-h-11',
                  current && 'oc-selected font-medium data-[disabled]:opacity-100',
                )}
              >
                <Icon name="folder" className="size-4" />
                <span dir="auto" title={item.name} className="oc-ui-start-align min-w-0 flex-1 truncate">
                  {item.name}
                </span>
                {current ? <Icon name="check" /> : null}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            label={t('sessions.sidebar.header.actions.addProject')}
            render={<a href={portalHomeHref} data-hosted-menu-new="true" />}
          >
            <Icon name="add" className="size-4" />
            <span>{t('sessions.sidebar.header.actions.addProject')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            label={t('sessions.sidebar.header.projectDisplay.all')}
            render={<a href={portalAppsHref} data-hosted-menu-apps="true" />}
          >
            <Icon name="apps" className="size-4" />
            <span>{t('sessions.sidebar.header.projectDisplay.all')}</span>
          </DropdownMenuItem>
          {appInfo?.owner_is_superuser ? (
            <DropdownMenuItem
              label={t('sessions.sidebar.footer.actions.settings')}
              render={<a href={portalAdminHref} data-hosted-menu-admin="true" />}
            >
              <Icon name="shield-user" className="size-4" />
              <span>{t('sessions.sidebar.footer.actions.settings')}</span>
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};
