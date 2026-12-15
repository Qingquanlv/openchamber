import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

interface AppStudioTurnActionBarProps {
  directory: string | null | undefined;
  sessionId: string | null | undefined;
  messageId: string;
  turnId?: string;
  commitSha?: string;
  changedFilesCount: number;
  changedPaths?: string[];
}

export const AppStudioTurnActionBar: React.FC<AppStudioTurnActionBarProps> = ({
  directory,
  sessionId,
  messageId,
  turnId,
  commitSha,
  changedFilesCount,
  changedPaths,
}) => {
  const { activeProject, isAppStudioMode } = useActiveProjectLayoutMode();
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const revertTurn = useAppStudioStageStore((state) => state.revertTurn);
  const revertKey = messageId || turnId || activeSliceId || 'turn';
  const revertPending = useAppStudioStageStore((state) =>
    Boolean(state.revertPendingByKey[revertKey]),
  );
  const revertError = useAppStudioStageStore((state) =>
    state.revertErrorByKey[revertKey] ?? null,
  );

  if (!isAppStudioMode || changedFilesCount <= 0) {
    return null;
  }

  const resolvedTargetDir = directory || activeTargetDir;

  return (
    <div data-app-studio-turn-actions="true" className="flex flex-col gap-1 pt-0.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-app-studio-turn-revert="true"
          aria-busy={revertPending || undefined}
          disabled={revertPending}
          onClick={(event) => {
            event.stopPropagation();
            if (revertPending) return;
            void revertTurn({
              sliceId: activeSliceId,
              targetDir: resolvedTargetDir ?? null,
              projectDir: activeProject?.path ?? null,
              sessionId: sessionId ?? null,
              messageId,
              turnId,
              commitSha,
              paths: changedPaths,
            });
          }}
          className="inline-flex h-6 items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
        >
          <Icon name="arrow-go-back" className="size-3 shrink-0 text-muted-foreground" />
          <span>{revertPending ? '正在回退...' : '回退到此版本'}</span>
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

      {revertError ? (
        <div
          role="alert"
          data-app-studio-turn-revert-error="true"
          className="text-[0.6875rem] text-destructive"
        >
          {revertError}
        </div>
      ) : null}
    </div>
  );
};
