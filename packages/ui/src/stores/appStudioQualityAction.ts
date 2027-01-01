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

export class DiagnosisIncompleteError extends Error {}

type Decision = Extract<Review, { decisions: IssueDecision[] }>;

async function diagnose(
  input: Decision, projectDir: string, runtimeKey: string, current: () => boolean,
  result: Awaited<ReturnType<typeof appStudioApi.decideIssues>>,
) {
  const { sliceId, targetDir, digest, round } = input;
  const ids = input.decisions.filter((d) => d.decision === 'fix_now').map((d) => d.issue_id);
  const scope = new Set(ids);
  if (!ids.length || !result.diagnosis_id || !result.diagnosis_round || result.dispatch_id || result.fix_now.length ||
      result.slice_id !== sliceId || result.report_sha256 !== digest ||
      result.diagnosis_ids?.length !== ids.length || !result.diagnosis_ids.every((id) => scope.delete(id))) {
    throw new DiagnosisIncompleteError();
  }
  const read = async () => {
    const data = await appStudioApi.getInsights(targetDir, sliceId);
    const summary = data.quality_report_summary;
    if (!current() || data.slice_id !== sliceId || summary?.report_sha256 !== digest ||
        summary.round_number !== round || summary.sealed || summary.closure_state !== 'awaiting_decision' ||
        data.lifecycle === 'paused') throw new DiagnosisIncompleteError();
    return data;
  };
  const before = await read();
  const order = before.attempts.at(-1)?.order ?? 0;
  const running = before.attempts.find((a) => a.state === 'running');
  if (running && running.stage !== 'issue-analysis') throw new DiagnosisIncompleteError();
  if (!running) {
    await dispatchBoundStudioRepair({
      projectDir, targetDir, sliceId, runtimeKey,
      dispatchId: 'diagnose/' + result.diagnosis_id,
      retryUnstartedAfterMs: 120_000,
      text: [
        `Diagnose the current failed FDA verification of ${sliceId} for quality round ${round}, report ${digest}.`,
        'Stop if the report changed. Use fda_role_prepare with role troubleshooter for issue-analysis only.',
        'Check that the stage is issue-analysis. Delegate its exact brief once, use isolated diagnostics and finish the attempt with fda_role_complete using the actual model.',
        'On success call fda_route once and stop. Studio handles the user selection and any subsequent repair.',
        'Do not edit code, change tests, decide issues, grant budget, approve, verify or finalize.',
      ].join(' '),
    });
  }
  const startBy = Date.now() + 120_000;
  const deadline = Date.now() + 15 * 60_000;
  let routeBy = deadline;
  while (current() && Date.now() < deadline) {
    const data = await read();
    const attempt = data.attempts.find((a) => a.stage === 'issue-analysis' &&
      (a.order > order || a.session_id === running?.session_id));
    if ((!attempt && Date.now() >= startBy) || attempt?.state === 'failed') break;
    if (attempt?.state === 'completed') routeBy = Math.min(routeBy, Date.now() + 120_000);
    if (Date.now() >= routeBy) break;
    if (attempt?.state === 'completed' && data.diagnosis_route && data.diagnosis_round === result.diagnosis_round) {
      if (!['fix_code', 'repair_adapter'].includes(data.diagnosis_route)) break;
      return;
    }
    await delay(2500);
  }
  throw new DiagnosisIncompleteError();
}

