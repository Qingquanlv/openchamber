import React from 'react';
import { AppStudioLayoutProvider } from '@/components/app-studio/host/AppStudioHostSlots';
import { MobileStudioChatContext } from '@/components/app-studio/host/mobileStudio';
import { useHostedAppInfo } from '@/components/app-studio/portal/hostedNewViewState';
import { STAGE_TABS } from '@/components/app-studio/stageTabs';
import { Icon } from '@/components/icon/Icon';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from '@/components/ui/mobileHeader';
import { SortableTabsStrip } from '@/components/ui/sortable-tabs-strip';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { closeTopmostBackLayer, hasOpenBackLayer } from '@/lib/mobileBackLayers';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { MobileSessionSwitcher } from './MobileSessionSwitcher';
import { useMobileWebBackButton } from './mobileNativeChrome';

const Stage = React.lazy(async () => {
  const { AppStudioStage } = await import('@/components/app-studio/AppStudioStage');
  return { default: AppStudioStage };
});

const SourceViewer = React.lazy(async () => {
  const { CodeWalkthroughDrawer } = await import('@/components/app-studio/CodeWalkthroughDrawer');
  return { default: CodeWalkthroughDrawer };
});

export function HostedMobileStudio({ appId, children }: React.PropsWithChildren<{ appId: string }>) {
  const { t, direction } = useI18n();
  const app = useHostedAppInfo(appId, 'if-missing');
  const [switching, setSwitching] = React.useState(false);
  const title = React.useRef<HTMLButtonElement>(null);
  const [showStage, setShowStage] = React.useState(false);
  const stageTab = useAppStudioStore((state) => state.activeStageTab);
  const selectTab = useAppStudioStore((state) => state.setActiveStageTab);
  const sourceOpen = useAppStudioStageStore((state) => state.codeDrawerOpen && state.codeDrawerMode === 'file');
  const trigger = React.useRef<HTMLButtonElement>(null);
  const drawer = React.useRef<HTMLElement>(null);
  const openActions = () => drawer.current?.querySelector<HTMLButtonElement>('[data-studio-mobile-actions] button[aria-expanded="true"]');
  const tabs = React.useMemo(() => STAGE_TABS.map(({ id, icon, labelKey }) => ({
    id, label: t(labelKey), icon: <Icon name={icon} className="size-4" />,
  })), [t]);
  const openStage = (event: React.MouseEvent<HTMLButtonElement>) => {
    trigger.current = event.currentTarget;
    setSwitching(false);
    if (!STAGE_TABS.some(({ id }) => id === stageTab)) selectTab('preview');
    setShowStage(true);
  };
  const showChat = React.useCallback(() => setShowStage(false), []);
  const handleBack = React.useCallback(() => {
    if (closeTopmostBackLayer()) return true;
    if (sourceOpen) useAppStudioStageStore.getState().closeCodeDrawer();
    else if (switching) setSwitching(false);
    else if (showStage) {
      const actions = openActions();
      if (actions) actions.click();
      else showChat();
    } else return false;
    return true;
  }, [showChat, showStage, sourceOpen, switching]);
  useMobileWebBackButton(handleBack, switching || showStage || sourceOpen);

  const focusStage = React.useCallback((node: HTMLElement | null) => {
    drawer.current = node;
    if (!node) return;
    if (showStage) node.focus({ preventScroll: true });
    else trigger.current?.focus({ preventScroll: true });
  }, [showStage]);

  function moveFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const current = items.findIndex((item) => item === event.target);
    if (current === -1) return;
    const delta = direction === 'rtl' ? -1 : 1;
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
      : event.key === 'ArrowLeft' ? current - delta : event.key === 'ArrowRight' ? current + delta : null;
    if (index === null) return;
    event.preventDefault();
    const next = items[(index + items.length) % items.length];
    next?.focus();
    next?.click();
  }

  return (
    <MobileStudioChatContext.Provider value={showChat}>
      <AppStudioLayoutProvider>
        <div
          className="oc-mobile-app-shell main-content-safe-area oc-side-safe-area relative flex h-[100dvh] min-w-0 flex-col overflow-hidden bg-background text-foreground"
          data-hosted-mobile-studio="" data-page-scroll-lock="true" data-theme-part="backdrop"
        >
          <header inert={showStage} className="oc-mobile-header relative z-30 shrink-0" style={{ paddingTop: 'var(--oc-safe-area-top, 0px)' }}>
            <div className={MOBILE_HEADER_CLASS}>
              <div className="contents" data-studio-mobile-navigation="" />
              <button
                ref={title}
                type="button"
                aria-label={t('sessions.switcher.openAria')}
                aria-haspopup="dialog"
                aria-expanded={switching}
                onClick={() => setSwitching((open) => !open)}
                className={cn(MOBILE_HEADER_TITLE_CLASS, 'flex h-11 min-w-0 flex-1 items-center gap-1 rounded-lg text-start focus-visible:ring-2 focus-visible:ring-ring')}
              >
                <span className="truncate" dir="auto">{app?.name || t('studio.desktop.chat')}</span>
                <Icon name="arrow-down-s" className="size-4 shrink-0 text-muted-foreground" />
              </button>
              <button
                type="button"
                data-studio-mobile-open=""
                className={cn(MOBILE_HEADER_BUTTON_CLASS, 'w-auto gap-1.5 rounded-lg px-2 typography-ui-label')}
                aria-label={`Studio · ${t('mobile.header.openWorkspaceAria')}`}
                aria-haspopup="dialog"
                aria-controls="studio-stage"
                aria-expanded={showStage}
                onClick={openStage}
              >
                <Icon name="pencil-ruler-2" className="size-5" />
                Studio
              </button>
            </div>
          </header>
          <MobileSessionSwitcher open={switching} onClose={() => setSwitching(false)} anchorRef={title} />
          <main id="studio-chat" inert={showStage} className="relative min-h-0 min-w-0 flex-1 overflow-hidden" data-page-scroll-lock="true">
            <ErrorBoundary>{children}</ErrorBoundary>
          </main>
          <section
            ref={focusStage}
            id="studio-stage"
            data-app-studio-stage-shell="true"
            role="dialog"
            aria-label="Studio"
            aria-modal="true"
            aria-hidden={!showStage}
            inert={!showStage}
            tabIndex={-1}
            className={cn(
              'absolute inset-0 z-40 flex min-h-0 flex-col bg-background outline-none motion-safe:transition-transform motion-safe:duration-200',
              !showStage && 'invisible translate-x-full rtl:-translate-x-full',
            )}
            style={{ paddingTop: 'var(--oc-safe-area-top, 0px)' }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.defaultPrevented || isIMECompositionEvent(event)) return;
              if (sourceOpen || hasOpenBackLayer() || openActions()) return;
              event.preventDefault();
              showChat();
            }}
          >
            <div className={cn(MOBILE_HEADER_CLASS, 'max-[380px]:gap-1 max-[380px]:px-0.5')}>
              <div className="flex h-10 min-w-0 flex-1 items-center" onKeyDown={moveFocus}>
                {showStage && (
                  <SortableTabsStrip
                    items={tabs}
                    activeId={stageTab}
                    onSelect={(key) => {
                      const tab = STAGE_TABS.find(({ id }) => id === key);
                      if (tab) selectTab(tab.id);
                    }}
                    layoutMode="fit"
                    variant="active-pill"
                    inactiveTabsIconOnly
                    activePillButtonClassName="aria-selected:max-w-[calc(100cqi-114px)]"
                    nonCompositedIndicator
                    className="h-full"
                  />
                )}
              </div>
              <div data-studio-mobile-actions="" className="empty:hidden" />
              <button
                type="button"
                data-studio-mobile-close=""
                className={MOBILE_HEADER_BUTTON_CLASS}
                aria-label={t('mobile.surface.closeAria')}
                onClick={showChat}
              >
                <Icon name="close" className="size-5" />
              </button>
            </div>
            <div className="min-h-0 flex-1">
              {showStage && (
                <ErrorBoundary>
                  <React.Suspense fallback={<div className="grid h-full place-items-center" role="status"><Spinner aria-label={t('common.loading')} /></div>}>
                    <Stage />
                  </React.Suspense>
                </ErrorBoundary>
              )}
            </div>
          </section>
          {sourceOpen && (
            <ErrorBoundary>
              <React.Suspense fallback={<Spinner aria-label={t('common.loading')} />}>
                <SourceViewer />
              </React.Suspense>
            </ErrorBoundary>
          )}
        </div>
      </AppStudioLayoutProvider>
    </MobileStudioChatContext.Provider>
  );
}
