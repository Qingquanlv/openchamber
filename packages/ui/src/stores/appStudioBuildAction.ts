import type { StoreApi } from 'zustand';
import { z } from 'zod';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import { autoRepairContextSchema, previewUrlSchema } from '@/lib/app-studio/apiSchemas';
import { readSseString } from '@/lib/app-studio/appStudioUtils';
import { waitForRepairCompletion } from '@/lib/app-studio/waitForRepairCompletion';
import { dispatchBoundStudioRepair } from '@/lib/app-studio/dispatchBoundStudioRepair';
import { generateUuid } from '@/lib/uuid';
import { useAppStudioStore } from './useAppStudioStore';
import type { AppStudioStageState } from './useAppStudioStageStore';
import {
  initialBuildProgress, markActivePreviewReady, verifiedPreviewTarget, resolvePreviewWorkspaceKey,
  reduceBuildStreamEvent, findProjectDirForTarget, type SliceBuildProgressState,
} from './appStudioStageHelpers';

const pendingStageActionSchema = z.object({
  kind: z.string().optional(),
  target_role: z.string().nullable().optional(),
  tool_or_endpoint: z.string().nullable().optional(),
  reason: z.string().optional(),
});

const stageProgressStepsSchema = z.array(z.object({
  stage: z.string(),
  status: z.string(),
}));

interface AwaitingAgentStageInfo {
  blockingStep: string;
  targetRole: string | null;
  reason: string;
  steps: ReadonlyArray<{ stage: string; status: string }>;
}

function buildAwaitingAgentStagePrompt(sliceId: string, stage: AwaitingAgentStageInfo): string {
  const clarifyStep = stage.steps.find((entry) => entry.stage === 'clarify');
  if (
    stage.blockingStep === 'clarify' ||
    (clarifyStep && clarifyStep.status !== 'passed' && clarifyStep.status !== 'skipped')
  ) {
    return [
      `用户已确认页面原型（门禁 1 已通过，slice_id: ${sliceId}）。请基于已确认的页面原型在当前 worktree 中连续完成完整系统架构设计与契约评审：`,
      `1. 阅读 .fda/drafts/${sliceId}/prototype/index.html 并调用 fda_inspect_defs(slice_id="${sliceId}")。`,
      `2. 反推并编写 .fda/drafts/${sliceId}/intent.json，调用 fda_compile_intent(slice_id="${sliceId}") 与 fda_check(slice_id="${sliceId}", stage="clarify") 验证通过。`,
      `3. 调用 fda_confirm_s0(slice_id="${sliceId}") 封存 S0 架构。`,
      `4. 调用 fda_ignite(slice_id="${sliceId}", auto_prepare=True) 准备隔离运行环境。`,
      `5. 派发 spec-author 完成立骨架（skeleton + fda_materialize_skeleton）与生成契约和时序用例（*.case.yaml）。`,
      `6. 派发只读 reviewer 完成契约评审（spec-review）；评审通过后汇报可审阅的系统架构、接口契约与时序用例，停在门禁 2 等待用户确认生成代码。`,
    ].join('\n');
  }
  const specStep = stage.steps.find((entry) => entry.stage === 'spec' || entry.stage === 'repro');
  const reviewStep = stage.steps.find((entry) => entry.stage === 'spec-review');
  if (specStep?.status === 'waiting' && (!reviewStep || reviewStep.status === 'passed')) {
    const isRepro = specStep.stage === 'repro';
    return [
      `${isRepro ? '用户已确认复现用例并开始修复' : '架构设计与契约用例已确认，请封存并开始生成代码与自测'}（slice_id: ${sliceId}）。请按 FDA 工作流在当前 worktree 中继续推进：`,
      `1. 调用 fda_check(slice_id="${sliceId}", stage="${specStep.stage}", seal=True, red_check=True) ${isRepro ? '锁定复现并验证红灯' : '封存契约与用例并验证红灯'}。`,
      `2. 调用 fda_ignite(slice_id="${sliceId}", before_implementation=True) 检查隔离运行环境。`,
      `3. 派发 implement 完成${isRepro ? '修复' : '前后端代码实现'}与自测（fda_validate_defs、fda_run_ut），并调用 fda_role_complete(..., seal=True)。`,
      `4. 运行 fda_verify(slice_id="${sliceId}", tier="fast_api") 完成预览冒烟验证。`,
    ].join('\n');
  }
  if (stage.blockingStep === 'spec-review' || (specStep?.status === 'passed' && reviewStep && reviewStep.status !== 'passed')) {
    return [
      `契约与用例草稿已生成，等待独立评审（slice_id: ${sliceId}）。请按 FDA 工作流在当前 worktree 中继续推进：`,
      `1. 派发只读 reviewer 完成契约评审（spec-review）；如评审发现阻塞问题，派发 spec-author 修复后重评直到通过。`,
      `2. 评审通过后汇报可审阅的契约与时序用例，并等待用户确认锁定。`,
    ].join('\n');
  }
  if (stage.blockingStep === 'implement' || stage.targetRole === 'implement') {
    return [
      `契约与用例已就绪（slice_id: ${sliceId}）。请按 FDA 工作流推进：`,
      `1. 先调用 fda_ignite(slice_id="${sliceId}", before_implementation=True) 检查运行环境。`,
      `2. 派发 implement 完成前后端代码实现与自测（fda_validate_defs、fda_run_ut），并调用 fda_role_complete(..., seal=True)。`,
      `3. 运行 fda_verify(slice_id="${sliceId}", tier="fast_api") 完成预览冒烟验证。`,
    ].join('\n');
  }
  if (['ignite', 'skeleton', 'spec', 'repro'].includes(stage.blockingStep) || stage.targetRole === 'spec-author') {
    return [
      `S0 需求与原型架构已确认并封存（slice_id: ${sliceId}）。请按 FDA 工作流在当前 worktree 中继续推进：`,
      `1. 如尚未完成环境点火，先调用 fda_ignite(slice_id="${sliceId}", auto_prepare=True) 准备隔离运行环境。`,
      `2. 派发 spec-author 完成立骨架（skeleton + fda_materialize_skeleton）与生成契约和时序用例（*.case.yaml）。`,
      `3. 派发只读 reviewer 完成契约评审（spec-review），完成后汇报可审阅的契约与时序用例并等待确认锁定。`,
    ].join('\n');
  }
  return `当前构建流程等待推进下一阶段（slice_id: ${sliceId}，阶段：${stage.blockingStep}${stage.reason ? `，说明：${stage.reason}` : ''}）。请按 FDA 工作流继续执行。`;
}

