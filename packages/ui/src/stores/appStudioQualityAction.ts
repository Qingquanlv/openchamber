import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import type { StoreApi } from 'zustand';
import type { AppStudioStageState } from './useAppStudioStageStore';
import { waitForRepairCompletion } from '@/lib/app-studio/waitForRepairCompletion';
import { delay } from '@/lib/timing/delay';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import { explorationBriefSchema, isQualityDigest, type IssueDecision, type JsonValue } from '@/lib/app-studio/apiSchemas';
import { dispatchBoundStudioRepair } from '@/lib/app-studio/dispatchBoundStudioRepair';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import {
  currentDecisionScope,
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

export class RepairDispatchUnconfirmedError extends Error {
  constructor(cause: unknown) {
    super('Repair dispatch unconfirmed', { cause });
    this.name = 'RepairDispatchUnconfirmedError';
  }
}

async function submitQualityReview(input: Review, onRepair: (round: number, afterOrder: number, projectDir: string, runtimeKey: string) => void) {
  const { sliceId, targetDir, digest } = input;
  const current = captureRuntimeInstance();
  const runtimeKey = getRuntimeKey();
  const scope = currentDecisionScope(targetDir, sliceId);
  if (!scope || scope.archived) throw new Error('FDA project unavailable');
  const { projectDir } = scope;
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
      let before;
      try {
        if (!result.dispatch_id || !current()) throw new Error('FDA dispatch unavailable');
        before = await appStudioApi.getInsights(targetDir, sliceId);
        const summary = before.quality_report_summary;
        if (
          !current() || before.slice_id !== sliceId || summary?.round_number !== input.round ||
          before.pending_action?.kind !== 'repair_selected_issues' ||
          summary.report_sha256 !== digest || summary.closure_state !== 'repair_required' || summary.sealed
        ) {
          throw new Error('FDA repair scope changed');
        }
        await dispatchBoundStudioRepair({
          projectDir,
          targetDir,
          sliceId,
          runtimeKey,
          dispatchId: 'quality/' + result.dispatch_id,
          text: `Delegate implementation to the implementation Agent. Repair only FDA issues ${JSON.stringify(result.fix_now)} authorized for ${sliceId} in report ${digest}. Read their evidence and retest anchors from FDA. Use fda_role_prepare for implement, delegate once, submit fda_role_complete for that attempt with seal=True and stop. Studio runs Step 6 checks, preview smoke and deep acceptance. Do not verify, approve or finalize.`,
        });
      } catch (cause) {
        throw new RepairDispatchUnconfirmedError(cause);
      }
      if (current()) onRepair(before.implementation_round, before.attempts.at(-1)?.order ?? 0, projectDir, runtimeKey);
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
    (normalizeStudioDirectory(brief.worktree_path) || brief.worktree_path) !==
      (normalizeStudioDirectory(targetDir) || targetDir)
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
      'Use the model requested in the brief. Check the actual child model from the host. Complete the prepared draft with fda_role_complete(slice_id, attempt_id, actual_model=actual_model, seal=False). Stop on failure, human input or pending decisions.',
      'Resume fda_verify(slice_id, tier="deep_acceptance") in the same worktree with the managed defaults. Dispatch each new next_role_brief once and resume until finished. Never restart the slice, classify, approve or finalize.',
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
      submitQualityReview(input, (round, afterOrder, projectDir, runtimeKey) => {
        const { sliceId, targetDir } = input;
        const workspace = resolvePreviewWorkspaceKey(sliceId, targetDir);
        const current = captureRuntimeInstance();
        const progress: DeepAcceptanceProgressState = {
          status: 'running', summary: '', stages: [{ stage: 'implement', status: 'running' }], errors: [],
        };
        set((state) => ({
          deepAcceptanceBySlice: { ...state.deepAcceptanceBySlice, [workspace]: progress },
        }));
        const pending = () => current() && get().deepAcceptanceBySlice[workspace] === progress;
        const finish = (registered: boolean) => {
          if (!pending()) return;
          set((state) => ({
            deepAcceptanceBySlice: {
              ...state.deepAcceptanceBySlice,
              [workspace]: { ...progress, status: registered ? 'idle' : 'failed', stages: [] },
            },
          }));
          if (registered) void get().runDeepAcceptance(sliceId, targetDir, projectDir);
        };
        void waitForRepairCompletion(sliceId, targetDir, round, runtimeKey, pending, afterOrder).then((completed) => {
          if (!pending()) return;
          if (completed) void get().confirmAndStartBuild(sliceId, targetDir, projectDir, finish);
          else finish(false);
        });
      }),
    openQuality: (workspace) => {
      set((state) => ({ qualityOpen: { workspace, revision: (state.qualityOpen?.revision ?? 0) + 1 } }));
      useAppStudioStore.getState().setActiveInsightsSection('report');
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
          const summary = raw.quality_report_summary ?? undefined;
          const report = raw.quality_report ?? undefined;
          if (
            !isQualityDigest(summary?.report_sha256) ||
            !summary ||
            summary.round_number <= handoff.previousRound ||
            summary.closure_state === 'repair_required' ||
            report?.slice_id !== sliceId ||
            report.round_number !== summary.round_number
          )
            continue;
          set((state) => ({
            deepAcceptanceBySlice: {
              ...state.deepAcceptanceBySlice,
              [workspace]: reduceDeepAcceptanceEvent(state.deepAcceptanceBySlice[workspace], {
                event: 'deep_acceptance_finished',
                data: {
                  passed: summary.mandatory_passed,
                  summary: report.verdict_summary,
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
