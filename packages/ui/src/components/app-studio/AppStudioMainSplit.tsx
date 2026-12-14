import React from 'react';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { isRightToLeft } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { AppStudioStage } from './AppStudioStage';
import { CodeWalkthroughDrawer } from './CodeWalkthroughDrawer';

interface AppStudioMainSplitProps {
  children: React.ReactNode;
  hideStage?: boolean;
}

export const AppStudioMainSplit: React.FC<AppStudioMainSplitProps> = ({
  children,
  hideStage = false,
}) => {
  const chatPanelRatio = useAppStudioStageStore((state) => state.chatPanelRatio);
  const setChatPanelRatio = useAppStudioStageStore((state) => state.setChatPanelRatio);
  const splitRef = React.useRef<HTMLDivElement | null>(null);
  const dragStateRef = React.useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const splitEl = splitRef.current;
    if (!splitEl || hideStage) return;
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
      data-app-studio-split="true"
      className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      <div
        data-workspace-chat="true"
        data-app-studio-chat-pane="true"
        className={cn(
          'relative flex min-h-0 flex-col overflow-hidden',
          hideStage ? 'min-w-0 flex-1' : 'min-w-[320px] shrink-0',
        )}
        style={hideStage ? undefined : { width: `clamp(320px, ${(chatPanelRatio * 100).toFixed(2)}%, 56%)` }}
      >
        {children}
      </div>

      {!hideStage ? (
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
          className="z-20 h-full w-1 shrink-0 cursor-col-resize border-s border-border/80 bg-transparent transition-colors hover:bg-primary/40"
        />
      ) : null}

      <div
        aria-hidden={hideStage || undefined}
        data-app-studio-stage-shell="true"
        data-app-studio-stage-hidden={hideStage ? 'true' : undefined}
        className={cn(
          'relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
          hideStage && 'hidden',
        )}
      >
        <ErrorBoundary>
          <AppStudioStage />
          <CodeWalkthroughDrawer />
        </ErrorBoundary>
      </div>
    </div>
  );
};
