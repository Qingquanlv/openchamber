import { useMemo } from 'react';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';

export interface AppStudioAssistantRevertInput {
  targetDir: string | null;
  sessionId: string | null;
  messageId: string;
  turnId?: string;
  commitSha?: string;
  paths?: string[];
}

export interface AppStudioAssistantBridge {
  isAppStudioMode: boolean;
  activeSliceId: string | null;
  activeTargetDirectory: string | null;
  activeProjectDirectory: string | null;
  openWalkthrough: (targetDir: string | null) => void;
  revertTurn: (input: AppStudioAssistantRevertInput) => Promise<boolean>;
  subscribeRevertState: (
    key: string,
    onChange: (state: { pending: boolean; error: string | null }) => void,
  ) => () => void;
}

export function useAppStudioAssistantBridge(): AppStudioAssistantBridge {
  const { activeProject, isAppStudioMode } = useActiveProjectLayoutMode();
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDirectory = useAppStudioStore((state) => state.activeTargetDirectory);

  return useMemo(
    () => ({
      isAppStudioMode,
      activeSliceId,
      activeTargetDirectory,
      activeProjectDirectory: activeProject?.path ?? null,
      openWalkthrough: (targetDir: string | null) => {
        useAppStudioStageStore.getState().openCodeDrawer({
          mode: 'walkthrough',
          targetDirectory: targetDir,
        });
      },
      revertTurn: (input: AppStudioAssistantRevertInput) =>
        useAppStudioStageStore.getState().revertTurn({
          sliceId: activeSliceId,
          targetDir: input.targetDir ?? activeTargetDirectory,
          projectDir: activeProject?.path ?? null,
          sessionId: input.sessionId,
          messageId: input.messageId,
          turnId: input.turnId,
          commitSha: input.commitSha,
          paths: input.paths,
        }),
      subscribeRevertState: (
        key: string,
        onChange: (state: { pending: boolean; error: string | null }) => void,
      ) => {
        const emit = () => {
          const state = useAppStudioStageStore.getState();
          onChange({
            pending: Boolean(state.revertPendingByKey[key]),
            error: state.revertErrorByKey[key] ?? null,
          });
        };
        emit();
        return useAppStudioStageStore.subscribe((next, prev) => {
          if (
            next.revertPendingByKey[key] !== prev.revertPendingByKey[key] ||
            next.revertErrorByKey[key] !== prev.revertErrorByKey[key]
          ) {
            onChange({
              pending: Boolean(next.revertPendingByKey[key]),
              error: next.revertErrorByKey[key] ?? null,
            });
          }
        });
      },
    }),
    [activeProject?.path, activeSliceId, activeTargetDirectory, isAppStudioMode],
  );
}
