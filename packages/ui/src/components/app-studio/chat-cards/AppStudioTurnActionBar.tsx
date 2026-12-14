import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

export interface AppStudioTurnActionBarProps {
  directory: string | null | undefined;
  sessionId: string | null | undefined;
  messageId: string;
  turnId?: string;
  changedFilesCount: number;
  changedPaths?: string[];
}

export const AppStudioTurnActionBar: React.FC<AppStudioTurnActionBarProps> = ({
  directory,
  sessionId,
  messageId,
  turnId,
  changedFilesCount,
  changedPaths,
}) => {
  const { activeProject, isAppStudioMode } = useActiveProjectLayoutMode();
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const revertTurn = useAppStudioStageStore((state) => state.revertTurn);
  const revertPending = useAppStudioStageStore((state) =>
    Boolean(state.revertPendingByKey[messageId || turnId || activeSliceId || 'turn']),
  );

  if (!isAppStudioMode || changedFilesCount <= 0) {
    return null;
  }

  const resolvedTargetDir = directory || activeTargetDir;

  return (
    <div
      data-app-studio-turn-actions="true"
      className="flex flex-wrap items-center gap-1.5 pt-0.5"
    >
      <button
        type="button"
        data-app-studio-turn-revert="true"
        disabled={revertPending}
        onClick={(event) => {
          event.stopPropagation();
          void revertTurn({
            sliceId: activeSliceId,
            targetDir: resolvedTargetDir ?? null,
            projectDir: activeProject?.path ?? null,
            sessionId: sessionId ?? null,
            messageId,
            turnId,
            paths: changedPaths,
          });
        }}
        className="inline-flex h-6 items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
      >
        <Icon name="arrow-go-back" className="size-3 shrink-0" />
        <span>↺ 回退到此版本</span>
      </button>

      <button
        type="button"
        data-app-studio-turn-diff="true"
        onClick={(event) => {
          event.stopPropagation();
          openCodeDrawer({
            mode: 'walkthrough',
            targetDirectory: resolvedTargetDir ?? null,
          });
        }}
        className="inline-flex h-6 items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Icon name="code" className="size-3 shrink-0" />
        <span>查看改动 ({changedFilesCount} 文件)</span>
      </button>
    </div>
  );
};
