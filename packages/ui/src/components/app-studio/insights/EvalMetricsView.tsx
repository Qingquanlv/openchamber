import { useI18n } from '@/lib/i18n';
import type { QualitySummary } from '@/lib/app-studio/apiSchemas';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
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
  quality?:QualitySummary;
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

  const {t}=useI18n();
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

  const breakdown = evalSummary?.overall.issue_breakdown;

  return (
    <div
      data-eval-metrics-view="true"
      className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4"
    >
      <section
        data-eval-live-telemetry="true"
        className="rounded-lg border border-border/70 bg-muted/15 p-3"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Icon name="pulse" className="size-3.5 shrink-0 text-muted-foreground" />
            <span>OpenChamber 实时会话开销统计</span>
          </div>
          <span className="text-[0.6875rem] text-muted-foreground">
            {telemetry.sessionCount > 0
              ? `已关联 ${telemetry.sessionCount} 个活跃/历史会话`
              : '未检测到活跃会话开销'}
          </span>
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
          <div className="rounded-md border border-border/70 bg-background px-2.5 py-2">
            <div className="text-[0.6875rem] text-muted-foreground">总 Token 消耗</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
              {formatTokenCount(telemetry.totalTokens)}
            </div>
          </div>

          <div className="rounded-md border border-border/70 bg-background px-2.5 py-2">
            <div className="text-[0.6875rem] text-muted-foreground">输入 / 输出 Token</div>
            <div className="mt-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
              {telemetry.inputTokens === null && telemetry.outputTokens === null
                ? '—'
                : `${formatTokenCount(telemetry.inputTokens)} / ${formatTokenCount(telemetry.outputTokens)}`}
            </div>
          </div>

          <div className="rounded-md border border-border/70 bg-background px-2.5 py-2">
            <div className="text-[0.6875rem] text-muted-foreground">Prompt 缓存命中率</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
              {formatCacheHitPercent(telemetry.cacheHitPercent)}
            </div>
          </div>

          <div className="rounded-md border border-border/70 bg-background px-2.5 py-2">
            <div className="text-[0.6875rem] text-muted-foreground">累计模型费用 (USD)</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
              {formatUsdCost(telemetry.costUsd)}
            </div>
          </div>
        </div>
      </section>

      {quality && (
        <section className="space-y-3 text-xs tabular-nums">
          <dl>
            {Object.entries(quality.quality_metrics).map(([key, value]) => (
              <div key={key} className="flex justify-between">
                <dt>{key}</dt>
                <dd>{value ?? '—'}</dd>
              </div>
            ))}
          </dl>
          {!quality.history.length && <p>{t('studio.quality.recent')} · —</p>}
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
                  {Object.keys(group.lifetime).map((metric) => (
                    <tr key={metric} className="border-t border-border">
                      <td className="py-1 [overflow-wrap:anywhere]">{metric}</td>
                      {[group.lifetime[metric], group.recent[metric]].map((rate, index) => (
                        <td key={index} className="text-center">
                          {rate?.samples && rate.value !== null ? (rate.value * 100).toFixed(1) + '%' : '—'} (n=
                          {rate?.samples ?? 0})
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
          className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/80 p-8 text-center text-xs text-muted-foreground"
        >
          <Icon name="bar-chart-box" className="size-7 text-muted-foreground/60" />
          <p className="font-medium text-foreground">暂无 Eval 评测摘要</p>
          <p>完成至少一个阶段检查或封存验证后，Host 将自动投影 25 项确定性指标。</p>
        </div>
      ) : (
        <>
          <section className="space-y-3 rounded-lg border border-border/70 bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Tier-1 确定性评测总览
                </span>
                <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                  {evalSummary.eval_version}
                </span>
                <span className="rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">
                  {evalSummary.track} · {evalSummary.verify_mode}
                </span>
              </div>
              <span className="text-[0.6875rem] text-muted-foreground">
                更新于 {formatTimestampCompact(evalSummary.computed_at)}
              </span>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
              <div className="rounded-md border border-border/60 bg-muted/15 px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  <span>已采集指标</span>
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
                  {evalSummary.overall.measured} / {metrics.length || 25}
                </div>
              </div>
              <div className="rounded-md border border-border/60 bg-muted/15 px-2.5 py-2">
                <div className="text-[0.6875rem] text-muted-foreground">不适用 (N/A)</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
                  {evalSummary.overall.not_applicable}
                </div>
              </div>
              <div className="rounded-md border border-border/60 bg-muted/15 px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-amber-500" />
                  <span>数据缺失</span>
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
                  {evalSummary.overall.unavailable}
                </div>
              </div>
              <div className="rounded-md border border-border/60 bg-muted/15 px-2.5 py-2">
                <div className="text-[0.6875rem] text-muted-foreground">场景通过情况</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
                  {evalSummary.overall.passed_scenarios} / {evalSummary.overall.total_scenarios}
                  {evalSummary.overall.failed_scenarios > 0 ? (
                    <span className="ms-1.5 text-xs text-destructive">
                      ({evalSummary.overall.failed_scenarios} 失败)
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            {breakdown ? (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2 text-[0.6875rem]">
                <span className="font-medium text-muted-foreground">归因路由分布:</span>
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono">L0 环境: {breakdown.l0_env}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
                  L1 适配器: {breakdown.l1_adapter}
                </span>
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono">L2 Spec: {breakdown.l2_spec}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono">L3 代码: {breakdown.l3_code}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono">未归因: {breakdown.unknown}</span>
              </div>
            ) : null}
          </section>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-muted/50 p-0.5">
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
                        ? 'bg-background text-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{option.label}</span>
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 font-mono text-[0.625rem] tabular-nums',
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
                className="inline-flex items-center gap-1 font-mono text-[0.6875rem] text-muted-foreground hover:text-foreground hover:underline"
              >
                <Icon name="file-code" className="size-3.5" />
                <span>{evalSummary.source_path}</span>
              </button>
            ) : null}
          </div>

          {filteredMetrics.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border/80 p-6 text-center text-xs text-muted-foreground">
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
                    className="space-y-2 rounded-lg border border-border/70 bg-background p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <div>
                        <h4 className="text-xs font-semibold text-foreground">{group.label}</h4>
                        <p className="text-[0.6875rem] text-muted-foreground">{group.description}</p>
                      </div>
                      <span className="font-mono text-[0.6875rem] text-muted-foreground">
                        {groupMetrics.length} 项
                      </span>
                    </div>

                    <div className="divide-y divide-border/50">
                      {groupMetrics.map((metric) => {
                        const statusMeta = EVAL_STATUS_META.get(metric.status) ?? {
                          label: metric.status,
                          className: 'bg-muted/60 text-muted-foreground',
                          dotClassName: 'bg-muted-foreground/50',
                        };
                        const formattedValue = formatEvalMetricValue(metric);
                        const ratioDetail = formatEvalRatioDetail(metric);
                        const displayName = EVAL_METRIC_LABELS.get(metric.key) ?? metric.key;

                        return (
                          <div
                            key={metric.key}
                            data-eval-metric-key={metric.key}
                            data-eval-metric-status={metric.status}
                            className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-1 last:pb-0"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-medium text-foreground">{displayName}</span>
                                <span className="font-mono text-[0.625rem] text-muted-foreground">
                                  {metric.key}
                                </span>
                                {metric.lower_is_better ? (
                                  <span className="rounded bg-muted px-1 text-[0.625rem] text-muted-foreground">
                                    越低越好
                                  </span>
                                ) : null}
                              </div>
                              {metric.reason ? (
                                <p className="text-[0.6875rem] text-muted-foreground">{metric.reason}</p>
                              ) : null}
                            </div>

                            <div className="flex shrink-0 items-center gap-2">
                              {ratioDetail ? (
                                <span className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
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
                                  'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[0.625rem] font-medium',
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
