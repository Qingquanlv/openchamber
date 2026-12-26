import { useI18n } from '@/lib/i18n';
import { useAppStudioStageStore, resolvePreviewWorkspaceKey } from '@/stores/useAppStudioStageStore';
import React from 'react';
import { Tabs } from '@base-ui/react/tabs';
import { StudioSections } from '../StudioSections';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppStudioRunInsights } from '@/hooks/useAppStudioRunInsights';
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
  const requirementTitle = activeSliceId ? activeTitle : fallbackSlice?.title;
  const finalized = useAppStudioStore((state) => state.activeRequirementStatus === 'finalized');
  const workspace = resolvePreviewWorkspaceKey(effectiveSliceId, effectiveTargetDirectory);
  const acceptance = useAppStudioStageStore((state) => state.deepAcceptanceBySlice[workspace]);
  const liveChecks = acceptance?.status === 'running'
    ? Object.fromEntries(acceptance.stages.map(({ stage, status }) => [stage, status]))
    : undefined;
  const revision = useAppStudioStageStore((state) =>
    state.qualityOpen?.workspace === workspace ? state.qualityOpen.revision : 0,
  );
  const { status, data, error, pendingById, decisionErrorById, refresh, decideRetro } =
    useAppStudioRunInsights({
      revision,
      enabled: Boolean(effectiveTargetDirectory) && activeSection !== 'tests',
      targetDirectory: effectiveTargetDirectory,
      sliceId: effectiveSliceId,
      followWorkflow: sessionBusy || acceptance?.status === 'running' ? 'busy' : 'idle',
    });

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
      items={INSIGHTS_NAV_ITEMS.map(({ id, icon, labelKey }) => ({ id, icon, label: t(labelKey) }))}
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
                  <span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>
                </div>
                <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={refresh}>
                  重试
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
              <WorkflowTimelineView
                key={scopeKey}
                targetDirectory={effectiveTargetDirectory}
                sliceId={data.sliceId ?? effectiveSliceId}
                lifecycle={data.lifecycle}
                qualityProgress={liveChecks}
                summary={liveChecks ? null : data.qualityReportSummary}
                performance={liveChecks ? undefined : data.qualityReport?.performance}
                steps={data.workflowSteps}
                attempts={data.attempts}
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
                <Tabs.Panel value="report" className="min-h-0 flex-1">
                  <QualityReportView
                    key={`${scopeKey}:${data.qualityReportSummary?.report_sha256 ?? ''}`}
                    targetDirectory={effectiveTargetDirectory}
                    report={data.qualityReport}
                    summary={data.qualityReportSummary}
                    readOnly={
                      finalized ||
                      data.lifecycle === 'finalized' ||
                      data.qualityReportSummary?.closure_state === 'finalized' ||
                      !effectiveSliceId
                    }
                    onOpenTests={() => handleSelectSection('tests')}
                    onRefresh={refresh}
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
                ledger={data.retroLedger}
                items={data.retroItems}
                countsByLayer={data.retroCountsByLayer}
                record={data.retroRecord}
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
