import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import type {
  RetroCandidate,
  RetroLayer,
  RetroLedger,
} from '@/hooks/useAppStudioRunInsights';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import {
  formatTimestampCompact,
  RETRO_LAYERS,
  RETRO_STATE_META,
} from './insightsModel';

interface RetroLedgerViewProps {
  targetDirectory: string;
  ledger: RetroLedger;
  items: RetroCandidate[];
  countsByLayer: Map<RetroLayer, number>;
  pendingById: Map<string, boolean>;
  decisionErrorById: Map<string, string>;
  onDecide: (candidateId: string, action: 'apply' | 'reject', note?: string) => Promise<boolean>;
}

export const RetroLedgerView: React.FC<RetroLedgerViewProps> = ({
  targetDirectory,
  ledger,
  items,
  countsByLayer,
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
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/20 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Icon name="sparkling" className="size-4 shrink-0 text-primary" />
          <span className="text-xs font-semibold text-foreground">
            三层 Retro 改进账本 (ImprovementLedgerV1)
          </span>
          {ledger.latest_run_id ? (
            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
              {ledger.latest_run_id}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-muted-foreground">
          <span>已验证 Slice: {ledger.verified_slice_ids.length}</span>
          <span>提案总数: {items.length}</span>
          {ledger.rejected_cooldowns.length > 0 ? (
            <span className="rounded border border-border/70 bg-background px-1.5 py-0.5">
              冷却忽略: {ledger.rejected_cooldowns.length}
            </span>
          ) : null}
        </div>
      </div>

      <div className="space-y-4">
        {RETRO_LAYERS.map((layer) => {
          const layerItems = items.filter((item) => item.layer === layer.id);
          const layerCount = countsByLayer.get(layer.id) ?? layerItems.length;

          return (
            <section
              key={layer.id}
              data-retro-layer={layer.id}
              className="space-y-2.5 rounded-lg border border-border/80 bg-background p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2">
                <div className="flex min-w-0 items-start gap-2">
                  <Icon name={layer.icon} className="mt-0.5 size-4 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-foreground">{layer.title}</h3>
                    <p className="text-[0.6875rem] text-muted-foreground">{layer.subtitle}</p>
                  </div>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded-full border px-2 py-0.5 font-mono text-[0.6875rem] font-medium tabular-nums',
                    layer.badgeClassName,
                  )}
                >
                  {layerCount} 项
                </span>
              </div>

              {layerItems.length === 0 ? (
                <div className="rounded-md border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
                  当前层级暂无改进提案。
                </div>
              ) : (
                <div className="space-y-2.5">
                  {layerItems.map((cand) => {
                    const stateMeta = RETRO_STATE_META.get(cand.state) ?? {
                      label: cand.state,
                      className: 'border-border bg-muted text-muted-foreground',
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
                        className="space-y-2 rounded-lg border border-border/80 bg-muted/10 p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-foreground">
                                {cand.title || cand.event.key}
                              </span>
                              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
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
                              'shrink-0 rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium',
                              stateMeta.className,
                            )}
                          >
                            {stateMeta.label}
                          </span>
                        </div>

                        {cand.summary || cand.note ? (
                          <p className="text-xs text-foreground/90">{cand.summary || cand.note}</p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2 text-[0.6875rem]">
                          <span className="rounded border border-border/70 bg-background px-1.5 py-0.5 font-mono text-muted-foreground">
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
                              className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-emerald-700"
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
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                                : deltaVal < 0
                                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-700'
                                  : 'border-border/70 bg-muted text-muted-foreground';
                            return (
                              <span
                                key={metricKey}
                                data-retro-delta-metric={metricKey}
                                className={cn('rounded border px-1.5 py-0.5 font-mono', badgeStyle)}
                              >
                                {metricKey}: {displayPct}
                              </span>
                            );
                          })}
                        </div>

                        {cand.baseline_regressions.length > 0 ? (
                          <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[0.6875rem] text-amber-800">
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
                              className="inline-flex items-center gap-1 rounded border border-border/80 bg-background px-2 py-1 font-mono text-[0.6875rem] text-primary hover:border-primary/50 hover:bg-primary/5"
                            >
                              <Icon name="file-code" className="size-3.5 shrink-0" />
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
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
