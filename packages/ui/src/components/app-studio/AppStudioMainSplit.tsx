import { HostedDesktop, useStudioDesktop } from './host/HostedDesktop';
import React from 'react';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { isRightToLeft } from '@/lib/i18n';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import type { Message } from '@/lib/opencode/model';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import {
  useSessionMessagesResolved,
  useSessionMessagesSelector,
} from '@/sync/session-message-hooks';
import { useSessionStatus } from '@/sync/sync-context';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import { subscribeAppStudioComposerSubmitted } from './host/composerSubmitHooks';
import { AppStudioStage } from './AppStudioStage';
import { CodeWalkthroughDrawer } from './CodeWalkthroughDrawer';

interface AppStudioMainSplitProps {
  children: React.ReactNode;
  hideStage?: boolean;
}

interface AppStudioMainSplitSyncState {
  hasSyncRuntime: boolean;
  hasSessionMessages: boolean;
  sessionMessagesResolved: boolean;
  isSessionActive: boolean;
}

const selectHasSessionMessages = (messages: Message[]): boolean => messages.length > 0;

export const AppStudioMainSplit: React.FC<AppStudioMainSplitProps> = (props) => {
  const syncRuntime = React.useContext(SyncRuntimeContext);
  if (syncRuntime) {
    return <AppStudioMainSplitWithSync {...props} />;
  }
  return (
    <AppStudioMainSplitInner
      {...props}
      hasSyncRuntime={false}
      hasSessionMessages={true}
      sessionMessagesResolved={true}
      isSessionActive={false}
    />
  );
};

const AppStudioMainSplitWithSync: React.FC<AppStudioMainSplitProps> = (props) => {
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const effectiveDirectory = currentSessionDirectory ?? undefined;
  const hasSessionMessages = useSessionMessagesSelector(
    currentSessionId ?? '',
    effectiveDirectory,
    selectHasSessionMessages,
  );
  const sessionMessagesResolved = useSessionMessagesResolved(
    currentSessionId ?? '',
    effectiveDirectory,
  );
  const sessionStatus = useSessionStatus(currentSessionId ?? '', effectiveDirectory);
  const isSessionActive = sessionStatus?.type === 'busy' || sessionStatus?.type === 'retry';

  return (
    <AppStudioMainSplitInner
      {...props}
      hasSyncRuntime={true}
      hasSessionMessages={hasSessionMessages}
      sessionMessagesResolved={sessionMessagesResolved}
      isSessionActive={isSessionActive}
    />
  );
};

