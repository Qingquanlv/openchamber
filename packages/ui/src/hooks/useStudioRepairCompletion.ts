import React from 'react';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { delay } from '@/lib/timing/delay';
import type { SliceBuildProgressState } from '@/stores/appStudioStageHelpers';

export function useStudioRepairCompletion(
  activeSliceId: string | null, activeTargetDir: string | null, projectDir: string | null,
  pendingRepair: SliceBuildProgressState['pendingRepair'], isAppStudioMode: boolean,
  confirmAndStartBuild: (sliceId: string, targetDir: string, projectDir: string) => Promise<void>,
) {
  React.useEffect(() => {
    if (!isAppStudioMode || !activeSliceId || !activeTargetDir || !projectDir ||
        !pendingRepair || pendingRepair.targetDir !== activeTargetDir) return;
    const controller = new AbortController();
    const poll = async () => {
      if (controller.signal.aborted || getRuntimeKey() !== pendingRepair.runtimeKey) return;
      try {
        const insights = await appStudioApi.getInsights(activeTargetDir, activeSliceId, controller.signal);
        const latest = insights.attempts.filter((entry) => entry.role === 'implement').at(-1);
        if (!controller.signal.aborted && insights.implementation_round > pendingRepair.round &&
            latest?.state === 'completed' && getRuntimeKey() === pendingRepair.runtimeKey) {
          void confirmAndStartBuild(activeSliceId, activeTargetDir, projectDir);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      await delay(2500);
      if (!controller.signal.aborted) void poll();
    };
    void poll();
    return () => controller.abort();
  }, [activeSliceId, activeTargetDir, projectDir, pendingRepair, isAppStudioMode, confirmAndStartBuild]);
}
