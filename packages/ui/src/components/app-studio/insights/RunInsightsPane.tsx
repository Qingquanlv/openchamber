import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { AppStudioApiError } from '@/lib/app-studio/apiClient';
import { RepairDispatchUnconfirmedError, type Review } from '@/stores/appStudioQualityAction';
import { useI18n } from '@/lib/i18n';
import { useAppStudioStageStore, resolvePreviewWorkspaceKey } from '@/stores/useAppStudioStageStore';
import React from 'react';
import { Tabs } from '@base-ui/react/tabs';
import { StudioSections } from '../StudioSections';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppStudioRunInsights, type ParsedRunInsights } from '@/hooks/useAppStudioRunInsights';
import { useEffectiveStudioScope } from '@/hooks/useEffectiveStudioScope';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import { TestsHubPane } from '../tests-hub/TestsHubPane';
import { currentWorkflowStep } from './workflowProgress';
import { EvalMetricsView } from './EvalMetricsView';
import { INSIGHTS_NAV_ITEMS, visibleSection } from './insightsModel';
import { QualityReportView } from './QualityReportView';
import { RetroLedgerView } from './RetroLedgerView';
import { isQualityDigest } from '@/lib/app-studio/apiSchemas';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { groupRun } from './runOverview';
import { RunOverviewView } from './RunOverviewView';
import { WorkflowTimelineView } from './WorkflowTimelineView';

function useOptionalSessionBusy(sessionId: string | null, directory: string | null): boolean {
  const runtime = React.useContext(SyncRuntimeContext);
  const store = React.useMemo(() => {
    if (!runtime || !sessionId) return null;
    const dir = directory || runtime.currentDirectory.get();
    return dir ? runtime.childStores.ensureChild(dir, { bootstrap: false }) : null;
  }, [directory, runtime, sessionId]);
  const subscribe = React.useCallback(
    (notify: () => void) => {
      if (!store || !sessionId) return () => undefined;
      return store.subscribe((state, previous) => {
        if (state.session_status?.[sessionId] !== previous.session_status?.[sessionId]) notify();
      });
    },
    [sessionId, store],
  );
  const getSnapshot = React.useCallback(
    () => (store && sessionId ? store.getState().session_status?.[sessionId] : undefined),
    [sessionId, store],
  );
  const status = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return status?.type === 'busy' || status?.type === 'retry';
}

// The store retains terminal entries for other surfaces. Once newer evidence replaces one,
// reopening Insights must not restore that obsolete result. Each event creates a new object.
const superseded = new WeakSet<object>();

