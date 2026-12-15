import type { StoreApi } from 'zustand';
import type { AppStudioStageState } from './useAppStudioStageStore';
import { delay } from '@/lib/timing/delay';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import { explorationBriefSchema, type IssueDecision, type JsonValue } from '@/lib/app-studio/apiSchemas';
import { dispatchBoundStudioRepair } from '@/lib/app-studio/dispatchBoundStudioRepair';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import {
  findProjectDirForTarget,
  resolvePreviewWorkspaceKey,
  reduceDeepAcceptanceEvent,
  type DeepAcceptanceProgressState,
} from './appStudioStageHelpers';
import { useAppStudioStore } from './useAppStudioStore';

export type Review = { round: number; sliceId: string; targetDir: string; digest: string } & (
  | { decisions: IssueDecision[] }
  | { reason: string }
);

async function submitQualityReview(input: Review, onRepair: () => void) {
  const { sliceId, targetDir, digest } = input;
  const current = captureRuntimeInstance();
  const runtimeKey = getRuntimeKey();
  const projectDir = findProjectDirForTarget(targetDir);
  if (!projectDir) throw new Error('FDA project unavailable');
  if ('reason' in input) {
    const approval = await appStudioApi.approveReport(sliceId, targetDir, digest, input.reason);
    if (approval.report_sha256 !== digest) throw new Error('FDA approval mismatch');
  } else {
    const result = await appStudioApi.decideIssues(sliceId, targetDir, digest, input.decisions);
    const expected = new Set(
      input.decisions.filter((item) => item.decision === 'fix_now').map((item) => item.issue_id),
    );
    if (
      result.slice_id !== sliceId ||
      result.report_sha256 !== digest ||
      result.fix_now.length !== expected.size ||
      !result.fix_now.every((id) => expected.delete(id))
    ) {
      throw new Error('FDA authorization mismatch');
    }
    if (result.fix_now.length) {
      if (!result.dispatch_id || !current()) throw new Error('FDA dispatch unavailable');
      await dispatchBoundStudioRepair({
        projectDir,
        targetDir,
        sliceId,
        runtimeKey,
        dispatchId: 'quality/' + result.dispatch_id,
        text: `Delegate implementation to the implementation Agent. Repair only FDA issues ${JSON.stringify(result.fix_now)} authorized for ${sliceId} in report ${digest}. Read their evidence and retest anchors from FDA. Follow the authorized implementation route, then rerun Step 6 checks, preview smoke and all applicable deep acceptance stages. Do not approve or finalize.`,
      });
      if (current()) onRepair();
    }
  }
  if (current()) await useAppStudioStore.getState().loadProjectRequirements(projectDir, { force: true });
}

async function dispatchExploration(
  value: JsonValue | undefined,
  projectDir: string | null,
  targetDir: string,
  sliceId: string,
  current: () => boolean,
) {
  const parsed = explorationBriefSchema.safeParse(value);
  if (!parsed.success || !projectDir)
    throw new Error('Missing FDA Step 9 assignment or project. Check the bound main session.');
  const brief = parsed.data;
  if (
    brief.slice_id !== sliceId ||
    brief.worktree_path !== targetDir ||
    brief.stage !== (brief.role === 'explore' ? 'exploratory' : brief.role)
  ) {
    throw new Error('FDA Step 9 assignment mismatch');
  }
  const runtimeKey = getRuntimeKey();
  const before = await appStudioApi.getInsights(targetDir, sliceId);
  const pending = before.attempts.find((a) => a.session_id === brief.attempt_id);
  if (
    !current() ||
    before.slice_id !== sliceId ||
    pending?.state !== 'running' ||
    pending.order !== brief.attempt_order ||
    pending.role !== brief.role ||
    pending.stage !== brief.stage
  )
    throw new Error('Stale FDA Step 9 assignment');
  await dispatchBoundStudioRepair({
    projectDir,
    targetDir,
    sliceId,
    runtimeKey,
    dispatchId: 'exploration/' + brief.attempt_id,
    text: [
      'Continue the already prepared FDA Step 9 attempt. Delegate its exact prompt to the named host specialist once, respecting its tool and write limits. Do not prepare this attempt again.',
      JSON.stringify(brief),
      'Submit its exact response via fda_role_complete(slice_id, attempt_id, exploration_response=output), with actual_model when known. Follow exploration.next_role_brief the same way. Stop on failure, human input or pending decisions.',
      'Once the cycle completes, resume fda_verify(slice_id, tier="deep_acceptance") to refresh delivery status. Never classify, approve or finalize.',
    ].join('\n'),
  });
  return { attemptId: brief.attempt_id, previousRound: before.quality_report_summary?.round_number ?? 0 };
}

