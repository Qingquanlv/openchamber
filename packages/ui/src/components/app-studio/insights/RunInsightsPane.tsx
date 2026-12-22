import { useI18n } from '@/lib/i18n';
import { QualityRoundReview } from './QualityRoundReview';
import { useAppStudioStageStore, resolvePreviewWorkspaceKey } from '@/stores/useAppStudioStageStore';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppStudioRunInsights } from '@/hooks/useAppStudioRunInsights';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { currentWorkflowStep } from './workflowProgress';
import { EvalMetricsView } from './EvalMetricsView';
import {
  INSIGHTS_NAV_ITEMS,
  type InsightsSectionId,
} from './insightsModel';
import { QualityReportView } from './QualityReportView';
import { RetroLedgerView } from './RetroLedgerView';
import { WorkflowTimelineView } from './WorkflowTimelineView';

interface RunInsightsPaneProps {
  initialSection?: InsightsSectionId;
}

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

export const RunInsightsPane: React.FC<RunInsightsPaneProps> = ({ initialSection }) => {
  const { t } = useI18n();
  const storeSection = useAppStudioStore((state) => state.activeInsightsSection);
  const setStoreSection = useAppStudioStore((state) => state.setActiveInsightsSection);
  const [selection, setSelection] = React.useState<{
    workspace: string;
    revision: number;
    section: InsightsSectionId;
  }>();
  const activeTargetDirectory = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeProjectId = useAppStudioStore((state) => state.activeProjectId);
  const requirementsByProject = useAppStudioStore((state) => state.requirementsByProject);
  const loadProjectRequirements = useAppStudioStore((state) => state.loadProjectRequirements);
  const activeProjectPath = useProjectsStore((state) => {
    const project = activeProjectId ? state.projects.find((item) => item.id === activeProjectId) : null;
    return project?.path ? normalizeStudioDirectory(project.path) || project.path : null;
  });
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const sessionBusy = useOptionalSessionBusy(currentSessionId, currentSessionDirectory);
  const normalizedTargetDirectory = activeTargetDirectory
    ? normalizeStudioDirectory(activeTargetDirectory) || activeTargetDirectory
    : null;

  // When viewing a project-root chat session (activeSliceId === null) while the
  // project has active FDA slice(s), automatically target the active slice so
  // Execution Log and Quality Report stay live instead of showing "未初始化".
  const projectActiveSlices = React.useMemo(() => {
    if (!activeProjectPath) return [];
    const tree = requirementsByProject[activeProjectPath];
    return tree?.active ?? [];
  }, [activeProjectPath, requirementsByProject]);
  const [selectedFallbackSliceId, setSelectedFallbackSliceId] = React.useState<string | null>(null);
  const fallbackSlice = React.useMemo(() => {
    if (activeSliceId || projectActiveSlices.length === 0) return null;
    if (selectedFallbackSliceId) {
      const matched = projectActiveSlices.find((item) => item.slice_id === selectedFallbackSliceId);
      if (matched) return matched;
    }
    return projectActiveSlices[0] ?? null;
  }, [activeSliceId, projectActiveSlices, selectedFallbackSliceId]);

  const effectiveSliceId = activeSliceId ?? fallbackSlice?.slice_id ?? null;
  const effectiveTargetDirectory = activeSliceId
    ? normalizedTargetDirectory
    : fallbackSlice
      ? normalizeStudioDirectory(fallbackSlice.worktree_dir) || fallbackSlice.worktree_dir
      : normalizedTargetDirectory;

  const finalized = useAppStudioStore((state) => state.activeRequirementStatus === 'finalized');
  const workspace = resolvePreviewWorkspaceKey(effectiveSliceId, effectiveTargetDirectory);
  const acceptance = useAppStudioStageStore((state) => state.deepAcceptanceBySlice[workspace]);
  const liveChecks = acceptance?.status === 'running'
    ? Object.fromEntries(acceptance.stages.map(({ stage, status }) => [stage, status]))
    : undefined;
  const revision = useAppStudioStageStore((state) =>
    state.qualityOpen?.workspace === workspace ? state.qualityOpen.revision : 0,
  );
  const activeSection: InsightsSectionId =
    selection?.workspace === workspace && selection.revision === revision
      ? selection.section
      : revision
        ? 'report'
        : initialSection ?? storeSection ?? 'workflow';

  const handleSelectSection = React.useCallback(
    (section: InsightsSectionId) => {
      setSelection({ workspace, revision, section });
      setStoreSection(section);
    },
    [revision, setStoreSection, workspace],
  );
  const { status, data, error, pendingById, decisionErrorById, refresh, decideRetro } =
    useAppStudioRunInsights({
      revision,
      enabled: Boolean(effectiveTargetDirectory),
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

  return (
    <div
      data-run-insights-pane="true"
      className="@container/insights flex h-full min-h-0 min-w-0 w-full overflow-hidden bg-background"
    >
      <div className="flex h-full min-h-0 min-w-0 w-full flex-col overflow-hidden @[720px]/insights:flex-row">
      <nav
        aria-label="生成与评估子视图导航"
        data-run-insights-nav="true"
        role="tablist"
        aria-orientation="vertical"
        className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 bg-background px-2.5 py-1.5 @[720px]/insights:w-44 @[720px]/insights:flex-col @[720px]/insights:items-stretch @[720px]/insights:gap-0.5 @[720px]/insights:overflow-x-visible @[720px]/insights:border-b-0 @[720px]/insights:border-e @[720px]/insights:p-2"
      >
        {INSIGHTS_NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-run-insights-nav-item={item.id}
              onClick={() => handleSelectSection(item.id)}
              className={cn(
                'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-start text-xs transition-colors @[720px]/insights:gap-2',
                active
                  ? 'bg-interactive-selection font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
              )}
            >
              <Icon
                name={item.icon}
                className={cn('size-3.5 shrink-0', active ? 'text-foreground' : 'text-muted-foreground')}
              />
              <span className="truncate">
                {item.id === 'report' ? t('studio.quality.report') : item.label}
              </span>
            </button>
          );
        })}
      </nav>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {!effectiveTargetDirectory ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <Icon name="bar-chart-box" className="size-7 text-muted-foreground/50" />
            <p className="text-xs">请先在左侧选择项目或需求工作区以加载生成与评估视图。</p>
          </div>
        ) : (
          <>
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-1.5">
              <div
                className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground"
                title={effectiveTargetDirectory}
              >
                {!activeSliceId && projectActiveSlices.length > 1 ? (
                  <select
                    aria-label="选择切片运行洞察"
                    data-run-insights-slice-select="true"
                    value={effectiveSliceId ?? ''}
                    onChange={(event) => setSelectedFallbackSliceId(event.target.value || null)}
                    className="h-6 max-w-44 truncate rounded border border-border/70 bg-background px-1.5 font-mono text-[0.6875rem] text-foreground focus:outline-none"
                  >
                    {projectActiveSlices.map((item) => (
                      <option key={item.slice_id} value={item.slice_id}>
                        {item.slice_id}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="shrink-0 truncate font-mono text-[0.6875rem] text-foreground/80">
                    {data?.sliceId ?? effectiveSliceId ?? '当前项目'}
                  </span>
                )}
                <span className="hidden min-w-0 truncate font-mono text-[0.6875rem] @[520px]/insights:inline">
                  {effectiveTargetDirectory}
                </span>
              </div>

              <Button
                type="button"
                size="sm"
                variant="ghost"
                data-run-insights-refresh="true"
                aria-label="刷新运行洞察"
                disabled={status === 'loading'}
                onClick={refresh}
                className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
              >
                <Icon
                  name={status === 'loading' ? 'loader-4' : 'refresh'}
                  className={cn('size-3.5 shrink-0', status === 'loading' && 'animate-spin')}
                />
                <span>刷新</span>
              </Button>
            </div>

            {error ? (
              <div
                role="alert"
                data-run-insights-error="true"
                className="m-4 flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <div className="flex items-center gap-2">
                  <Icon name="error-warning" className="size-4 shrink-0" />
                  <span>{error}</span>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={refresh}>
                  重试
                </Button>
              </div>
            ) : !data && status === 'loading' ? (
              <div className="flex flex-1 items-center justify-center gap-2 p-6 text-xs text-muted-foreground">
                <Icon name="loader-4" className="size-4 animate-spin" />
                <span>正在加载运行洞察数据...</span>
              </div>
            ) : !data ? (
              <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
                暂无运行洞察数据。
              </div>
            ) : activeSection === 'workflow' ? (
              <WorkflowTimelineView
                key={scopeKey}
                targetDirectory={effectiveTargetDirectory}
                sliceId={data.sliceId ?? effectiveSliceId}
                lifecycle={data.lifecycle}
                qualityProgress={liveChecks}
                summary={liveChecks ? null : data.qualityReportSummary}
                performance={liveChecks ? undefined : data.quality?.report.performance}
                steps={data.workflowSteps}
                attempts={data.attempts}
              />
            ) : activeSection === 'report' ? (
              <QualityReportView
                key={scopeKey}
                targetDirectory={effectiveTargetDirectory}
                report={data.qualityReport}
                summary={data.qualityReportSummary}
              >
              {data.quality ? (
                <QualityRoundReview
                  key={scopeKey + data.quality.summary.report_sha256}
                  report={data.quality.report}
                  summary={data.quality.summary}
                  readOnly={
                    finalized ||
                    data.lifecycle === 'finalized' ||
                    data.quality.summary.closure_state === 'finalized' ||
                    !effectiveSliceId
                  }
                  targetDir={effectiveTargetDirectory}
                  refresh={refresh}
                />
              ) : null}
              </QualityReportView>
            ) : activeSection === 'eval' ? (
              <EvalMetricsView
                key={scopeKey}
                targetDirectory={effectiveTargetDirectory}
                sliceId={data.sliceId ?? effectiveSliceId}
                quality={data.quality?.summary}
                evalSummary={data.evalSummary}
                attemptSessionIds={attemptSessionIds}
              />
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
      </div>
    </div>
  );
};
