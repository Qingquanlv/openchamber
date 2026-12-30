import React from 'react';
import { AppStudioLayoutProvider } from '@/components/app-studio/host/AppStudioHostSlots';
import { MobileStudioChatContext } from '@/components/app-studio/host/mobileStudio';
import { useHostedAppInfo } from '@/components/app-studio/portal/hostedNewViewState';
import { STAGE_TABS } from '@/components/app-studio/stageTabs';
import { Icon } from '@/components/icon/Icon';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from '@/components/ui/mobileHeader';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { closeTopmostBackLayer } from '@/lib/mobileBackLayers';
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

const tabs = [{ id: 'chat', labelKey: 'studio.desktop.chat' } as const, ...STAGE_TABS];

export function HostedMobileStudio({ appId, children }: React.PropsWithChildren<{ appId: string }>) {
  const { t, direction } = useI18n();
  const app = useHostedAppInfo(appId, 'if-missing');
  const [switching, setSwitching] = React.useState(false);
  const title = React.useRef<HTMLButtonElement>(null);
  const [showStage, setShowStage] = React.useState(false);
  const stageTab = useAppStudioStore((state) => state.activeStageTab);
  const selectTab = useAppStudioStore((state) => state.setActiveStageTab);
  const sourceOpen = useAppStudioStageStore((state) => state.codeDrawerOpen && state.codeDrawerMode === 'file');
  const selected = showStage ? stageTab : 'chat';
  const showChat = React.useCallback(() => setShowStage(false), []);
  const handleBack = React.useCallback(() => {
    if (closeTopmostBackLayer()) return true;
    if (sourceOpen) useAppStudioStageStore.getState().closeCodeDrawer();
    else if (switching) setSwitching(false);
    else if (showStage) showChat();
    else return false;
    return true;
  }, [showChat, showStage, sourceOpen, switching]);
  useMobileWebBackButton(handleBack, switching || showStage || sourceOpen);

  function moveFocus(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(event.currentTarget.querySelectorAll('button'));
    const current = items.findIndex((item) => item === event.target);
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
          className="oc-mobile-app-shell main-content-safe-area oc-side-safe-area flex h-[100dvh] min-w-0 flex-col bg-background text-foreground"
          data-hosted-mobile-studio="" data-page-scroll-lock="true" data-theme-part="backdrop"
        >
          <header className="oc-mobile-header relative z-30 shrink-0" style={{ paddingTop: 'var(--oc-safe-area-top, 0px)' }}>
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
            </div>
          </header>
          <MobileSessionSwitcher open={switching} onClose={() => setSwitching(false)} anchorRef={title} />
          <div
            data-studio-mobile-tabs="" role="tablist" aria-label="Studio" onKeyDown={moveFocus}
            className="scrollbar-none flex shrink-0 overflow-x-auto border-b border-edge-muted"
          >
            {tabs.map(({ id, labelKey }) => (
              <button
                key={id} id={'studio-tab-' + id} type="button" role="tab"
                data-studio-mobile-tab={id} aria-selected={selected === id}
                aria-controls={id === 'chat' ? 'studio-chat' : 'studio-stage'} tabIndex={selected === id ? 0 : -1}
                className={cn(
                  'min-h-11 flex-auto shrink-0 whitespace-nowrap border-b-2 px-2 typography-ui-label focus-visible:outline-offset-[-3px]',
                  selected === id ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground',
                )}
                onClick={() => {
                  if (id !== 'chat') selectTab(id);
                  setShowStage(id !== 'chat');
                }}
              >
                {t(labelKey)}
              </button>
            ))}
          </div>
          <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden" data-page-scroll-lock="true">
            <div id="studio-chat" role="tabpanel" aria-labelledby="studio-tab-chat" className="h-full" hidden={showStage}>
              <ErrorBoundary>{children}</ErrorBoundary>
            </div>
            <div id="studio-stage" data-app-studio-stage-shell="true" role="tabpanel" aria-labelledby={'studio-tab-' + stageTab} className="h-full" hidden={!showStage}>
              {showStage && (
                <ErrorBoundary>
                  <React.Suspense fallback={<div className="grid h-full place-items-center" role="status"><Spinner aria-label={t('common.loading')} /></div>}>
                    <Stage />
                  </React.Suspense>
                </ErrorBoundary>
              )}
            </div>
          </main>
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
