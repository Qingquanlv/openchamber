import React from 'react';
import { currentWorkflowStep } from '@/components/app-studio/insights/workflowProgress';
import type { RequirementSliceItemV1 } from '@/lib/app-studio/apiSchemas';
import type { DeepAcceptanceProgressState, SliceBuildProgressState } from '@/stores/appStudioStageHelpers';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import type { ParsedRunInsights } from './useAppStudioRunInsights';

type StreamResult = SliceBuildProgressState | DeepAcceptanceProgressState;
const superseded = new WeakSet<StreamResult>();

function usePriorResult(stream: StreamResult | undefined, data: ParsedRunInsights | null) {
  const [receipt, setReceipt] = React.useState({ stream, before: stream ? data : null });
  if (receipt.stream !== stream || (stream && !receipt.before && data)) {
    setReceipt({ stream, before: stream ? data : null });
  }
  return stream && stream === receipt.stream ? receipt.before : null;
}

function stepAdvanced(before: ParsedRunInsights, data: ParsedRunInsights, stage: string) {
  const current = data.workflowSteps.find((step) => step.stage === stage);
  if (!current || (current.status !== 'passed' && current.status !== 'failed')) return false;
  const prior = before.workflowSteps.find((step) => step.stage === stage);
  return !prior || prior.status !== current.status || current.attempt_count > prior.attempt_count ||
    (current.attempt_orders?.at(-1) ?? 0) > (prior.attempt_orders?.at(-1) ?? 0) ||
    Boolean(current.ended_at && current.ended_at !== prior.ended_at);
}

interface StreamOptions {
  workspace: string;
  activeProjectPath: string | null;
  revision: number;
  insightsEnabled: boolean;
  requirement?: RequirementSliceItemV1;
  build?: SliceBuildProgressState;
  acceptance?: DeepAcceptanceProgressState;
  building: boolean;
  checking: boolean;
  canReconcile: boolean;
  data: ParsedRunInsights | null;
  refresh: () => void;
}

export function useAppStudioStreamResults({
  workspace, activeProjectPath, revision, insightsEnabled, requirement, build, acceptance,
  building, checking, canReconcile, data, refresh,
}: StreamOptions) {
  const loadProjectRequirements = useAppStudioStore((state) => state.loadProjectRequirements);
  const report = data?.qualityReport;
  const summary = data?.qualityReportSummary;
  const buildResult = build?.status === 'failed' || build?.status === 'awaiting_agent_stage' ? build : undefined;
  const deepResult = acceptance?.status === 'failed' ? acceptance : undefined;
  const priorBuild = usePriorResult(buildResult, data);
  const priorDeep = usePriorResult(deepResult, data);
  const blockedAt = buildResult?.blockingStep || buildResult?.stages.find((entry) =>
    entry.status === 'failed' || entry.status === 'running')?.stage || 'implement';
  const buildSettled = canReconcile && priorBuild && data && (
    (buildResult?.status === 'awaiting_agent_stage' && data.workflowSteps.some((step) =>
      step.stage === blockedAt && (step.status === 'running' || (step.status === 'passed' && requirement?.fast_verify_passed)))) ||
    stepAdvanced(priorBuild, data, blockedAt) ||
    (data.previewChecks[blockedAt] === 'passed' && (priorBuild.previewChecks[blockedAt] !== 'passed' ||
      data.implementationRound > priorBuild.implementationRound)) ||
    (data.implementationRound > priorBuild.implementationRound && requirement?.fast_verify_passed)
  );
  const failedStage = deepResult?.stages.some((stage) => stage.status === 'failed');
  const newReport = report && summary && summary.report_sha256 !== priorDeep?.qualityReportSummary?.report_sha256 &&
    (!summary.mandatory_passed || (summary.sealed && requirement?.deep_acceptance_passed));
  const deepSettled = canReconcile && priorDeep && data && (newReport ||
    (!failedStage && !report && !data.hasExploreBrief &&
      (stepAdvanced(priorDeep, data, 'verify') || stepAdvanced(priorDeep, data, 'exploratory'))));
  React.useEffect(() => {
    if (buildResult && buildSettled) superseded.add(buildResult);
    if (deepResult && deepSettled) superseded.add(deepResult);
  }, [buildResult, buildSettled, deepResult, deepSettled]);
  const terminalBuild = buildResult && !buildSettled && !superseded.has(buildResult) && !checking ? buildResult : undefined;
  const terminalDeep = deepResult && !deepSettled && !superseded.has(deepResult) && !building ? deepResult : undefined;
  const interruption = !building && !checking && [terminalDeep, terminalBuild].find((stream) =>
    stream?.status === 'failed' && !stream.stages.some((entry) => entry.status === 'failed') &&
    (stream.summary === 'FDA stream interrupted' || stream.errors.length || stream.stages.some((entry) => entry.status === 'running')));
  const interrupted = !interruption ? undefined : interruption === terminalDeep ? 'deep' : 'build';

  const previous = React.useRef({ workspace, building, checking, revision });
  React.useEffect(() => {
    const last = previous.current;
    previous.current = { workspace, building, checking, revision };
    if (workspace !== last.workspace || !(last.building && !building || last.checking && !checking)) return;
    if (last.revision === revision && insightsEnabled) refresh();
    if (interrupted && activeProjectPath) void loadProjectRequirements(activeProjectPath, { force: true });
  }, [activeProjectPath, insightsEnabled, building, checking, interrupted, loadProjectRequirements, refresh, revision, workspace]);

  const liveStageSignature = React.useMemo(() => {
    if (!data) return null;
    const current = currentWorkflowStep(data.workflowSteps);
    return `${data.sliceId ?? ''}:${data.lifecycle}:${current?.stage ?? ''}:${current?.status ?? ''}:${data.attempts.length}`;
  }, [data]);
  const lastSyncedSignatureRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!liveStageSignature || !activeProjectPath) return;
    if (lastSyncedSignatureRef.current === null) {
      lastSyncedSignatureRef.current = liveStageSignature;
      return;
    }
    if (lastSyncedSignatureRef.current !== liveStageSignature) {
      lastSyncedSignatureRef.current = liveStageSignature;
      void loadProjectRequirements(activeProjectPath, { force: true });
    }
  }, [activeProjectPath, liveStageSignature, loadProjectRequirements]);

  return { terminalBuild, terminalDeep, interrupted } as const;
}