function usePriorResult(stream: object | undefined, data: ParsedRunInsights | null) {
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

type ReviewFailure = 'dispatchUnknown' | 'decisionUnknown' | 'staleReport' | 'rejected';

function reviewFailure(cause: unknown): ReviewFailure {
  if (cause instanceof RepairDispatchUnconfirmedError) return 'dispatchUnknown';
  if (!(cause instanceof AppStudioApiError) || ![409, 422].includes(cause.status)) return 'decisionUnknown';
  // FDA also uses validation_error for an obsolete report or evidence.
  if (['run_closed', 'spec_tampered', 'stale_report'].includes(cause.code) ||
    /^(Stale |Release acknowledgement requires the exact |A human release acknowledgement is already )/.test(cause.message)) {
    return 'staleReport';
  }
  return 'rejected';
}

// Keep the last readable report and the write receipt across tab switches in this pane only.
function useReportEvidence(workspace: string, data: ParsedRunInsights | null, refresh: () => void) {
  const submitQualityReview = useAppStudioStageStore((state) => state.submitQualityReview);
  const report = data?.qualityReport;
  const summary = data?.qualityReportSummary;
  const [owner, setOwner] = React.useState(() => ({ workspace, current: captureRuntimeInstance() }));
  if (owner.workspace !== workspace || !owner.current()) {
    setOwner({ workspace, current: captureRuntimeInstance() });
  }

  const [copy, setCopy] = React.useState<{
    owner: typeof owner;
    report: NonNullable<typeof report>;
    summary: NonNullable<typeof summary>;
  } | null>(null);
  if (copy && (copy.owner !== owner || (summary && summary.round_number > copy.summary.round_number))) {
    setCopy(null);
  } else if (report && summary && report.slice_id === data?.sliceId && report.round_number === summary.round_number &&
    summary.round_number > 0 && isQualityDigest(summary.report_sha256) && copy?.report !== report) {
    setCopy({ owner, report, summary });
  }

  type Outcome = 'pending' | 'recorded' | ReviewFailure;
  const [receipt, setReceipt] = React.useState<{
    owner: typeof owner;
    digest: string;
    round: number;
    approval: boolean;
    outcome: Outcome;
    before?: typeof summary;
  } | null>(null);
  if (receipt && (receipt.owner !== owner || (summary && summary.round_number > receipt.round) ||
    (receipt.approval && summary?.approved && receipt.digest === summary.report_sha256))) {
    setReceipt(null);
  }
  const lock = React.useRef<typeof owner | null>(null);
  const active = React.useRef<typeof owner | null>(null);
  React.useLayoutEffect(() => {
    active.current = owner;
    return () => { active.current = null; };
  }, [owner]);

  const submit = async (input: Review) => {
    if (lock.current === owner || active.current !== owner || !owner.current()) return;
    lock.current = owner;
    const request = { owner, digest: input.digest, round: input.round, approval: 'reason' in input };
    setReceipt({ ...request, outcome: 'pending' });
    let outcome: Outcome = 'recorded';
    try {
      await submitQualityReview(input);
    } catch (cause) {
      outcome = reviewFailure(cause);
    } finally {
      if (lock.current === owner) lock.current = null;
    }
    if (active.current !== owner || !owner.current()) return;
    setReceipt((last) => last?.owner === owner
      ? { ...request, outcome, before: outcome === 'rejected' ? summary : undefined }
      : last);
    refresh();
  };

  const held = !report ? copy : null;
  const matches = receipt && (receipt.digest === summary?.report_sha256 || held ||
    receipt.outcome === 'pending' || receipt.outcome === 'dispatchUnknown');
  const outcome = matches ? receipt.outcome : null;
  return {
    report: report ?? copy?.report ?? null,
    summary: held ? held.summary : summary,
    held: Boolean(held),
    frozen: outcome !== null && (outcome !== 'rejected' || receipt?.before === summary),
    warning: outcome === 'recorded' || outcome === 'pending' ? null : outcome,
    submit,
  };
}

export const RunInsightsPane: React.FC = () => {
  const { t } = useI18n();
  const activeSection = useAppStudioStore((state) => state.activeInsightsSection);
  const handleSelectSection = useAppStudioStore((state) => state.setActiveInsightsSection);
  const loadProjectRequirements = useAppStudioStore((state) => state.loadProjectRequirements);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const sessionBusy = useOptionalSessionBusy(currentSessionId, currentSessionDirectory);
  const [selectedFallbackSliceId, setSelectedFallbackSliceId] = React.useState<string | null>(null);
  const {
    activeProjectPath,
    activeSliceId,
    projectActiveSlices,
    fallbackSlice,
    effectiveSliceId,
    effectiveTargetDirectory,
  } = useEffectiveStudioScope(selectedFallbackSliceId);

  const activeTitle = useAppStudioStore((state) => state.activeRequirementTitle);
  const tree = useAppStudioStore((state) => activeProjectPath ? state.requirementsByProject[activeProjectPath] : undefined);
  const matches = (item: NonNullable<typeof fallbackSlice>) =>
    item.slice_id === effectiveSliceId && normalizeStudioDirectory(item.worktree_dir) === effectiveTargetDirectory;
  const requirement = fallbackSlice ?? tree?.active.find(matches) ?? tree?.archived.find(matches);
  const requirementTitle = activeSliceId ? activeTitle || requirement?.title : requirement?.title;
  const finalized = useAppStudioStore((state) => state.activeRequirementStatus === 'finalized');
  const workspace = resolvePreviewWorkspaceKey(effectiveSliceId, effectiveTargetDirectory);
  const acceptance = useAppStudioStageStore((state) => state.deepAcceptanceBySlice[workspace]);
  const build = useAppStudioStageStore((state) => state.buildStreamByWorkspace[workspace]);
  const closing = useAppStudioStageStore((state) => state.finalizePendingBySlice[workspace]);
  const archiveError = useAppStudioStageStore((state) => Boolean(state.finalizeErrorBySlice[workspace]));
  const building = build?.status === 'building' || Boolean(build?.pendingRepair);
  const checking = acceptance?.status === 'running';
  const revision = useAppStudioStageStore((state) =>
    state.qualityOpen?.workspace === workspace ? state.qualityOpen.revision : 0,
  );
  const { status, data, error, pendingById, archiveMismatch, decisionErrorById, refresh, decideRetro } =
    useAppStudioRunInsights({
      revision,
      enabled: Boolean(effectiveTargetDirectory) && activeSection !== 'tests',
      targetDirectory: effectiveTargetDirectory,
      sliceId: effectiveSliceId,
      followWorkflow: sessionBusy || checking || building ? 'busy' : 'idle',
    });

  const summary = data?.qualityReportSummary;
  const report = data?.qualityReport;
  const stale = Boolean(requirement?.preview_dirty || data?.workflowSteps.some((step) => step.status === 'stale'));
  const incomplete = Boolean(!requirement || !data?.workflowStepsComplete || data.sliceId !== effectiveSliceId ||
    groupRun(data.workflowSteps).other.length ||
    (report || summary?.round_number) && (!report || !summary || !isQualityDigest(summary.report_sha256) ||
      report.slice_id !== effectiveSliceId || summary.round_number <= 0 || report.round_number !== summary.round_number));
  const buildResult = build?.status === 'failed' || build?.status === 'awaiting_agent_stage' ? build : undefined;
  const deepResult = acceptance?.status === 'failed' ? acceptance : undefined;
  const priorBuild = usePriorResult(buildResult, data);
  const priorDeep = usePriorResult(deepResult, data);
  const blockedAt = buildResult?.blockingStep || buildResult?.stages.find((entry) =>
    entry.status === 'failed' || entry.status === 'running')?.stage || 'implement';
  const canReconcile = status === 'loaded' && !incomplete && !stale;
  const buildSettled = canReconcile && priorBuild && data && (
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
  const liveChecks = checking || (terminalDeep && interrupted !== 'deep')
    ? Object.fromEntries(acceptance.stages.map(({ stage, status }) => [stage, status]))
    : undefined;
  const deepChecks: Record<string, string> = checking ? liveChecks ?? {} : {
    ...data?.baselineChecks, ...(building ? build.baselineChecks : undefined), ...liveChecks,
    ...(terminalDeep && interrupted !== 'deep' ? { verify: 'failed' } : undefined),
  };
  // An older successful baseline is insufficient evidence to clear a report failure.
  if (summary && !checking && !building && !stale) {
    for (const row of summary.families) {
      if (row.failed && deepChecks[row.family] === 'passed') deepChecks[row.family] = 'failed';
    }
    for (const row of summary.test_runs) {
      if (row.status === 'failed' && deepChecks[row.family] === 'passed') deepChecks[row.family] = 'failed';
    }
  }
  const conflict = Boolean(summary?.mandatory_passed && Object.values(deepChecks).some((value) =>
    value === 'failed' || value === 'blocked'));
  const archived = finalized || requirement?.archived || requirement?.status === 'finalized' ||
    data?.lifecycle === 'finalized' || summary?.closure_state === 'finalized';
  const readOnly = Boolean(archived || conflict || incomplete || interrupted || stale || checking || building || !effectiveSliceId ||
    data?.workflowSteps.some((step) => step.status === 'running') || summary?.closure_state === 'repair_required');

  const evidence = useReportEvidence(workspace, data, refresh);

  const previous = React.useRef({ workspace, building, checking, revision });
  React.useEffect(() => {
    const last = previous.current;
    previous.current = { workspace, building, checking, revision };
    if (workspace !== last.workspace || !(last.building && !building || last.checking && !checking)) return;
    // Opening the report already invalidates the shared subscription.
    if (last.revision === revision && activeSection !== 'tests') refresh();
    if (interrupted && activeProjectPath) void loadProjectRequirements(activeProjectPath, { force: true });
  }, [activeProjectPath, activeSection, building, checking, interrupted, loadProjectRequirements, refresh, revision, workspace]);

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

  const scopeKey = effectiveTargetDirectory ? `${effectiveTargetDirectory}::${effectiveSliceId ?? ''}` : '';

  const attemptSessionIds = React.useMemo(() => {
    if (!data) return [];
    const collected = new Set<string>();
    for (const attempt of data.attempts) {
      if (attempt.session_id.trim()) collected.add(attempt.session_id.trim());
    }
    for (const step of data.workflowSteps) {
      if (step.latest_session_id?.trim()) collected.add(step.latest_session_id.trim());
    }
    return Array.from(collected);
  }, [data]);

  const pendingSuggestions = data?.retroItems.filter((item) => item.state === 'proposed').length;
  const deliveredSlice = data?.retroLedger.latest_run_id?.split('@', 1)[0];
  const olderArchive = Boolean(archived && deliveredSlice && deliveredSlice !== effectiveSliceId);
  const recap = data?.retroRecord;
  const currentRecap = recap && recap.slice_id === effectiveSliceId && recap.summary.slice_id === effectiveSliceId
    ? recap : null;
  const sliceSelector = !activeSliceId && projectActiveSlices.length > 1 ? (
    <select
      aria-label={t('studio.insights.selectRequirement')}
      data-run-insights-slice-select="true"
      value={effectiveSliceId ?? ''}
      onChange={(event) => setSelectedFallbackSliceId(event.target.value || null)}
      className="h-7 min-w-0 max-w-44 truncate rounded-md border border-edge-muted bg-background px-2 font-mono typography-micro text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {projectActiveSlices.map((item) => (
        <option key={item.slice_id} value={item.slice_id}>
          {item.title.trim() ? `${item.title} · ${item.slice_id}` : item.slice_id}
        </option>
      ))}
    </select>
  ) : null;

  return (
    <StudioSections
      kind="insights"
      label={t('studio.stage.insights')}
      items={INSIGHTS_NAV_ITEMS.map(({ id, icon, labelKey }) => ({
        id, icon, label: t(labelKey), count: id === 'retro' && pendingSuggestions ? pendingSuggestions : undefined,
      }))}
      activeId={visibleSection(activeSection)}
      onSelect={handleSelectSection}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {!effectiveTargetDirectory ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <Icon name="bar-chart-box" className="size-7 text-muted-foreground/50" />
            <p className="text-xs">请先在左侧选择项目或需求工作区以加载生成与评估视图。</p>
          </div>
        ) : activeSection === 'tests' ? (
          <>
            {sliceSelector && (
              <div className="shrink-0 border-b border-edge-muted px-3 py-1.5">{sliceSelector}</div>
            )}
            <TestsHubPane key={scopeKey} targetDirectory={effectiveTargetDirectory} sliceId={effectiveSliceId} />
          </>
        ) : (
          <>
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-edge-muted bg-background px-3 py-1.5">
              {sliceSelector ?? (
                <span className="min-w-0 truncate typography-ui-label text-foreground" dir="auto">
                  {requirementTitle?.trim() || effectiveSliceId || t('studio.quality.project')}
                </span>
              )}

              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-run-insights-refresh="true"
                disabled={status === 'loading'}
                onClick={refresh}
                className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
              >
                <Icon
                  name={status === 'loading' ? 'loader-4' : 'refresh'}
                  className={cn('size-3.5 shrink-0', status === 'loading' && 'animate-spin')}
                />
                <span>{t('studio.insights.refresh')}</span>
              </Button>
            </div>

            {error ? (
              <div
                role="alert"
                data-run-insights-error="true"
                className="m-3 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-[color-mix(in_srgb,var(--status-error)_9%,transparent)] p-3 text-xs text-[var(--status-error-text)]"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <Icon name="error-warning" className="mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{t('studio.workflow.unavailable')}</span>
                </div>
                <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={refresh}>
                  {t('diffView.actions.retry')}
                </Button>
              </div>
            ) : null}

            {!data && status === 'loading' ? (
              <div className="flex flex-1 items-center justify-center gap-2 p-6 text-xs text-muted-foreground">
                <Icon name="loader-4" className="size-4 animate-spin" />
                <span>正在加载运行洞察数据...</span>
              </div>
            ) : !data && !error ? (
              <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
                暂无运行洞察数据。
              </div>
            ) : !data ? null : activeSection === 'workflow' ? (
              <RunOverviewView
                key={scopeKey}
                data={data}
                requirement={requirement}
                buildChecks={build?.pendingRepair ? { implement: 'running' }
                  : interrupted !== 'build' && (building || terminalBuild)
                    ? Object.fromEntries(build.stages.map(({ stage, status }) => [stage, status]))
                    : data.previewChecks}
                deepChecks={deepChecks}
                repairing={Boolean(build?.pendingRepair || liveChecks?.implement === 'running')}
                building={building}
                checking={checking}
                interrupted={interrupted}
                archived={archived}
                archiveStatus={closing ? 'running' : archiveError ? 'failed' : undefined}
                stale={stale}
                incomplete={incomplete || conflict || Boolean(error)}
                readOnly={readOnly}
                onOpen={handleSelectSection}
                onRefresh={refresh}
                details={
                  <WorkflowTimelineView
                    sliceId={data.sliceId}
                    lifecycle={data.lifecycle}
                    qualityProgress={conflict ? deepChecks : liveChecks}
                    summary={liveChecks || conflict ? null : data.qualityReportSummary}
                    performance={liveChecks || conflict ? undefined : report?.performance}
                    steps={data.workflowSteps}
                    attempts={data.attempts}
                  />
                }
              />
            ) : activeSection === 'report' || activeSection === 'eval' ? (
              <Tabs.Root
                className="flex min-h-0 flex-1 flex-col"
                value={activeSection}
                onValueChange={(id) => {
                  if (id === 'report' || id === 'eval') handleSelectSection(id);
                }}
              >
                <Tabs.List
                  aria-label={t('studio.quality.report')}
                  className="flex shrink-0 gap-1 overflow-x-auto px-3 py-1.5"
                >
                  {(['report', 'eval'] as const).map((id) => (
                    <Tabs.Tab
                      key={id}
                      value={id}
                      data-report-tab={id}
                      render={<Button size="sm" variant="ghost" />}
                      className="text-muted-foreground aria-selected:bg-interactive-selection aria-selected:text-interactive-selection-foreground"
                    >
                      {id === 'report' ? t('studio.insights.report.results') : t('studio.insights.report.metrics')}
                    </Tabs.Tab>
                  ))}
                </Tabs.List>
                <Tabs.Panel value="report" className="flex min-h-0 flex-1 flex-col">
                  {evidence.warning && (
                    <p role="alert" className="mx-4 mt-2 shrink-0 rounded-lg bg-[var(--status-warning-background)] p-3 text-xs text-[var(--status-warning-text)]">
                      {t(`studio.quality.${evidence.warning}`)}
                    </p>
                  )}
                  <QualityReportView
                    key={JSON.stringify([workspace, evidence.summary?.round_number, evidence.summary?.report_sha256])}
                    targetDirectory={effectiveTargetDirectory}
                    report={evidence.report}
                    summary={evidence.summary}
                    readOnly={readOnly || evidence.held}
                    disabled={status !== 'loaded' || evidence.frozen}
                    onSubmit={evidence.submit}
                    onOpenTests={() => handleSelectSection('tests')}
                  />
                </Tabs.Panel>
                <Tabs.Panel value="eval" className="min-h-0 flex-1">
                  <EvalMetricsView
                    key={scopeKey}
                    targetDirectory={effectiveTargetDirectory}
                    sliceId={data.sliceId ?? effectiveSliceId}
                    quality={
                      data.qualityReportSummary && data.qualityReportSummary.round_number > 0
                        ? data.qualityReportSummary
                        : undefined
                    }
                    evalSummary={data.evalSummary}
                    attemptSessionIds={attemptSessionIds}
                  />
                </Tabs.Panel>
              </Tabs.Root>
            ) : (
              <RetroLedgerView
                key={scopeKey}
                targetDirectory={effectiveTargetDirectory}
                requirements={new Map(tree && [...tree.active, ...tree.archived].map((entry) => [entry.slice_id, entry.title]))}
                items={data.retroItems}
                record={currentRecap}
                readOnly={status !== 'loaded' || !requirement || data.sliceId !== effectiveSliceId || stale || olderArchive || archiveMismatch}
                olderArchive={olderArchive}
                onOverview={() => handleSelectSection('workflow')}
                patterns={data.retroPatterns}
                hotspots={data.retroHotspots}
                pendingById={pendingById}
                decisionErrorById={decisionErrorById}
                onDecide={decideRetro}
              />
            )}
          </>
        )}
      </div>
    </StudioSections>
  );
};