export function createStudioBuildAction(
  set: StoreApi<AppStudioStageState>['setState'], get: StoreApi<AppStudioStageState>['getState'],
): AppStudioStageState['confirmAndStartBuild'] {
  const owners = new Map<string, () => boolean>();
  return async (sliceId, targetDir, projectDir, onPreview) => {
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
    let awaitingStage: AwaitingAgentStageInfo | undefined;
    let stageSteps: ReadonlyArray<{ stage: string; status: string }> = [];
    let registered = false;
    let delegated = false;
    let finished = false;
    let previewUrl: string | undefined;
    let verified: SliceBuildProgressState | undefined;
    try {
      await appStudioApi.buildSliceStream(sliceId, { targetDir, confirmS0: true }, (event) => {
        if (!current()) return;
        if (event.event === 'stage_progress') {
          const parsedSteps = stageProgressStepsSchema.safeParse(event.data.steps);
          if (parsedSteps.success) stageSteps = parsedSteps.data;
        }
        if (event.event === 'build_finished') {
          finished = true;
          const parsed = autoRepairContextSchema.safeParse(event.data.auto_repair_context);
          if (parsed.success && parsed.data.slice_id === sliceId) repair = parsed.data;
          if (event.data.preview_ready === true) previewUrl = previewUrlSchema.safeParse(event.data.preview_url).data;
          if (event.data.status === 'awaiting_agent_stage') {
            const pending = pendingStageActionSchema.safeParse(event.data.pending_action);
            awaitingStage = {
              blockingStep: readSseString(event.data, 'blocking_step') || 'ignite',
              targetRole: pending.success ? (pending.data.target_role ?? null) : null,
              reason: (pending.success && pending.data.reason) || readSseString(event.data, 'summary') || '',
              steps: stageSteps,
            };
          }
        }
        const progress = reduceBuildStreamEvent(get().buildStreamByWorkspace[workspace], event);
        verified = event.event === 'build_finished' && progress.status === 'preview_ready' ? progress : undefined;
        if (!verified) set((state) => ({ buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: progress } }));

      });

      if (!current()) return;
      if (!finished) throw new Error('FDA stream interrupted');
      if (resolvedProjectDir) {
        await useAppStudioStore.getState().loadProjectRequirements(resolvedProjectDir, { force: true });
      }
      if (!current()) return;
      if (awaitingStage && !repair && resolvedProjectDir) {
        await dispatchBoundStudioRepair({
          projectDir: resolvedProjectDir,
          targetDir,
          sliceId,
          runtimeKey,
          dispatchId: `stage/${sliceId}/${awaitingStage.blockingStep}/${generateUuid()}`,
          text: buildAwaitingAgentStagePrompt(sliceId, awaitingStage),
        });
        return;
      }
      if (repair?.next_action === 'delegate_implement' && resolvedProjectDir) {
        await dispatchBoundStudioRepair({
          projectDir: resolvedProjectDir, targetDir, sliceId, runtimeKey,
          dispatchId: `preview/${repair.implementation_round}`,
          text: `Delegate the repair to the implementation Agent. Call fda_role_complete for the attempt with seal=True and stop. Studio resumes checks and preview smoke. Do not run verification.\n${JSON.stringify(repair)}`,
        });
        if (!current()) return;
        const { implementation_round: round, failed_stage: failedStage } = repair;
        const failedBuild = get().buildStreamByWorkspace[workspace];
        const pendingRepair = { round, targetDir, runtimeKey };
        set((state) => ({
          buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: {
            ...failedBuild, pendingRepair,
            summary: `${failedStage} 失败，已派发返修，等待实施完成`,
          } },
        }));
        const pending = () => runtimeCurrent() && get().buildStreamByWorkspace[workspace]?.pendingRepair === pendingRepair;
        delegated = true;
        void waitForRepairCompletion(sliceId, targetDir, round, runtimeKey, pending).then((completed) => {
          if (completed && pending()) {
            void get().confirmAndStartBuild(sliceId, targetDir, resolvedProjectDir, onPreview);
            return;
          }
          if (pending()) {
            set((state) => ({
              buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: failedBuild },
            }));
          }
          onPreview?.(false);
        });
        return;
      }
      const ready = verified;
      if (ready) {
        if (previewUrl) {
          const ok = await get().registerPreviewTarget(verifiedPreviewTarget(workspace, previewUrl));
          if (!current()) return;
          if (!ok) throw new Error('预览服务注册失败');
        } else if (onPreview) throw new Error('预览服务注册失败');
        else get().bumpPreviewReload(workspace);
        set((state) => ({ buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: ready } }));
        markActivePreviewReady(sliceId, targetDir, resolvedProjectDir);
        registered = true;
        if (!onPreview && current()) void get().runDeepAcceptance(sliceId, targetDir, resolvedProjectDir);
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
      if (!delegated && runtimeCurrent()) onPreview?.(registered);
    }
  };
}
