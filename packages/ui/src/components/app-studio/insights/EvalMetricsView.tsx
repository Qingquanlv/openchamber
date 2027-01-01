import { useI18n } from '@/lib/i18n';
import type { QualitySummary } from '@/lib/app-studio/apiSchemas';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import type { EvalSummary } from '@/hooks/useAppStudioRunInsights';
import { useAppStudioSessionTelemetry } from '@/hooks/useAppStudioSessionTelemetry';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import {
  EVAL_GROUP_META,
  EVAL_METRIC_LABELS,
  EVAL_STATUS_FILTER_OPTIONS,
  EVAL_STATUS_META,
  formatCacheHitPercent,
  formatEvalMetricValue,
  formatEvalRatioDetail,
  formatTimestampCompact,
  formatTokenCount,
  formatUsdCost,
  type EvalMetricStatusFilter,
} from './insightsModel';

interface EvalMetricsViewProps {
  targetDirectory: string;
  sliceId: string | null;
  quality?: QualitySummary;
  evalSummary: EvalSummary | null;
  attemptSessionIds: readonly string[];
}

export const EvalMetricsView: React.FC<EvalMetricsViewProps> = ({
  targetDirectory,
  sliceId,
  quality,
  evalSummary,
  attemptSessionIds,
}) => {
  const [statusFilter, setStatusFilter] = React.useState<EvalMetricStatusFilter>('all');
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const telemetry = useAppStudioSessionTelemetry({
    targetDirectory,
    sliceId,
    attemptSessionIds,
  });

  const { t } = useI18n();
  const missing = t('studio.quality.notCollected');
  const tokens = (value: number | null) => value === null ? missing : formatTokenCount(value);
  const metrics = React.useMemo(() => evalSummary?.metrics ?? [], [evalSummary]);
  const filteredMetrics = React.useMemo(() => {
    if (statusFilter === 'all') return metrics;
    return metrics.filter((metric) => metric.status === statusFilter);
  }, [metrics, statusFilter]);

  const filterCounts = React.useMemo(() => {
    const counts = new Map<EvalMetricStatusFilter, number>([
      ['all', metrics.length],
      ['measured', 0],
      ['not_applicable', 0],
      ['unavailable', 0],
    ]);
    for (const metric of metrics) {
      counts.set(metric.status, (counts.get(metric.status) ?? 0) + 1);
    }
    return counts;
  }, [metrics]);

  return (
    <div
      data-eval-metrics-view="true"
      className="@container/eval flex h-full min-h-0 flex-col gap-5 overflow-y-auto p-4 [overflow-wrap:anywhere]"
    >
      <section
        data-eval-live-telemetry="true"
        className="oc-tile rounded-xl p-4"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 typography-ui-label font-semibold text-foreground">
            <Icon name="pulse" className="size-3.5 shrink-0 text-muted-foreground" />
            <span>OpenChamber 实时会话开销统计</span>
          </div>
          <span className="typography-micro text-muted-foreground">
            {telemetry.sessionCount > 0
              ? `已关联 ${telemetry.sessionCount} 个活跃/历史会话`
              : '未检测到活跃会话开销'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 @[620px]/eval:grid-cols-4">
          <div className="min-w-0">
            <div className="typography-micro text-muted-foreground">总 Token 消耗</div>
            <div className="mt-1 typography-ui-header font-semibold text-foreground tabular-nums">
              {tokens(telemetry.totalTokens)}
            </div>
          </div>

          <div className="min-w-0">
            <div className="typography-micro text-muted-foreground">输入 / 输出 Token</div>
            <div className="mt-1 typography-ui-header font-semibold text-foreground tabular-nums">
              {telemetry.inputTokens === null && telemetry.outputTokens === null
                ? missing
                : `${tokens(telemetry.inputTokens)} / ${tokens(telemetry.outputTokens)}`}
            </div>
          </div>

          <div className="min-w-0">
            <div className="typography-micro text-muted-foreground">Prompt 缓存命中率</div>
            <div className="mt-1 typography-ui-header font-semibold text-foreground tabular-nums">
              {telemetry.cacheHitPercent === null ? missing : formatCacheHitPercent(telemetry.cacheHitPercent)}
            </div>
          </div>

          <div className="min-w-0">
            <div className="typography-micro text-muted-foreground">累计模型费用 (USD)</div>
            <div className="mt-1 typography-ui-header font-semibold text-foreground tabular-nums">
              {telemetry.costUsd === null ? missing : formatUsdCost(telemetry.costUsd)}
            </div>
          </div>
        </div>
      </section>

      {quality && (
        <section className="space-y-3 text-xs tabular-nums">
          <dl>
            {quality.test_runs.map((run, index) => (
              <div key={index} className="flex justify-between gap-2">
                <dt>{t(`studio.workflow.${run.family}`)} {run.included_in?.toUpperCase()} · {t('studio.workflow.testTime')}</dt>
                <dd>{run.duration_ms == null ? missing : <bdi>{run.duration_ms} ms</bdi>}</dd>
              </div>
            ))}
            {Object.entries(quality.quality_metrics).map(([key, value]) => (
              <div key={key} className="flex justify-between">
                <dt>{key}</dt>
                <dd>{value ?? missing}</dd>
              </div>
            ))}
          </dl>
          {!quality.history.length && <p>{t('studio.quality.recent')} · {missing}</p>}
          {quality.history.map((group) => (
            <div key={JSON.stringify([group.role, group.model])} className="min-w-0 overflow-x-auto">
              <table className="w-full text-start">
                <thead>
                  <tr>
                    <th className="text-start">
                      {group.role || t('studio.quality.project')} {group.model}
                    </th>
                    <th>{t('studio.quality.all')}</th>
                    <th>{t('studio.quality.recent')}</th>
                  </tr>
                </thead>
                <tbody>
                  {Array.from(new Set([...Object.keys(group.lifetime), ...Object.keys(group.recent)])).map((metric) => (
                    <tr key={metric} className="border-t border-edge-muted">
                      <td className="py-1 [overflow-wrap:anywhere]">{metric}</td>
                      {[group.lifetime[metric], group.recent[metric]].map((rate, index) => (
                        <td key={index} className="text-center">
                          {rate && rate.samples > 0 && rate.value !== null
                            ? <bdi>{(rate.value * 100).toFixed(1)}% (n={rate.samples})</bdi>
                            : missing}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      )}
      {!evalSummary ? (
        <div
          data-eval-empty="true"
          className="flex flex-1 flex-col items-center justify-center gap-2 oc-tile rounded-lg p-8 text-center text-xs text-muted-foreground"
        >
          <Icon name="bar-chart-box" className="size-7 text-muted-foreground/60" />
          <p className="font-medium text-foreground">暂无 Eval 评测摘要</p>
          <p>{missing}</p>
        </div>
      ) : (
        <>
          <section className="oc-tile space-y-3 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="typography-ui-label font-semibold text-foreground">
                  {t('studio.insights.report.metrics')}
                </span>
                <details className="typography-micro text-muted-foreground">
                  <DisclosureSummary className="hover:text-foreground">{t('chat.permissionCard.showDetails')}</DisclosureSummary>
                  <p dir="ltr" className="font-mono">{evalSummary.eval_version} · {evalSummary.track} · {evalSummary.verify_mode}</p>
                </details>
              </div>
              <span className="typography-micro text-muted-foreground">
                更新于 {formatTimestampCompact(evalSummary.computed_at)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 @[620px]/eval:grid-cols-4">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 typography-micro text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-[var(--status-success)]" />
                  <span>已采集指标</span>
                </div>
                <div className="mt-1 typography-ui-header font-semibold text-foreground tabular-nums">
                  {metrics.length ? `${filterCounts.get('measured')} / ${metrics.length}` : missing}
                </div>
              </div>
              <div className="min-w-0">
                <div className="typography-micro text-muted-foreground">不适用 (N/A)</div>
                <div className="mt-1 typography-ui-header font-semibold text-foreground tabular-nums">
                  {metrics.length ? filterCounts.get('not_applicable') : missing}
                </div>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 typography-micro text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-[var(--status-warning)]" />
                  <span>数据缺失</span>
                </div>
                <div className="mt-1 typography-ui-header font-semibold text-foreground tabular-nums">
                  {metrics.length ? filterCounts.get('unavailable') : missing}
                </div>
              </div>
              <div className="min-w-0">
                <div className="typography-micro text-muted-foreground">场景通过情况</div>
                <div className="mt-1 typography-ui-header font-semibold text-foreground tabular-nums">
                  {evalSummary.overall.total_scenarios > 0
                    ? `${evalSummary.overall.passed_scenarios} / ${evalSummary.overall.total_scenarios}` : missing}
                  {evalSummary.overall.failed_scenarios > 0 ? (
                    <span className="ms-1.5 text-xs text-[var(--status-error-text)]">
                      ({evalSummary.overall.failed_scenarios} 失败)
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap items-center gap-0.5 oc-recessed rounded-lg p-0.5">
              {EVAL_STATUS_FILTER_OPTIONS.map((option) => {
                const active = statusFilter === option.id;
                const count = filterCounts.get(option.id) ?? 0;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-eval-filter={option.id}
                    aria-pressed={active}
                    onClick={() => setStatusFilter(option.id)}
                    className={cn(
                      'inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
                      active
                        ? 'oc-raised text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{option.label}</span>
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 font-mono typography-micro tabular-nums',
                        active ? 'bg-muted/70 text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {evalSummary.source_path ? (
              <button
                type="button"
                onClick={() =>
                  openCodeDrawer({
                    mode: 'file',
                    filePath: evalSummary.source_path,
                    targetDirectory,
                  })
                }
                className="inline-flex min-w-0 items-center gap-1 font-mono typography-micro text-muted-foreground hover:text-foreground hover:underline"
              >
                <Icon name="file-code" className="size-3.5 shrink-0" />
                <span>{evalSummary.source_path.split(/[\\/]/).at(-1)}</span>
              </button>
            ) : null}
          </div>

          {filteredMetrics.length === 0 ? (
            <div className="oc-tile rounded-lg p-6 text-center text-xs text-muted-foreground">
              当前筛选条件下暂无 Eval 指标。
            </div>
          ) : (
            <div className="space-y-4">
              {EVAL_GROUP_META.map((group) => {
                const groupMetrics = filteredMetrics.filter((metric) => metric.group === group.id);
                if (groupMetrics.length === 0) return null;

                return (
                  <section
                    key={group.id}
                    data-eval-group={group.id}
                    className="space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted pb-2">
                      <div>
                        <h4 className="typography-ui-label font-semibold text-foreground">{group.label}</h4>
                        <p className="typography-micro text-muted-foreground">{group.description}</p>
                      </div>
                      <span className="font-mono typography-micro text-muted-foreground">
                        {groupMetrics.length} 项
                      </span>
                    </div>

                    <div className="divide-y divide-edge-muted">
                      {groupMetrics.map((metric) => {
                        const statusMeta = EVAL_STATUS_META.get(metric.status) ?? {
                          label: metric.status,
                          className: 'bg-muted/60 text-muted-foreground',
                          dotClassName: 'bg-muted-foreground/50',
                        };
                        const unavailable = metric.status === 'unavailable' || (metric.status === 'measured' &&
                          (metric.value === null || (metric.kind === 'rate' && metric.denominator === 0)));
                        const formattedValue = unavailable ? missing : formatEvalMetricValue(metric);
                        const ratioDetail = unavailable ? null : formatEvalRatioDetail(metric);
                        const displayName = EVAL_METRIC_LABELS.get(metric.key) ?? metric.key;

                        return (
                          <div
                            key={metric.key}
                            data-eval-metric-key={metric.key}
                            data-eval-metric-status={metric.status}
                            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5"
                          >
                            <div className="min-w-0 flex-[1_1_12rem] space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="typography-ui-label font-medium text-foreground">{displayName}</span>
                                <span className="font-mono typography-micro text-muted-foreground">
                                  {metric.key}
                                </span>
                                {metric.lower_is_better ? (
                                  <span className="rounded bg-muted px-1 typography-micro text-muted-foreground">
                                    越低越好
                                  </span>
                                ) : null}
                              </div>
                              {metric.reason ? (
                                <p className="typography-micro text-muted-foreground">{metric.reason}</p>
                              ) : null}
                            </div>

                            <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
                              {ratioDetail ? (
                                <span className="font-mono typography-micro text-muted-foreground tabular-nums">
                                  ({ratioDetail})
                                </span>
                              ) : null}
                              <span
                                className={cn(
                                  'min-w-[3.5rem] text-end font-mono text-xs font-semibold tabular-nums',
                                  metric.status === 'measured' ? 'text-foreground' : 'text-muted-foreground',
                                )}
                              >
                                {formattedValue}
                              </span>
                              <span
                                className={cn(
                                  'inline-flex min-w-[4.75rem] items-center justify-center gap-1.5 rounded-full px-2 py-0.5 typography-micro font-medium',
                                  statusMeta.className,
                                )}
                              >
                                <span className={cn('size-1.5 rounded-full', statusMeta.dotClassName)} />
                                <span>{statusMeta.label}</span>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
