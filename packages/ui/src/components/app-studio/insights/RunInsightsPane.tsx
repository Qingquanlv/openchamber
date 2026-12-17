import { useI18n } from '@/lib/i18n';
import { QualityRoundReview } from './QualityRoundReview';
import { useAppStudioStageStore, resolvePreviewWorkspaceKey } from '@/stores/useAppStudioStageStore';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppStudioRunInsights } from '@/hooks/useAppStudioRunInsights';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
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
  const normalizedTargetDirectory = activeTargetDirectory
    ? normalizeStudioDirectory(activeTargetDirectory) || activeTargetDirectory
    : null;

  const finalized = useAppStudioStore((state) => state.activeRequirementStatus === 'finalized');
  const workspace = resolvePreviewWorkspaceKey(activeSliceId, normalizedTargetDirectory);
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
      enabled: Boolean(normalizedTargetDirectory),
      targetDirectory: normalizedTargetDirectory,
      sliceId: activeSliceId,
    });

  const scopeKey = normalizedTargetDirectory ? `${normalizedTargetDirectory}::${activeSliceId ?? ''}` : '';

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
    <div data-run-insights-pane="true" className="flex h-full min-h-0 w-full overflow-hidden bg-background">
      <nav
        aria-label="生成与评估子视图导航"
        data-run-insights-nav="true"
        role="tablist"
        aria-orientation="vertical"
        className="flex w-44 shrink-0 flex-col gap-0.5 border-e border-border/60 bg-background p-2"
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
                'flex items-center gap-2 rounded-md px-2.5 py-1.5 text-start text-xs transition-colors',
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
        {!normalizedTargetDirectory ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
            <Icon name="bar-chart-box" className="size-7 text-muted-foreground/50" />
            <p className="text-xs">请先在左侧选择项目或需求工作区以加载生成与评估视图。</p>
          </div>
        ) : (
          <>
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-1.5">
              <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                <span className="truncate font-mono text-[0.6875rem]">
                  {data?.sliceId ?? activeSliceId ?? '当前项目'}
                </span>
                <span className="hidden truncate font-mono text-[0.6875rem] sm:inline">
                  {normalizedTargetDirectory}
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
                className="h-7 gap-1 px-2 text-xs"
              >
                <Icon
                  name={status === 'loading' ? 'loader-4' : 'refresh'}
                  className={cn('size-3.5', status === 'loading' && 'animate-spin')}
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
                targetDirectory={normalizedTargetDirectory}
                sliceId={data.sliceId ?? activeSliceId}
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
                targetDirectory={normalizedTargetDirectory}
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
                    !activeSliceId
                  }
                  targetDir={normalizedTargetDirectory}
                  refresh={refresh}
                />
              ) : null}
              </QualityReportView>
            ) : activeSection === 'eval' ? (
              <EvalMetricsView
                key={scopeKey}
                targetDirectory={normalizedTargetDirectory}
                sliceId={data.sliceId ?? activeSliceId}
                quality={data.quality?.summary}
                evalSummary={data.evalSummary}
                attemptSessionIds={attemptSessionIds}
              />
            ) : (
              <RetroLedgerView
                key={scopeKey}
                targetDirectory={normalizedTargetDirectory}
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
  );
};
