import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { QualityReport } from '@/hooks/useAppStudioRunInsights';
import { cn } from '@/lib/utils';
import { formatTimestampCompact } from './insightsModel';

interface QualityReportViewProps {
  report: QualityReport | null;
}

const RECOMMENDATION_META = {
  ready: {
    label: '可发布',
    className: 'bg-muted/60 text-foreground',
    dotClassName: 'bg-emerald-500',
  },
  conditional: {
    label: '需人工复核',
    className: 'bg-muted/60 text-foreground',
    dotClassName: 'bg-amber-500',
  },
  block: {
    label: '阻断发布',
    className: 'bg-muted/60 text-foreground',
    dotClassName: 'bg-rose-500',
  },
} satisfies Record<
  QualityReport['release_recommendation'],
  { label: string; className: string; dotClassName: string }
>;

const ISSUE_STATUS_META = {
  resolved: {
    label: '已解决',
    className: 'bg-muted/60 text-foreground',
    dotClassName: 'bg-emerald-500',
  },
  open: {
    label: '未关闭',
    className: 'bg-muted/60 text-foreground',
    dotClassName: 'bg-rose-500',
  },
  dismissed: {
    label: '已忽略',
    className: 'bg-muted/60 text-muted-foreground',
    dotClassName: 'bg-muted-foreground/50',
  },
} satisfies Record<
  'resolved' | 'open' | 'dismissed',
  { label: string; className: string; dotClassName: string }
>;

export const QualityReportView: React.FC<QualityReportViewProps> = ({ report }) => {
  if (!report) {
    return (
      <div
        data-quality-report-view="true"
        className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground"
      >
        <Icon name="file-code" className="size-7 text-muted-foreground/50" />
        <p className="text-xs">当前 Slice 尚未生成质量报告（quality-report.yaml）。</p>
      </div>
    );
  }

  const recMeta = RECOMMENDATION_META[report.release_recommendation];

  return (
    <div
      data-quality-report-view="true"
      className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4"
    >
      <section className="space-y-2.5 border-b border-border/60 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="text-xs font-semibold text-foreground">
              全过程质量报告 (QualityReportV1)
            </span>
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
              {report.slice_id}
            </span>
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
              {report.track}
            </span>
          </div>
          <span
            data-quality-report-recommendation={report.release_recommendation}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium',
              recMeta.className,
            )}
          >
            <span className={cn('size-1.5 shrink-0 rounded-full', recMeta.dotClassName)} />
            <span>{recMeta.label}</span>
          </span>
        </div>

        {report.verdict_summary ? (
          <p className="text-xs text-foreground/90">{report.verdict_summary}</p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 text-[0.6875rem] text-muted-foreground">
          {report.recorded_at ? (
            <span>生成时间: {formatTimestampCompact(report.recorded_at)}</span>
          ) : null}
          {report.verified_commit_sha ? (
            <span className="font-mono">Commit: {report.verified_commit_sha.slice(0, 12)}</span>
          ) : null}
        </div>
      </section>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2.5">
        <div className="min-w-0 rounded-lg border border-border/70 bg-background p-2.5">
          <div className="text-[0.6875rem] text-muted-foreground">验证修复轮次</div>
          <div className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
            {report.verify_fix_cycles_used} / {report.max_verify_fix_cycles}
          </div>
        </div>
        <div className="min-w-0 rounded-lg border border-border/70 bg-background p-2.5">
          <div className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            <span>已解决问题</span>
          </div>
          <div className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
            {report.resolved_issue_count}
          </div>
        </div>
        <div className="min-w-0 rounded-lg border border-border/70 bg-background p-2.5">
          <div className="text-[0.6875rem] text-muted-foreground">未关闭问题</div>
          <div
            className={cn(
              'mt-1 font-mono text-sm font-semibold tabular-nums',
              report.open_issue_count > 0 ? 'text-destructive' : 'text-foreground',
            )}
          >
            {report.open_issue_count}
          </div>
        </div>
        <div className="min-w-0 rounded-lg border border-border/70 bg-background p-2.5">
          <div className="text-[0.6875rem] text-muted-foreground">探索性测试</div>
          <div
            title={
              report.exploration_executed
                ? '已执行'
                : report.exploration_stop_reason || '未执行'
            }
            className="mt-1 break-words text-xs font-medium text-foreground"
          >
            {report.exploration_executed
              ? '已执行'
              : report.exploration_stop_reason || '未执行'}
          </div>
        </div>
      </section>

      {report.promoted_cases.length > 0 ||
      report.coverage_promoted_cases.length > 0 ||
      report.review_candidates.length > 0 ? (
        <section className="space-y-2 rounded-lg border border-border/70 bg-background p-3">
          <h3 className="text-xs font-semibold text-foreground">沉淀与待审用例</h3>
          {report.promoted_cases.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
              <span className="text-muted-foreground">已沉淀用例:</span>
              {report.promoted_cases.map((caseId) => (
                <span
                  key={caseId}
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground"
                >
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  <span>{caseId}</span>
                </span>
              ))}
            </div>
          ) : null}
          {report.coverage_promoted_cases.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
              <span className="text-muted-foreground">覆盖率沉淀:</span>
              {report.coverage_promoted_cases.map((caseId) => (
                <span
                  key={caseId}
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground"
                >
                  <span className="size-1.5 rounded-full bg-sky-500" />
                  <span>{caseId}</span>
                </span>
              ))}
            </div>
          ) : null}
          {report.review_candidates.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem]">
              <span className="text-muted-foreground">待审候选:</span>
              {report.review_candidates.map((caseId) => (
                <span
                  key={caseId}
                  className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground"
                >
                  <span className="size-1.5 rounded-full bg-amber-500" />
                  <span>{caseId}</span>
                </span>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-2.5 rounded-lg border border-border/70 bg-background p-3">
        <div className="flex items-center justify-between border-b border-border/60 pb-2">
          <h3 className="text-xs font-semibold text-foreground">问题账本 (Issues)</h3>
          <span className="font-mono text-[0.6875rem] text-muted-foreground">
            共 {report.issues.length} 项
          </span>
        </div>

        {report.issues.length === 0 ? (
          <div className="rounded-md border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
            本次验证无未闭环或历史问题记录。
          </div>
        ) : (
          <div className="space-y-2">
            {report.issues.map((issue) => {
              const statusMeta = ISSUE_STATUS_META[issue.status];
              return (
                <article
                  key={issue.issue_id}
                  data-quality-issue={issue.issue_id}
                  className="space-y-1.5 rounded-lg border border-border/70 bg-muted/10 p-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-foreground">
                          {issue.title || issue.issue_id}
                        </span>
                        <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                          {issue.issue_id}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
                        <span>分类: {issue.category}</span>
                        <span>·</span>
                        <span>来源: {issue.origin}</span>
                        {issue.route ? (
                          <>
                            <span>·</span>
                            <span>路由: {issue.route}</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium',
                        statusMeta.className,
                      )}
                    >
                      <span className={cn('size-1.5 rounded-full', statusMeta.dotClassName)} />
                      <span>{statusMeta.label}</span>
                    </span>
                  </div>
                  {issue.first_seen_anchor ? (
                    <div className="truncate font-mono text-[0.6875rem] text-muted-foreground">
                      {issue.first_seen_anchor}
                    </div>
                  ) : null}
                  {issue.open_reason || issue.dismissal_reason ? (
                    <p className="text-xs text-foreground/85">
                      {issue.open_reason || issue.dismissal_reason}
                    </p>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
