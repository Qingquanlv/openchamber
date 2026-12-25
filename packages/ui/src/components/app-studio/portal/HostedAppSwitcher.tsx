import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { studioSidebarRow } from '@/components/app-studio/sidebar/studioSidebarRow';
import {
  buildPortalNavigationUrl,
  platformApi,
  setCachedPortalOrigin,
  subscribePortalOrigin,
} from '@/lib/app-studio/platformApi';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useHostedNewViewStore } from './hostedNewViewState';

export interface HostedAppSwitcherProps {
  appId: string;
}

export const HostedAppSwitcher: React.FC<HostedAppSwitcherProps> = ({ appId }) => {
  const { t } = useI18n();
  const appInfo = useHostedNewViewStore((state) =>
    state.hostedAppInfo?.id === appId ? state.hostedAppInfo : null,
  );
  const setHostedAppInfo = useHostedNewViewStore((state) => state.setHostedAppInfo);
  const hostedNewOpen = useHostedNewViewStore((state) => state.hostedNewOpen);
  const openHostedNewView = useHostedNewViewStore((state) => state.openHostedNewView);

  const [open, setOpen] = React.useState(false);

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

  const currentLabel = appInfo?.name?.trim() || t('chat.chatInput.draftPicker.projectTitle');
  const switcherApps = appInfo?.switcher_apps?.length
    ? appInfo.switcher_apps
    : [{ id: appId, name: currentLabel }];

  return (
    <div data-hosted-app-switcher="true" className="flex shrink-0 flex-col gap-2 px-2.5 pt-1">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          data-hosted-app-switcher-trigger="true"
          aria-label={t('sessions.sidebar.project.selectAria', { project: currentLabel })}
          className={cn(dropdownTriggerVariants(), 'w-full min-w-0 px-2 pointer-coarse:min-h-11')}
        >
          <OpenChamberLogo width={16} height={16} />
          <span dir="auto" title={currentLabel} className="oc-ui-start-align min-w-0 flex-1 truncate font-medium">
            {currentLabel}
          </span>
          <Icon name={open ? 'arrow-up-s' : 'arrow-down-s'} className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          data-hosted-app-switcher-menu="true"
          align="start"
          className="w-[var(--anchor-width)] max-w-[calc(100vw-1rem)]"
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
                <Icon name="code-box" className="size-4" />
                <span dir="auto" title={item.name} className="oc-ui-start-align min-w-0 flex-1 truncate">
                  {item.name}
                </span>
                {current ? <Icon name="check" /> : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      <button
        type="button"
        data-hosted-new-nav="true"
        aria-current={hostedNewOpen ? 'page' : undefined}
        onClick={() => {
          setOpen(false);
          openHostedNewView();
          if (hostedNewOpen) {
            document.querySelector<HTMLTextAreaElement>('[data-hosted-new-prompt-input]')?.focus();
          }
        }}
        className={studioSidebarRow(hostedNewOpen)}
      >
        <Icon name="chat-new" className="size-4 shrink-0" />
        <span className="truncate">{t('studio.start.newRequest')}</span>
      </button>
    </div>
  );
};

export const HostedSidebarFooterNav: React.FC = () => {
  const { t } = useI18n();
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
      <nav aria-label={t('studio.start.allApps')} className="flex flex-col gap-0.5 px-2.5 py-2">
        <a
          data-hosted-footer-apps="true"
          href={portalAppsHref}
          className={studioSidebarRow()}
        >
          <Icon name="apps" className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{t('studio.start.allApps')}</span>
        </a>

        {appInfo?.owner_is_superuser ? (
          <a
            data-hosted-footer-admin="true"
            href={portalAdminHref}
            className={studioSidebarRow()}
          >
            <Icon name="shield-user" className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{t('sessions.sidebar.footer.actions.settings')}</span>
          </a>
        ) : null}
      </nav>
    </div>
  );
};