const AppStudioMainSplitInner: React.FC<AppStudioMainSplitProps & AppStudioMainSplitSyncState> = ({
  children,
  hideStage = false,
  hasSyncRuntime,
  hasSessionMessages,
  sessionMessagesResolved,
  isSessionActive,
}) => {
  const chatPanelRatio = useAppStudioStageStore((state) => state.chatPanelRatio);
  const setChatPanelRatio = useAppStudioStageStore((state) => state.setChatPanelRatio);
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const { studioAppId: hostedAppId } = useHostCapabilities();
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const newSessionDraftOpen = useSessionUIStore((state) => Boolean(state.newSessionDraft?.open));

  const [justSubmitted, setJustSubmitted] = React.useState(false);
  const prevDraftOpenRef = React.useRef(newSessionDraftOpen);
  const prevSessionIdRef = React.useRef<string | null>(currentSessionId);

  React.useEffect(() => {
    const openedFreshDraft = !prevDraftOpenRef.current && newSessionDraftOpen;
    const switchedBetweenSessions =
      prevSessionIdRef.current !== null && prevSessionIdRef.current !== currentSessionId;
    if (openedFreshDraft || switchedBetweenSessions) {
      setJustSubmitted(false);
    }
    prevDraftOpenRef.current = newSessionDraftOpen;
    prevSessionIdRef.current = currentSessionId;
  }, [currentSessionId, newSessionDraftOpen]);

  const isEmptyWelcomeState = React.useMemo(() => {
    if (!hasSyncRuntime) return false;
    if (activeSliceId) return false;
    if (justSubmitted) return false;
    if (isSessionActive) return false;
    if (newSessionDraftOpen) return true;
    if (!currentSessionId) return true;
    return !hasSessionMessages;
  }, [
    hasSyncRuntime,
    activeSliceId,
    justSubmitted,
    isSessionActive,
    newSessionDraftOpen,
    currentSessionId,
    hasSessionMessages,
  ]);

  const effectiveHideStage = hideStage || (!hostedAppId && isEmptyWelcomeState);
  const isEmptyWelcomeRef = React.useRef(!hostedAppId && isEmptyWelcomeState);
  isEmptyWelcomeRef.current = !hostedAppId && isEmptyWelcomeState;
  const hideStageRef = React.useRef(hideStage);
  hideStageRef.current = hideStage;

  // Ensure initial landing on a local empty welcome workspace opens with the left sidebar visible
  React.useEffect(() => {
    if (!hostedAppId && isEmptyWelcomeRef.current && !hideStageRef.current) {
      useUIStore.getState().setSidebarOpen(true);
    }
  }, [hostedAppId]);

  React.useEffect(() => {
    return subscribeAppStudioComposerSubmitted(() => {
      const wasWelcome = isEmptyWelcomeRef.current;
      setJustSubmitted(true);
      if (wasWelcome && !hideStageRef.current) {
        useUIStore.getState().setSidebarOpen(false);
      }
    });
  }, []);

  const confirmedEmpty =
    isEmptyWelcomeState && (newSessionDraftOpen || !currentSessionId || sessionMessagesResolved);
  const wasConfirmedEmptyRef = React.useRef(confirmedEmpty);

  React.useEffect(() => {
    if (wasConfirmedEmptyRef.current && !isEmptyWelcomeState && !hideStage) {
      useUIStore.getState().setSidebarOpen(false);
    }
    wasConfirmedEmptyRef.current = confirmedEmpty;
  }, [confirmedEmpty, hideStage, isEmptyWelcomeState]);

  const desktop = useStudioDesktop(Boolean(hostedAppId) && !effectiveHideStage);
  const splitRef = React.useRef<HTMLDivElement | null>(null);
  const dragStateRef = React.useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const splitEl = splitRef.current;
    if (!splitEl || effectiveHideStage) return;
    const totalWidth = splitEl.getBoundingClientRect().width;
    if (totalWidth <= 0) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      void 0;
    }
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: totalWidth * chatPanelRatio,
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const splitEl = splitRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !splitEl) return;
    const totalWidth = splitEl.getBoundingClientRect().width;
    if (totalWidth <= 0) return;
    const sign = isRightToLeft(event.currentTarget) ? -1 : 1;
    const rawWidth = drag.startWidth + (event.clientX - drag.startX) * sign;
    const clampedWidth = Math.min(totalWidth - 420, Math.max(320, rawWidth));
    setChatPanelRatio(clampedWidth / totalWidth);
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      void 0;
    }
    dragStateRef.current = null;
  };

  return (
    <div
      ref={splitRef}
      data-ds-mode={desktop.mode}
      data-app-studio-split="true"
      data-app-studio-welcome-only={isEmptyWelcomeState ? 'true' : undefined}
      className="relative flex min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
    >
      <div
        ref={desktop.chat}
        data-workspace-chat="true"
        data-app-studio-chat-pane="true"
        className={cn(
          'relative flex min-h-0 flex-col overflow-hidden',
          effectiveHideStage ? 'min-w-0 flex-1' : 'min-w-[320px] shrink-0',
        )}
        style={effectiveHideStage ? undefined : { width: `clamp(320px, ${(chatPanelRatio * 100).toFixed(2)}%, 56%)` }}
      >
        {desktop.bar}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {children}
        </div>
      </div>

      {!effectiveHideStage ? (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="调整对话区与 App Studio 主舞台宽度"
          data-app-studio-resizer="true"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handlePointerEnd}
          className="z-20 h-full w-1 shrink-0 cursor-col-resize border-s border-border/80 bg-transparent transition-colors hover:bg-border"
        />
      ) : null}

      <div
        aria-hidden={effectiveHideStage || undefined}
        ref={desktop.stage}
        onClick={desktop.onClick}
        onKeyDown={desktop.onKeyDown}
        data-app-studio-stage-shell="true"
        data-app-studio-stage-hidden={effectiveHideStage ? 'true' : undefined}
        className={cn(
          'relative flex min-h-0 min-w-[320px] flex-1 flex-col overflow-hidden',
          effectiveHideStage && 'hidden',
        )}
      >
        <ErrorBoundary>
          <HostedDesktop.Provider value={desktop.active}>
            <AppStudioStage focusControl={desktop.focusControl} />
          </HostedDesktop.Provider>
          <CodeWalkthroughDrawer />
        </ErrorBoundary>
      </div>
    </div>
  );
};
