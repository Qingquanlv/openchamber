import type { StoreApi } from 'zustand';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import { autoRepairContextSchema, previewUrlSchema } from '@/lib/app-studio/apiSchemas';
import { waitForRepairCompletion } from '@/lib/app-studio/waitForRepairCompletion';
import { dispatchBoundStudioRepair } from '@/lib/app-studio/dispatchBoundStudioRepair';
import { useAppStudioStore } from './useAppStudioStore';
import type { AppStudioStageState } from './useAppStudioStageStore';
import {
  initialBuildProgress, markActivePreviewReady, verifiedPreviewTarget, resolvePreviewWorkspaceKey,
  reduceBuildStreamEvent, findProjectDirForTarget, type SliceBuildProgressState,
} from './appStudioStageHelpers';

export function createStudioBuildAction(
  set: StoreApi<AppStudioStageState>['setState'], get: StoreApi<AppStudioStageState>['getState'],
): AppStudioStageState['confirmAndStartBuild'] {
  const owners = new Map<string, () => boolean>();
  return async (sliceId, targetDir, projectDir) => {
    if (!sliceId || !targetDir) return;
    const runtimeCurrent = captureRuntimeInstance();
    const workspace = resolvePreviewWorkspaceKey(sliceId, targetDir);
    const current = () => runtimeCurrent() && owners.get(workspace) === runtimeCurrent;
    owners.set(workspace, runtimeCurrent);
    const unsubscribe = subscribeRuntimeEndpointChanged(() => {
      if (runtimeCurrent() || owners.get(workspace) !== runtimeCurrent) return;
      set((state) => {
        const remaining = { ...state.buildStreamByWorkspace };
        delete remaining[workspace];
        return { buildStreamByWorkspace: remaining };
      });
    });
    const resolvedProjectDir = projectDir ?? findProjectDirForTarget(targetDir);
    set((state) => ({
      contractDriftBySlice: { ...state.contractDriftBySlice, [sliceId]: [] },
      buildStreamByWorkspace: {
        ...state.buildStreamByWorkspace,
        [workspace]: initialBuildProgress(),
      },
    }));

    const runtimeKey = getRuntimeKey();
    let repair: ReturnType<typeof autoRepairContextSchema.parse> | undefined;
    let previewUrl: string | undefined;
    let verified: SliceBuildProgressState | undefined;
    try {
      await appStudioApi.buildSliceStream(sliceId, { targetDir, confirmS0: true }, (event) => {
        if (!current()) return;
        if (event.event === 'build_finished') {
          const parsed = autoRepairContextSchema.safeParse(event.data.auto_repair_context);
          if (parsed.success && parsed.data.slice_id === sliceId) repair = parsed.data;
          if (event.data.preview_ready === true) previewUrl = previewUrlSchema.safeParse(event.data.preview_url).data;
        }
        const progress = reduceBuildStreamEvent(get().buildStreamByWorkspace[workspace], event);
        if (progress.status === 'preview_ready') verified = progress;
        else set((state) => ({ buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: progress } }));

      });

      if (!current()) return;
      if (resolvedProjectDir) {
        await useAppStudioStore.getState().loadProjectRequirements(resolvedProjectDir, { force: true });
      }
      if (!current()) return;
      if (repair?.next_action === 'delegate_implement' && resolvedProjectDir) {
        await dispatchBoundStudioRepair({
          projectDir: resolvedProjectDir, targetDir, sliceId, runtimeKey,
          dispatchId: `preview/${repair.implementation_round}`,
          text: `请委派实施 Agent 修复以下失败，完成后从实施检查重跑。\n${JSON.stringify(repair)}`,
        });
        if (!current()) return;
        const { implementation_round: round, failed_stage: failedStage } = repair;
        const pendingRepair = { round, targetDir, runtimeKey };
        set((state) => ({
          buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: {
            ...state.buildStreamByWorkspace[workspace], pendingRepair,
            summary: `${failedStage} 失败，已派发返修，等待实施完成`,
          } },
        }));
        const pending = () => runtimeCurrent() && get().buildStreamByWorkspace[workspace]?.pendingRepair === pendingRepair;
        void waitForRepairCompletion(sliceId, targetDir, round, runtimeKey, pending).then((completed) => {
          if (completed && pending()) void get().confirmAndStartBuild(sliceId, targetDir, resolvedProjectDir);
        });
      }
      const ready = verified;
      if (ready) {
        if (previewUrl) {
          const ok = await get().registerPreviewTarget(verifiedPreviewTarget(workspace, previewUrl));
          if (!current()) return;
          if (!ok) throw new Error('预览服务注册失败');
        } else get().bumpPreviewReload(workspace);
        set((state) => ({ buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: ready } }));
        markActivePreviewReady(sliceId, targetDir, resolvedProjectDir);
      }
    } catch (error) {
      if (!current()) return;
      const msg = error instanceof Error ? error.message : String(error);
      set((state) => ({
        buildStreamByWorkspace: {
          ...state.buildStreamByWorkspace,
          [workspace]: {
            status: 'failed',
            stages: state.buildStreamByWorkspace[workspace]?.stages ?? [],
            summary: msg,
            blockingStep: null,
            errors: [msg],
          },
        },
      }));
    } finally {
      unsubscribe();
      if (owners.get(workspace) === runtimeCurrent) owners.delete(workspace);
    }
  };
}
