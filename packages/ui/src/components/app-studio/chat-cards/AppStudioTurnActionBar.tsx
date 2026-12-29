import React from 'react';
import { useI18n } from '@/lib/i18n';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { turnActionStyles, turnChangesLabel, turnRevertLabel } from '../turnActions';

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
  const { t } = useI18n();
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
        <Button
          {...turnActionStyles.button}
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
        >
          <Icon name="arrow-go-back" className={turnActionStyles.icon} />
          <span>{turnRevertLabel(t, revertPending)}</span>
        </Button>

        <Button
          {...turnActionStyles.button}
          data-app-studio-turn-diff="true"
          onClick={(event) => {
            event.stopPropagation();
            openCodeDrawer({
              mode: 'walkthrough',
              targetDirectory: resolvedTargetDir ?? null,
            });
          }}
        >
          <Icon name="code" className={turnActionStyles.icon} />
          <span>{turnChangesLabel(t, changedFilesCount)}</span>
        </Button>
      </div>

      {revertError ? (
        <div
          role="alert"
          data-app-studio-turn-revert-error="true"
          className={turnActionStyles.error}
        >
          {revertError}
        </div>
      ) : null}
    </div>
  );
};