export function createStudioQualityActions(
  set: StoreApi<AppStudioStageState>['setState'],
  get: StoreApi<AppStudioStageState>['getState'],
): Pick<AppStudioStageState, 'submitQualityReview' | 'openQuality' | 'runDeepAcceptance'> {
  return {
    submitQualityReview: (input) =>
      submitQualityReview(input, () => {
        const { sliceId, targetDir, round, digest } = input;
        const workspace = resolvePreviewWorkspaceKey(sliceId, targetDir);
        const projectDir = findProjectDirForTarget(targetDir);
        const current = captureRuntimeInstance();
        const publish = (
          status: DeepAcceptanceProgressState['status'],
          summary: string,
          stages: DeepAcceptanceProgressState['stages'],
        ) => {
          set((state) => ({
            deepAcceptanceBySlice: {
              ...state.deepAcceptanceBySlice,
              [workspace]: { status, summary, stages, errors: [] },
            },
          }));
        };
        publish('running', '', [{ stage: 'implement', status: 'running' }]);
        const watch = async () => {
          while (current() && get().deepAcceptanceBySlice[workspace]?.status === 'running') {
            await delay(2500);
            if (!current()) return;
            const data = await appStudioApi.getInsights(targetDir, sliceId);
            if (!current()) return;
            if (data.slice_id !== sliceId) throw new Error('FDA slice mismatch');
            const summary = data.quality_report_summary;
            if (
              !summary?.report_sha256 ||
              summary.report_sha256 === digest ||
              summary.round_number <= round ||
              data.quality_report?.round_number !== summary.round_number ||
              data.quality_report.slice_id !== sliceId
            ) {
              const live = data.attempts.filter((a) => a.state === 'running');
              if (live.length)
                publish(
                  'running',
                  '',
                  live.map((a) => ({ stage: a.role, status: 'running' })),
                );
              continue;
            }
            publish(summary.mandatory_passed ? 'passed' : 'failed', data.quality_report.verdict_summary, []);
            const studio = useAppStudioStore.getState();
            if (resolvePreviewWorkspaceKey(studio.activeSliceId, studio.activeTargetDirectory) === workspace)
              get().openQuality(workspace);
            if (projectDir) await studio.loadProjectRequirements(projectDir, { force: true });
            return;
          }
        };
        void watch().catch((cause: unknown) => {
          if (current()) publish('failed', String(cause), []);
        });
      }),
    openQuality: (workspace) => {
      set((state) => ({ qualityOpen: { workspace, revision: (state.qualityOpen?.revision ?? 0) + 1 } }));
      useAppStudioStore.getState().setActiveStageTab('insights');
    },
    runDeepAcceptance: async (sliceId, targetDir, projectDir) => {
      if (!sliceId || !targetDir) return;
      const workspace = resolvePreviewWorkspaceKey(sliceId, targetDir);
      const current = captureRuntimeInstance();
      const resolvedProjectDir = projectDir ?? findProjectDirForTarget(targetDir);
      if (get().deepAcceptanceBySlice[workspace]?.status === 'running') return;
      set((state) => ({
        finalizeErrorBySlice: { ...state.finalizeErrorBySlice, [workspace]: null },
        deepAcceptanceBySlice: {
          ...state.deepAcceptanceBySlice,
          [workspace]: {
            status: 'running',
            stages: [],
            summary: '',
            errors: [],
          },
        },
      }));

      try {
        let waiting = false;
        let assignment: JsonValue | undefined;
        let finished = false;
        await appStudioApi.deepAcceptanceStream(sliceId, { targetDir }, (event) => {
          if (!current()) return;
          if (event.event === 'deep_acceptance_finished') {
            assignment = event.data.next_role_brief;
            waiting = event.data.awaiting_exploration === true || assignment != null;
            finished = true;
          }
          set((state) => ({
            deepAcceptanceBySlice: {
              ...state.deepAcceptanceBySlice,
              [workspace]: reduceDeepAcceptanceEvent(state.deepAcceptanceBySlice[workspace], event),
            },
          }));
        });

        if (!current()) return;
        if (!finished) throw new Error('FDA stream interrupted');
        const handoff = waiting
          ? await dispatchExploration(assignment, resolvedProjectDir, targetDir, sliceId, current)
          : null;
        const watching = () => current() && get().deepAcceptanceBySlice[workspace]?.status === 'running';
        const reportReadError = (message: string) => {
          set((state) => ({
            deepAcceptanceBySlice: {
              ...state.deepAcceptanceBySlice,
              [workspace]: {
                ...state.deepAcceptanceBySlice[workspace],
                summary: message,
                errors: message ? [message] : [],
              },
            },
          }));
        };
        while (handoff) {
          await delay(2500);
          if (!watching()) return;
          let raw;
          try {
            raw = await appStudioApi.getInsights(targetDir, sliceId);
          } catch (error) {
            if (!watching()) return;
            reportReadError(error instanceof Error ? error.message : String(error));
            continue;
          }
          if (!watching()) return;
          if (raw.slice_id !== sliceId) throw new Error('FDA slice mismatch');
          const attempt = raw.attempts.find((a) => a.session_id === handoff.attemptId);
          if (attempt?.state === 'failed')
            throw new Error('Step 9 failed. Check the bound main session.');
          if (get().deepAcceptanceBySlice[workspace]?.errors.length) reportReadError('');
          if (!attempt || raw.attempts.some((a) => a.state === 'running')) continue;
          const summary = raw.quality_report_summary;
          if (
            !summary?.report_sha256 ||
            summary.round_number <= handoff.previousRound ||
            summary.closure_state === 'repair_required' ||
            raw.quality_report?.slice_id !== sliceId ||
            raw.quality_report.round_number !== summary.round_number
          )
            continue;
          set((state) => ({
            deepAcceptanceBySlice: {
              ...state.deepAcceptanceBySlice,
              [workspace]: reduceDeepAcceptanceEvent(state.deepAcceptanceBySlice[workspace], {
                event: 'deep_acceptance_finished',
                data: {
                  passed: summary.mandatory_passed,
                  summary: raw.quality_report?.verdict_summary ?? '',
                },
              }),
            },
          }));
          break;
        }
        const studio = useAppStudioStore.getState();
        if (
          current() &&
          resolvePreviewWorkspaceKey(studio.activeSliceId, studio.activeTargetDirectory) === workspace
        ) {
          get().openQuality(workspace);
        }
        if (current() && resolvedProjectDir) {
          await useAppStudioStore.getState().loadProjectRequirements(resolvedProjectDir, { force: true });
        }
      } catch (error) {
        if (!current()) return;
        const msg = error instanceof Error ? error.message : String(error);
        set((state) => ({
          deepAcceptanceBySlice: {
            ...state.deepAcceptanceBySlice,
            [workspace]: {
              status: 'failed',
              stages: state.deepAcceptanceBySlice[workspace]?.stages ?? [],
              summary: msg,
              errors: [msg],
            },
          },
        }));
      }
    },
  };
}
