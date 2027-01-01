import { useI18n } from '@/lib/i18n';
import { useAppStudioStageStore, resolvePreviewWorkspaceKey } from '@/stores/useAppStudioStageStore';
import React from 'react';
import { Tabs } from '@base-ui/react/tabs';
import { StudioSections } from '../StudioSections';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppStudioRunInsights } from '@/hooks/useAppStudioRunInsights';
import { useAppStudioReportEvidence } from '@/hooks/useAppStudioReportEvidence';
import { useAppStudioStreamResults } from '@/hooks/useAppStudioStreamResults';
import { useEffectiveStudioScope } from '@/hooks/useEffectiveStudioScope';
import { cn } from '@/lib/utils';
import { currentDecisionScope } from '@/stores/appStudioStageHelpers';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import { TestsHubPane } from '../tests-hub/TestsHubPane';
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

export const RunInsightsPane: React.FC = () => {
  const { t } = useI18n();
  const activeSection = useAppStudioStore((state) => state.activeInsightsSection);
  const handleSelectSection = useAppStudioStore((state) => state.setActiveInsightsSection);
  const reportTab = React.useRef<HTMLButtonElement>(null);
  const openReport = () => {
    reportTab.current?.focus();
    handleSelectSection('report');
  };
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
  const requirementsLoading = useAppStudioStore((state) => Boolean(activeProjectPath && state.requirementsLoadingByProject[activeProjectPath]));
  const requirementsFailed = useAppStudioStore((state) => Boolean(activeProjectPath && state.requirementsErrorByProject[activeProjectPath] != null));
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

  const refreshAll = () => {
    if (activeProjectPath) void useAppStudioStore.getState().loadProjectRequirements(activeProjectPath, { force: true });
    refresh();
  };
  const loading = status === 'loading' || requirementsLoading;
  const unavailable = Boolean(error) || requirementsFailed;
  const ready = status === 'loaded' && !requirementsLoading && !requirementsFailed;
  const summary = data?.qualityReportSummary;
  const report = data?.qualityReport;
  const stale = Boolean(requirement?.preview_dirty || data?.workflowSteps.some((step) => step.status === 'stale'));
  const incomplete = Boolean(!requirement || !data?.workflowStepsComplete || data.sliceId !== effectiveSliceId ||
    groupRun(data.workflowSteps).other.length ||
    (report || summary?.round_number) && (!report || !summary || !isQualityDigest(summary.report_sha256) ||
      report.slice_id !== effectiveSliceId || summary.round_number <= 0 || report.round_number !== summary.round_number));
  const { terminalBuild, terminalDeep, interrupted } = useAppStudioStreamResults({
    workspace, activeProjectPath, revision, insightsEnabled: activeSection !== 'tests',
    requirement, build, acceptance, building, checking, data, refresh,
    canReconcile: ready && !incomplete && !stale,
  });
  const liveChecks = checking || (terminalDeep && interrupted !== 'deep')
    ? Object.fromEntries(acceptance.stages.map(({ stage, status }) => [stage, status]))
    : undefined;
  const deepChecks: Record<string, string> = checking ? liveChecks ?? {} : {
    ...data?.baselineChecks, ...(building ? build.baselineChecks : undefined), ...liveChecks,
    ...(terminalDeep && interrupted !== 'deep' ? { verify: 'failed' } : undefined),
  };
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

  const evidence = useAppStudioReportEvidence(workspace, data, refresh);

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
        inactiveRef: id === 'report' ? reportTab : undefined,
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
            <TestsHubPane onOpenReport={openReport} key={scopeKey} targetDirectory={effectiveTargetDirectory} sliceId={effectiveSliceId} />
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
                disabled={loading}
                onClick={refreshAll}
                className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
              >
                <Icon
                  name={loading ? 'loader-4' : 'refresh'}
                  className={cn('size-3.5 shrink-0', loading && 'animate-spin')}
                />
                <span>{t('studio.insights.refresh')}</span>
              </Button>
            </div>

            {unavailable ? (
              <div
                role="alert"
                data-run-insights-error="true"
                className="m-3 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-[color-mix(in_srgb,var(--status-error)_9%,transparent)] p-3 text-xs text-[var(--status-error-text)]"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <Icon name="error-warning" className="mt-0.5 size-4 shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{t('studio.workflow.unavailable')}</span>
                </div>
                <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={refreshAll}>
                  {t('diffView.actions.retry')}
                </Button>
              </div>
            ) : null}

            {!data && status === 'loading' ? (
              <div className="flex flex-1 items-center justify-center gap-2 p-6 text-xs text-muted-foreground">
                <Icon name="loader-4" className="size-4 animate-spin" />
                <span>正在加载运行洞察数据...</span>
              </div>
            ) : !data && !unavailable ? (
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
                incomplete={incomplete || conflict || unavailable}
                readOnly={readOnly}
                onOpen={handleSelectSection}
                onRefresh={refreshAll}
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
                  {evidence.checking && (
                    <p role="status" className="mx-4 mt-2 shrink-0 text-xs text-muted-foreground">
                      {t('studio.quality.checkingRepair')}
                    </p>
                  )}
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
                    disabled={!ready || evidence.frozen}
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
                readOnly={!ready || !requirement || data.sliceId !== effectiveSliceId || stale || olderArchive || archiveMismatch}
                olderArchive={olderArchive}
                onOverview={() => handleSelectSection('workflow')}
                patterns={data.retroPatterns}
                hotspots={data.retroHotspots}
                pendingById={pendingById}
                decisionErrorById={decisionErrorById}
                onDecide={async (candidateId, action, note) => {
                  if (!effectiveSliceId) return false;
                  const scope = currentDecisionScope(effectiveTargetDirectory, effectiveSliceId);
                  if (!scope) return false;
                  return decideRetro(scope.archived ? scope.projectDir : effectiveTargetDirectory, candidateId, action, note);
                }}
              />
            )}
          </>
        )}
      </div>
    </StudioSections>
  );
};
