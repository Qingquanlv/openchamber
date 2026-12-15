import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import type {
  RetroCandidate,
  RetroFrictionPattern,
  RetroHotspot,
  RetroLayer,
  RetroLedger,
  RetroRecord,
} from '@/hooks/useAppStudioRunInsights';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import {
  formatDurationSeconds,
  formatTimestampCompact,
  RETRO_LAYERS,
  RETRO_STATE_META,
} from './insightsModel';

interface RetroLedgerViewProps {
  targetDirectory: string;
  ledger: RetroLedger;
  items: RetroCandidate[];
  countsByLayer: Map<RetroLayer, number>;
  record?: RetroRecord | null;
  patterns?: RetroFrictionPattern[];
  hotspots?: RetroHotspot[];
  pendingById: Map<string, boolean>;
  decisionErrorById: Map<string, string>;
  onDecide: (candidateId: string, action: 'apply' | 'reject', note?: string) => Promise<boolean>;
}

export const RetroLedgerView: React.FC<RetroLedgerViewProps> = ({
  targetDirectory,
  ledger,
  items,
  countsByLayer,
  record = null,
  patterns = [],
  hotspots = [],
  pendingById,
  decisionErrorById,
  onDecide,
}) => {
  const [noteById, setNoteById] = React.useState<Map<string, string>>(() => new Map());
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  const setCandidateNote = (candidateId: string, value: string) => {
    setNoteById((prev) => {
      const next = new Map(prev);
      next.set(candidateId, value);
      return next;
    });
  };

  return (
    <div
      data-retro-ledger-view="true"
      className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Icon name="sparkling" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="text-xs font-semibold text-foreground">
            三层 Retro 改进账本 (ImprovementLedgerV1)
          </span>
          {ledger.latest_run_id ? (
            <span
              title={ledger.latest_run_id}
              className="max-w-full truncate rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground"
            >
              {ledger.latest_run_id}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-muted-foreground tabular-nums">
          <span>已验证 Slice: {ledger.verified_slice_ids.length}</span>
          <span>提案总数: {items.length}</span>
          <span>摩擦观测: {patterns.length}</span>
          {ledger.rejected_cooldowns.length > 0 ? (
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5">
              冷却忽略: {ledger.rejected_cooldowns.length}
            </span>
          ) : null}
        </div>
      </div>

      {record ? (
        <section
          data-retro-observation-summary="true"
          className="space-y-2.5 rounded-lg border border-border/70 bg-background p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
            <div className="flex items-center gap-2">
              <Icon name="history" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="text-xs font-semibold text-foreground">
                本次 Retro 复盘观测 ({record.slice_id})
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-muted-foreground">
              {record.summary.verified_at ? (
                <span>验证时间: {formatTimestampCompact(record.summary.verified_at)}</span>
              ) : null}
              {record.episodic ? <span>已摄取运行: {record.episodic.ingested_runs}</span> : null}
            </div>
          </div>

          {Object.keys(record.summary.stage_attempts).length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(record.summary.stage_attempts).map(([stage, count]) => {
                const secs = record.summary.stage_seconds[stage];
                return (
                  <span
                    key={stage}
                    className="rounded-md bg-muted/60 px-2 py-0.5 font-mono text-[0.6875rem] text-muted-foreground"
                  >
                    {stage}: {count}次
                    {typeof secs === 'number' ? ` · ${formatDurationSeconds(secs)}` : ''}
                  </span>
                );
              })}
            </div>
          ) : null}

          {record.knowledge_paths.length > 0 || record.baseline_paths.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[0.6875rem] font-medium text-muted-foreground">
                已沉淀知识与基线产物 ({record.knowledge_paths.length + record.baseline_paths.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[...record.knowledge_paths, ...record.baseline_paths].map((filePath) => (
                  <button
                    key={filePath}
                    type="button"
                    onClick={() =>
                      openCodeDrawer({
                        mode: 'file',
                        filePath,
                        targetDirectory,
                      })
                    }
                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/60 bg-muted/20 px-2 py-0.5 font-mono text-[0.6875rem] text-foreground transition-colors hover:bg-interactive-hover"
                  >
                    <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate">{filePath}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {hotspots.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
              <span className="text-muted-foreground">回归热点模块:</span>
              {hotspots.map((hotspot) => (
                <span
                  key={hotspot.module}
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground"
                >
                  <span className="size-1.5 rounded-full bg-amber-500" />
                  <span>
                    {hotspot.module} ({hotspot.distinct_slices.length} Slice)
                  </span>
                </span>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="space-y-4">
        {RETRO_LAYERS.map((layer) => {
          const layerItems = items.filter((item) => item.layer === layer.id);
          const layerPatterns = patterns.filter((pattern) => pattern.event.layer === layer.id);
          const layerCount = countsByLayer.get(layer.id) ?? layerItems.length;

          return (
            <section
              key={layer.id}
              data-retro-layer={layer.id}
              className="space-y-2.5 rounded-lg border border-border/70 bg-background p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
                <div className="flex min-w-0 items-start gap-2">
                  <Icon name={layer.icon} className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-foreground">{layer.title}</h3>
                    <p className="text-[0.6875rem] text-muted-foreground">{layer.subtitle}</p>
                  </div>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-md px-2 py-0.5 font-mono text-[0.6875rem] font-medium tabular-nums',
                    layer.badgeClassName,
                  )}
                >
                  {layerCount} 项
                </span>
              </div>

              {layerItems.length === 0 && layerPatterns.length === 0 ? (
                <div className="rounded-md border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
                  当前层级暂无改进提案。
                </div>
              ) : (
                <div className="space-y-2.5">
                  {layerItems.map((cand) => {
                    const stateMeta = RETRO_STATE_META.get(cand.state) ?? {
                      label: cand.state,
                      className: 'bg-muted/60 text-muted-foreground',
                      dotClassName: 'bg-muted-foreground/50',
                    };
                    const isPending = Boolean(pendingById.get(cand.id));
                    const decisionError = decisionErrorById.get(cand.id) ?? null;
                    const deltaEntries = cand.expected_delta
                      ? Object.entries(cand.expected_delta)
                      : [];
                    const isActionable = cand.state === 'proposed';

                    return (
                      <article
                        key={cand.id}
                        data-retro-card={cand.id}
                        data-retro-state={cand.state}
                        className="space-y-2 rounded-lg border border-border/70 bg-muted/10 p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-foreground">
                                {cand.title || cand.event.key}
                              </span>
                              <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                                {cand.id}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
                              <span>模块: {cand.event.module}</span>
                              <span>·</span>
                              <span>阶段: {cand.event.stage}</span>
                              <span>·</span>
                              <span className="font-mono">{cand.proposed_at_run_id}</span>
                            </div>
                          </div>

                          <span
                            className={cn(
                              'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium',
                              stateMeta.className,
                            )}
                          >
                            <span className={cn('size-1.5 rounded-full', stateMeta.dotClassName)} />
                            <span>{stateMeta.label}</span>
                          </span>
                        </div>

                        {cand.summary || cand.note ? (
                          <p className="text-xs text-foreground/90">{cand.summary || cand.note}</p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2 text-[0.6875rem]">
                          <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-muted-foreground">
                            观察窗口: {cand.observed_slice_ids.length}/{cand.observe_runs}
                          </span>
                          {cand.applied_at ? (
                            <span className="text-muted-foreground">
                              决策时间: {formatTimestampCompact(cand.applied_at)}
                            </span>
                          ) : null}
                          {cand.delta_chips?.map((chip) => (
                            <span
                              key={chip}
                              className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-foreground"
                            >
                              {chip}
                            </span>
                          ))}
                          {deltaEntries.map(([metricKey, deltaVal]) => {
                            const roundedPct = Math.round(deltaVal * 100);
                            const displayPct =
                              deltaVal > 0
                                ? `+${roundedPct}%`
                                : deltaVal < 0
                                  ? `${roundedPct === 0 ? Math.round(deltaVal * 1000) / 10 : roundedPct}%`
                                  : '0%';
                            const badgeStyle =
                              deltaVal > 0
                                ? 'bg-muted/60 text-emerald-700 dark:text-emerald-400'
                                : deltaVal < 0
                                  ? 'bg-muted/60 text-rose-600 dark:text-rose-400'
                                  : 'bg-muted/60 text-muted-foreground';
                            return (
                              <span
                                key={metricKey}
                                data-retro-delta-metric={metricKey}
                                className={cn('rounded-md px-1.5 py-0.5 font-mono', badgeStyle)}
                              >
                                {metricKey}: {displayPct}
                              </span>
                            );
                          })}
                        </div>

                        {cand.baseline_regressions.length > 0 ? (
                          <div className="rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1 text-[0.6875rem] text-foreground">
                            基线回退标记: {cand.baseline_regressions.join(', ')}
                          </div>
                        ) : null}

                        {cand.artifact ? (
                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                openCodeDrawer({
                                  mode: 'file',
                                  filePath: cand.artifact?.path ?? null,
                                  targetDirectory,
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-background px-2 py-1 font-mono text-[0.6875rem] text-foreground transition-colors hover:bg-interactive-hover"
                            >
                              <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
                              <span>{cand.artifact.path}</span>
                            </button>
                          </div>
                        ) : null}

                        {decisionError ? (
                          <div
                            role="alert"
                            data-retro-error={cand.id}
                            className="flex items-center gap-1.5 rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
                          >
                            <Icon name="error-warning" className="size-3.5 shrink-0" />
                            <span>{decisionError}</span>
                          </div>
                        ) : null}

                        {isActionable ? (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2">
                            <input
                              type="text"
                              value={noteById.get(cand.id) ?? ''}
                              onChange={(event) => setCandidateNote(cand.id, event.target.value)}
                              disabled={isPending}
                              placeholder="审批或忽略说明（可选）..."
                              aria-label={`提案 ${cand.id} 备注`}
                              className="h-7 min-w-[12rem] flex-1 rounded-md border border-border/80 bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                            />
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                data-retro-reject={cand.id}
                                disabled={isPending}
                                onClick={() => void onDecide(cand.id, 'reject', noteById.get(cand.id))}
                                className="h-7 px-2.5 text-xs"
                              >
                                <Icon name="close" className="me-1 size-3.5" />
                                <span>忽略</span>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                data-retro-apply={cand.id}
                                disabled={isPending}
                                onClick={() => void onDecide(cand.id, 'apply', noteById.get(cand.id))}
                                className="h-7 px-2.5 text-xs"
                              >
                                {isPending ? (
                                  <Icon name="loader-4" className="me-1 size-3.5 animate-spin" />
                                ) : (
                                  <Icon name="check" className="me-1 size-3.5" />
                                )}
                                <span>批准并应用</span>
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                  {layerPatterns.map((pattern) => (
                    <article
                      key={pattern.fingerprint}
                      data-retro-pattern={pattern.fingerprint}
                      className="space-y-1.5 rounded-lg border border-dashed border-border/80 bg-muted/15 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-foreground">
                            {pattern.event.key}
                          </span>
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                            阶段: {pattern.event.stage} · 模块: {pattern.event.module}
                          </span>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium text-foreground">
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              pattern.promotion_suggested ? 'bg-sky-500' : 'bg-amber-500',
                            )}
                          />
                          <span>
                            {pattern.promotion_suggested
                              ? `已达晋升阈值 (${pattern.distinct_slices.length}/2 Slice)`
                              : `摩擦观测中 (${pattern.distinct_slices.length}/2 Slice 复现后自动晋升)`}
                          </span>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-muted-foreground">
                        <span>累计出现: {pattern.occurrences} 次</span>
                        {pattern.distinct_slices.length > 0 ? (
                          <span className="font-mono">
                            涉及 Slice: {pattern.distinct_slices.join(', ')}
                          </span>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