async function submitQualityReview(input: Review, onRepair: (round: number, afterOrder: number, projectDir: string, runtimeKey: string, adapter: boolean) => void) {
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
    const decide = () => appStudioApi.decideIssues(sliceId, targetDir, digest, input.decisions);
    let result = await decide();
    if (result.action === 'diagnose') {
      try {
        await diagnose(input, projectDir, runtimeKey, current, result);
      } catch (cause) {
        throw new DiagnosisIncompleteError('Diagnosis incomplete', { cause });
      }
      if (!current()) return;
      const latest = currentDecisionScope(targetDir, sliceId);
      if (!latest || latest.archived || latest.projectDir !== projectDir) throw new DiagnosisIncompleteError();
      result = await decide();
      if (result.action === 'diagnose') throw new DiagnosisIncompleteError();
    }
    const adapter = result.action === 'repair_adapter';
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
          (adapter
            ? before.pending_action?.kind !== 'awaiting_agent_stage' || before.pending_action.target_role !== 'troubleshooter' || before.diagnosis_route !== 'repair_adapter'
            : before.pending_action?.kind !== 'repair_selected_issues') ||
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
          text: adapter
            ? `Use fda_role_prepare for troubleshooter on ${sliceId} for the authorized adapter repair in report ${digest}. Confirm the prepared stage is verify. Delegate that brief once, write only the scoped adapter candidate and call fda_role_complete with seal=False. Stop. Studio reruns verification. Do not edit the product or sealed specs, approve, grant budget or finalize.`
            : `Delegate implementation to the implementation Agent. Repair only FDA issues ${JSON.stringify(result.fix_now)} authorized for ${sliceId} in report ${digest}. Read their evidence and retest anchors from FDA. Use fda_role_prepare for implement, delegate once, submit fda_role_complete for that attempt with seal=True and stop. Studio runs Step 6 checks, preview smoke and deep acceptance. Do not verify, approve or finalize.`,
        });
      } catch (cause) {
        throw new RepairDispatchUnconfirmedError(cause);
      }
      if (current()) onRepair(before.implementation_round, before.attempts.at(-1)?.order ?? 0, projectDir, runtimeKey, adapter);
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
      'Resume fda_verify(slice_id, tier="deep_acceptance") in the same worktree with the managed defaults. Dispatch each new next_role_brief once and resume until finished.',
      'Only if FDA explicitly returns repair_required for automatically promoted Step 9 bugs, delegate implement for that batch and complete it with seal=True, then resume managed verification within the existing budget. Stop for all human decisions. Never restart the slice, classify, grant budget, approve or finalize.',
    ].join('\n'),
  });
  return { attemptId: brief.attempt_id, previousRound: before.quality_report_summary?.round_number ?? 0,
    previousDigest: before.quality_report_summary?.report_sha256 };
}

export function createStudioQualityActions(
  set: StoreApi<AppStudioStageState>['setState'],
  get: StoreApi<AppStudioStageState>['getState'],
): Pick<AppStudioStageState, 'submitQualityReview' | 'openQuality' | 'runDeepAcceptance'> {
  return {
    submitQualityReview: (input) =>
      submitQualityReview(input, (round, afterOrder, projectDir, runtimeKey, adapter) => {
        const { sliceId, targetDir } = input;
        const workspace = resolvePreviewWorkspaceKey(sliceId, targetDir);
        const current = captureRuntimeInstance();
        const progress: DeepAcceptanceProgressState = {
          status: 'running', summary: '', stages: [{ stage: adapter ? 'verify' : 'implement', status: 'running' }], errors: [],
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
        void waitForRepairCompletion(sliceId, targetDir, round, runtimeKey, pending, afterOrder, adapter ? input.digest : undefined).then((completed) => {
          if (!pending()) return;
          if (adapter) finish(completed);
          else if (completed) void get().confirmAndStartBuild(sliceId, targetDir, projectDir, finish);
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
        const until = Date.now() + 45 * 60_000;
        while (handoff) {
          if (Date.now() >= until) throw new Error('Step 9 did not finish. Check the bound main session.');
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
          const last = raw.attempts.at(-1);
          if (raw.lifecycle === 'paused' || attempt?.state === 'failed' ||
              (attempt && last && last.order > attempt.order && last.state === 'failed'))
            throw new Error('Step 9 failed. Check the bound main session.');
          if (get().deepAcceptanceBySlice[workspace]?.errors.length) reportReadError('');
          if (!attempt || raw.attempts.some((a) => a.state === 'running')) continue;
          const summary = raw.quality_report_summary ?? undefined;
          const report = raw.quality_report ?? undefined;
          if (
            !isQualityDigest(summary?.report_sha256) ||
            !summary ||
            (summary.round_number <= handoff.previousRound &&
              !(summary.round_number === 0 && summary.sealed && summary.report_sha256 !== handoff.previousDigest)) ||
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
