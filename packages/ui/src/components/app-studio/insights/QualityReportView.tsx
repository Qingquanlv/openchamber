import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  isQualityDigest,
  type IssueDecision,
  type QualityReport,
  type QualitySummary,
} from '@/lib/app-studio/apiSchemas';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { findProjectDirForTarget } from '@/stores/appStudioStageHelpers';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { formatTimestampCompact } from './insightsModel';

interface QualityReportViewProps {
  targetDirectory?: string;
  report: QualityReport | null;
  summary?: QualitySummary | null;
  readOnly?: boolean;
  onRefresh?: () => void;
  onOpenTests: () => void;
}

type Choice = IssueDecision['decision'];
const CHOICES: readonly Choice[] = ['known_issue', 'not_issue', 'fix_now'];

const RECOMMENDATION_META = {
  ready: {
    label: '可发布',
    desc: '所有封存验证用例通过且无阻断性未关闭问题，可按当前版本交付。',
    className: 'bg-muted/60 text-foreground',
    dotClassName: 'bg-emerald-500',
    borderClassName: 'border-s-emerald-500',
  },
  conditional: {
    label: '需人工复核',
    desc: '存在覆盖边界、停机限制或待审候选，需人工确认后再放行。',
    className: 'bg-muted/60 text-foreground',
    dotClassName: 'bg-amber-500',
    borderClassName: 'border-s-amber-500',
  },
  block: {
    label: '阻断发布',
    desc: '存在未关闭阻断缺陷或验证失败，修复并重新通过前禁止发布。',
    className: 'bg-muted/60 text-foreground',
    dotClassName: 'bg-rose-500',
    borderClassName: 'border-s-rose-500',
  },
} satisfies Record<
  QualityReport['release_recommendation'],
  { label: string; desc: string; className: string; dotClassName: string; borderClassName: string }
>;

const ISSUE_STATUS_META: Record<
  string,
  { label: string; className: string; dotClassName: string }
> = {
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
};

const BOUNDARY_KIND_META = {
  not_executed: { label: '未执行', dotClassName: 'bg-amber-500' },
  scope_excluded: { label: '范围外', dotClassName: 'bg-sky-500' },
  env_degraded: { label: '环境降级', dotClassName: 'bg-amber-500' },
} as const;

const RISK_PRIORITY_META = {
  critical: { label: 'CRITICAL', dotClassName: 'bg-rose-500' },
  high: { label: 'HIGH', dotClassName: 'bg-rose-500' },
  medium: { label: 'MEDIUM', dotClassName: 'bg-amber-500' },
  low: { label: 'LOW', dotClassName: 'bg-sky-500' },
} as const;

const FAMILY_LABELS: Record<string, string> = {
  api: 'API 接口测试',
  e2e: 'E2E 端到端测试',
  fuzz: 'Fuzz 模糊测试',
  exploratory: '探索性测试',
};

const formatPercent = (passed: number, total: number): string => {
  if (total <= 0) return '—';
  return `${Math.round((passed / total) * 100)}%`;
};

export const QualityReportView: React.FC<QualityReportViewProps> = ({
  targetDirectory = '',
  report,
  summary = null,
  readOnly = false,
  onRefresh,
  onOpenTests,
}) => {
  const { t } = useI18n();
  const [showReleaseHelp, setShowReleaseHelp] = React.useState(false);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const submitQualityReview = useAppStudioStageStore((state) => state.submitQualityReview);

  const pendingIssues = React.useMemo(
    () =>
      (report?.issues ?? []).filter(
        (item) => item.status === 'open' && (!item.decision || item.decision === 'fix_now'),
      ),
    [report],
  );

  const reportDigestKey = `${report?.slice_id ?? ''}:${summary?.report_sha256 ?? ''}:${summary?.round_number ?? 0}`;
  const [selected, setSelected] = React.useState<Map<string, Choice | null | undefined>>(
    () => new Map(pendingIssues.map((i) => [i.issue_id, i.decision])),
  );
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [reviewError, setReviewError] = React.useState('');
  const prevDigestKeyRef = React.useRef(reportDigestKey);

  React.useEffect(() => {
    if (prevDigestKeyRef.current !== reportDigestKey) {
      prevDigestKeyRef.current = reportDigestKey;
      setSelected(new Map(pendingIssues.map((i) => [i.issue_id, i.decision])));
      setReason('');
      setReviewError('');
    }
  }, [pendingIssues, reportDigestKey]);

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
  const collected = summary?.collected_tests ?? 0;
  const passed = summary?.passed_tests ?? 0;
  const failed = summary?.failed_tests ?? 0;
  const skipped = summary?.skipped_tests ?? 0;
  const passRatio = collected > 0 ? Math.max(0, Math.min(100, (passed / collected) * 100)) : 0;
  const projectDir = targetDirectory ? findProjectDirForTarget(targetDirectory) : null;

  const validDigest = isQualityDigest(summary?.report_sha256) ? summary.report_sha256 : null;
  const canReview = Boolean(
    !readOnly && validDigest && summary && !summary.sealed && summary.awaiting_decision,
  );
  const canApprove = Boolean(
    !readOnly &&
      validDigest &&
      summary &&
      summary.sealed &&
      summary.mandatory_passed &&
      !summary.approved &&
      report.release_recommendation === 'conditional',
  );

  const decisions: IssueDecision[] = [];
  for (const { issue_id } of pendingIssues) {
    const decision = selected.get(issue_id);
    if (decision) decisions.push({ issue_id, decision });
  }
  const fixNowCount = decisions.filter((item) => item.decision === 'fix_now').length;

  const handleSaveReview = async () => {
    if (busy || !validDigest || !summary || (!canReview && !canApprove)) return;
    setBusy(true);
    setReviewError('');
    try {
      const scope = {
        round: summary.round_number,
        targetDir: targetDirectory,
        sliceId: report.slice_id,
        digest: validDigest,
      };
      await submitQualityReview(
        canApprove ? { ...scope, reason: reason.trim() } : { ...scope, decisions },
      );
      onRefresh?.();
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const renderDecisionSelector = (issueId?: string) => (
    <select
      className="rounded-md border border-border bg-background p-1 text-xs"
      disabled={busy}
      value={issueId ? (selected.get(issueId) ?? '') : ''}
      aria-label={issueId ?? t('studio.quality.all')}
      onChange={(event) => {
        const rawValue = event.currentTarget.value;
        if (!rawValue) {
          if (issueId) {
            setSelected((prev) => new Map(prev).set(issueId, undefined));
          }
          return;
        }
        const choice = CHOICES.find((c) => c === rawValue);
        if (choice) {
          setSelected((prev) =>
            issueId
              ? new Map(prev).set(issueId, choice)
              : new Map(pendingIssues.map((i) => [i.issue_id, choice])),
          );
        }
      }}
    >
      <option value="">{issueId ? '—' : t('studio.quality.all')}</option>
      {CHOICES.map((c) => (
        <option key={c} value={c}>
          {t(`studio.quality.${c}`)}
        </option>
      ))}
    </select>
  );

  const handleOpenFile = (filePath: string, directory = targetDirectory) => {
    const cleaned = filePath.trim();
    if (!cleaned || !directory) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleaned,
      targetDirectory: directory,
    });
  };

  const showRoundHeader = Boolean(summary && summary.round_number > 0);
  const skippedReasonEntries = Object.entries(summary?.skipped_reasons ?? {});
  const qualityMetricsEntries = Object.entries(summary?.quality_metrics ?? {});

  return (
    <div
      data-quality-report-view="true"
      className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4 [overflow-wrap:anywhere]"
    >
      {/* Block 1: Quality Summary Overview */}
      <section
        data-quality-report-overview="true"
        className="space-y-3 rounded-lg border border-border/70 bg-card p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="text-xs font-semibold text-foreground">
              {showRoundHeader
                ? `${t('studio.quality.report')} #${report.round_number}`
                : '质量总览'}
            </span>
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
              {report.slice_id}
            </span>
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
              {report.track}
            </span>
            {summary?.verify_mode ? (
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                {summary.verify_mode}
              </span>
            ) : null}
            {showRoundHeader && summary ? (
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                {summary.closure_state} {summary.approved ? '✓' : ''}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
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
            <button
              type="button"
              aria-label="发布建议说明"
              aria-expanded={showReleaseHelp}
              data-quality-release-help-toggle="true"
              onClick={() => setShowReleaseHelp((prev) => !prev)}
              className="inline-flex size-5 items-center justify-center rounded-full border border-border/80 bg-background font-mono text-[0.625rem] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              ?
            </button>
          </div>
        </div>

        {showReleaseHelp ? (
          <div
            data-quality-release-help-panel="true"
            className="space-y-1.5 rounded-md border border-border/60 bg-muted/30 p-2.5 text-[0.6875rem]"
          >
            <div className="font-semibold text-foreground">发布建议判定说明</div>
            {(['ready', 'conditional', 'block'] as const).map((status) => {
              const meta = RECOMMENDATION_META[status];
              return (
                <div
                  key={status}
                  className={cn(
                    'flex items-start gap-2 rounded px-1.5 py-1',
                    report.release_recommendation === status && 'bg-background',
                  )}
                >
                  <span className={cn('mt-1 size-1.5 shrink-0 rounded-full', meta.dotClassName)} />
                  <div className="min-w-0 flex-1">
                    <span className="font-mono font-medium text-foreground">{status}</span>
                    <span className="mx-1 text-muted-foreground">· {meta.label}：</span>
                    <span className="text-muted-foreground">{meta.desc}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {report.recorded_at ? (
              <span>生成时间: {formatTimestampCompact(report.recorded_at)}</span>
            ) : null}
            {report.verified_commit_sha ? (
              <span className="font-mono">Commit: {report.verified_commit_sha.slice(0, 12)}</span>
            ) : null}
            {summary?.report_sha256 ? (
              <span title={summary.report_sha256} className="font-mono">
                SHA: {summary.report_sha256.slice(0, 12)}
              </span>
            ) : null}
          </div>

          {summary?.report_path && targetDirectory ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-quality-open-source="true"
              onClick={() => handleOpenFile(summary.report_path ?? '')}
              className="h-6 gap-1 whitespace-nowrap px-2 text-[0.6875rem]"
            >
              <Icon name="file-code" className="size-3 text-muted-foreground" />
              <span>查看源文件</span>
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2.5">
          <div className="min-w-0 rounded-lg border border-border/70 bg-background p-2.5">
            <div className="text-[0.6875rem] text-muted-foreground">测试总通过率</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                data-quality-pass-rate="true"
                className="font-mono text-sm font-semibold text-foreground tabular-nums"
              >
                {formatPercent(passed, collected)}
              </span>
              {collected > 0 ? (
                <span className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                  {passed}/{collected}
                </span>
              ) : null}
            </div>
            {collected > 0 ? (
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    failed === 0 ? 'bg-emerald-500' : passed > 0 ? 'bg-amber-500' : 'bg-rose-500',
                  )}
                  style={{ width: `${passRatio}%` }}
                />
              </div>
            ) : null}
          </div>

          <div className="min-w-0 rounded-lg border border-border/70 bg-background p-2.5">
            <div className="text-[0.6875rem] text-muted-foreground">验证修复轮次</div>
            <div className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
              {report.verify_fix_cycles_used} / {report.max_verify_fix_cycles}
            </div>
            <div className="mt-0.5 text-[0.625rem] text-muted-foreground">
              {failed > 0 || skipped > 0 ? `失败 ${failed} · 跳过 ${skipped}` : '无失败用例'}
            </div>
          </div>

          <div className="min-w-0 rounded-lg border border-border/70 bg-background p-2.5">
            <div className="flex items-center gap-1.5 text-[0.6875rem] text-muted-foreground">
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  report.open_issue_count > 0 ? 'bg-rose-500' : 'bg-emerald-500',
                )}
              />
              <span>未关闭 / 已解决</span>
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
              <span className={report.open_issue_count > 0 ? 'text-destructive' : undefined}>
                {report.open_issue_count}
              </span>
              <span className="mx-1 text-muted-foreground">/</span>
              <span>{report.resolved_issue_count}</span>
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
                ? `已执行 · 异常 ${summary?.exploratory_anomalies ?? 0}`
                : report.exploration_stop_reason || '未执行'}
            </div>
          </div>
        </div>

        {showRoundHeader && qualityMetricsEntries.length > 0 ? (
          <dl className="flex flex-wrap gap-4 border-t border-border/60 pt-2 text-xs tabular-nums">
            {['new_count', 'existing_count', 'fixed_count', 'incomparable_count'].map((key) => (
              <div key={key}>
                <dt className="text-[0.6875rem] text-muted-foreground">{key}</dt>
                <dd className="font-mono text-sm font-semibold text-foreground">
                  {summary?.quality_metrics[key] ?? '—'}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}

        {summary && summary.families.length > 0 ? (
          <div data-quality-families="true" className="space-y-1.5 pt-1">
            <div className="text-[0.6875rem] font-semibold text-muted-foreground">
              分家族测试明细 ({summary.families.length})
            </div>
            <div className="flex flex-col gap-1.5">
              {summary.families.map((fam) => {
                const pct =
                  fam.collected > 0 ? Math.max(0, Math.min(100, (fam.passed / fam.collected) * 100)) : 0;
                const allPassed = fam.failed === 0 && fam.collected > 0;
                const familyLabel = FAMILY_LABELS[fam.family];
                return (
                  <div
                    key={fam.family}
                    data-quality-family-row={fam.family}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">
                          {familyLabel ? `${familyLabel} (${fam.family} · ${fam.collected})` : `${fam.family} · ${fam.collected}`}
                        </span>
                        <button
                          type="button"
                          data-quality-open-tests={fam.family}
                          onClick={onOpenTests}
                          className="text-[0.6875rem] text-muted-foreground hover:text-foreground hover:underline"
                        >
                          查看测试
                        </button>
                      </div>
                      <div className="mt-0.5 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                        {t('studio.quality.passed')} {fam.passed} · {t('studio.quality.failed')} {fam.failed}
                        {fam.skipped > 0 ? ` · ${t('studio.quality.skipped')} ${fam.skipped}` : ''}
                        {fam.warnings > 0 ? ` · ${t('studio.quality.warnings')} ${fam.warnings}` : ''}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <div className="w-24">
                        <div className="flex items-center justify-between font-mono text-[0.6875rem] tabular-nums">
                          <span className="font-medium text-foreground">
                            {formatPercent(fam.passed, fam.collected)}
                          </span>
                          <span className="text-muted-foreground">
                            {fam.passed}/{fam.collected}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                          <div
                            className={cn(
                              'h-full rounded-full',
                              allPassed ? 'bg-emerald-500' : 'bg-rose-500',
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.625rem] font-medium text-foreground">
                        <span
                          className={cn(
                            'size-1.5 rounded-full',
                            allPassed ? 'bg-emerald-500' : 'bg-rose-500',
                          )}
                        />
                        <span>{allPassed ? '通过' : '失败'}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {skippedReasonEntries.length > 0 ? (
          <div className="space-y-0.5 border-t border-border/60 pt-2 text-[0.6875rem] text-muted-foreground">
            {skippedReasonEntries.map(([key, value]) => (
              <p key={key}>
                {key} · {value}
              </p>
            ))}
          </div>
        ) : null}

        {report.performance ? (
          <div className="space-y-1.5 border-t border-border/60 pt-2 text-xs">
            <div className="font-medium text-foreground">
              HTTP · {report.performance.status} {report.performance.reason}
            </div>
            {report.performance.rows.map((row, index) => (
              <div key={index} className="rounded-md border border-border/60 bg-background p-2 text-[0.6875rem]">
                <strong>{row.case.scenario_id}</strong> {row.reason}
                {[row.baseline, row.candidate].map((m, i) => (
                  <p key={i} className="font-mono text-muted-foreground">
                    {i ? 'candidate' : 'baseline'} ·{' '}
                    {m
                      ? `n=${m.total} · P50 ${m.p50_ms?.toFixed(1) ?? '—'} ms · P95 ${m.p95_ms?.toFixed(1) ?? '—'} ms · HTTP ⚠ ${(m.error_rate * 100).toFixed(1)}% ${m.breaches.join(', ')}`
                      : '—'}
                  </p>
                ))}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Block 2: Test Conclusion & Verified Highlights */}
      <section
        data-quality-report-conclusion="true"
        className="space-y-2.5 rounded-lg border border-border/70 bg-card p-3.5"
      >
        <h3 className="text-xs font-semibold text-foreground">测试结论</h3>
        {report.verdict_summary ? (
          <p
            className={cn(
              'rounded-md border border-border/60 border-s-2 bg-background px-3 py-2 text-xs font-medium text-foreground',
              recMeta.borderClassName,
            )}
          >
            {report.verdict_summary}
          </p>
        ) : null}

        {summary && summary.verified_highlights.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[0.6875rem] font-medium text-muted-foreground">
              已验证亮点 ({summary.verified_highlights.length})
            </div>
            <ul
              data-quality-verified-highlights="true"
              className="list-disc space-y-1 ps-4 text-xs text-foreground/90"
            >
              {summary.verified_highlights.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {report.promoted_cases.length > 0 ||
        report.coverage_promoted_cases.length > 0 ||
        report.review_candidates.length > 0 ? (
          <div className="space-y-1.5 border-t border-border/60 pt-2">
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
          </div>
        ) : null}
      </section>

      {/* Block 3: Coverage Boundaries & Caveats */}
      {summary && summary.coverage_boundaries.length > 0 ? (
        <section
          data-quality-report-boundaries="true"
          className="space-y-2 rounded-lg border border-border/70 bg-card p-3.5"
        >
          <h3 className="text-xs font-semibold text-foreground">
            覆盖边界与说明 ({summary.coverage_boundaries.length})
          </h3>
          <div className="flex flex-col gap-1.5">
            {summary.coverage_boundaries.map((boundary, idx) => {
              const bMeta = boundary.kind ? BOUNDARY_KIND_META[boundary.kind] : null;
              return (
                <div
                  key={`${boundary.kind ?? 'boundary'}-${idx}`}
                  data-quality-boundary={boundary.kind ?? 'note'}
                  className="flex items-start gap-2 rounded-md border border-border/60 bg-background px-2.5 py-2 text-xs"
                >
                  {bMeta ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 text-[0.625rem] font-medium text-foreground">
                      <span className={cn('size-1.5 rounded-full', bMeta.dotClassName)} />
                      <span>{bMeta.label}</span>
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-foreground/90">
                    {boundary.summary}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Block 4: Residual Risks & Action Recommendations */}
      {summary && (summary.risks.length > 0 || summary.recommendations.length > 0) ? (
        <section
          data-quality-report-risks="true"
          className="space-y-3 rounded-lg border border-border/70 bg-card p-3.5"
        >
          <h3 className="text-xs font-semibold text-foreground">残留风险与行动建议</h3>

          <div className="space-y-1.5">
            <div className="text-[0.6875rem] font-medium text-muted-foreground">
              残留风险 ({summary.risks.length})
            </div>
            {summary.risks.length === 0 ? (
              <p className="text-xs text-muted-foreground">本次验证未发现残留风险。</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {summary.risks.map((risk, idx) => {
                  const pMeta = risk.priority ? RISK_PRIORITY_META[risk.priority] : null;
                  return (
                    <div
                      key={`${risk.category}-${idx}`}
                      className="space-y-1 rounded-md border border-border/60 bg-background p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {pMeta ? (
                          <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] font-medium text-foreground">
                            <span className={cn('size-1.5 rounded-full', pMeta.dotClassName)} />
                            <span>{pMeta.label}</span>
                          </span>
                        ) : null}
                        {risk.category ? (
                          <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                            {risk.category}
                          </span>
                        ) : null}
                        <span className="font-medium text-foreground">{risk.summary}</span>
                      </div>
                      {risk.impact ? (
                        <p className="text-[0.6875rem] text-muted-foreground">影响: {risk.impact}</p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {summary.recommendations.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[0.6875rem] font-medium text-muted-foreground">
                行动建议 ({summary.recommendations.length})
              </div>
              <div className="flex flex-col gap-1.5">
                {summary.recommendations.map((rec, idx) => (
                  <div
                    key={`${rec.horizon}-${idx}`}
                    className="flex items-start gap-2 rounded-md border border-border/60 bg-background px-2.5 py-2 text-xs"
                  >
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 text-[0.625rem] font-medium text-foreground">
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          rec.horizon === 'before_release' ? 'bg-amber-500' : 'bg-sky-500',
                        )}
                      />
                      <span>{rec.horizon === 'before_release' ? '发布前' : '发布后'}</span>
                    </span>
                    <span className="min-w-0 flex-1 text-foreground/90">{rec.action}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Block 5: Unified Issue Ledger + Interactive Round Review Controls */}
      <section className="space-y-2.5 rounded-lg border border-border/70 bg-card p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-semibold text-foreground">问题账本 (Issues)</h3>
            <span className="font-mono text-[0.6875rem] text-muted-foreground">
              共 {report.issues.length} 项
            </span>
          </div>
          {canReview ? renderDecisionSelector() : null}
        </div>

        {report.issues.length === 0 ? (
          <div className="rounded-md border border-dashed border-border/70 p-4 text-center text-xs text-muted-foreground">
            本次验证无未闭环或历史问题记录。
          </div>
        ) : (
          <div className="space-y-2">
            {report.issues.map((issue) => {
              const statusMeta = ISSUE_STATUS_META[issue.status] ?? {
                label: issue.status,
                className: 'bg-muted/60 text-muted-foreground',
                dotClassName: 'bg-muted-foreground/50',
              };
              const known = issue.known_issue_confirmation;
              return (
                <article
                  key={issue.issue_id}
                  data-quality-issue={issue.issue_id}
                  className="space-y-1.5 rounded-lg border border-border/70 bg-background p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[0.6875rem] font-semibold text-foreground">
                        {issue.issue_id}
                      </span>
                      <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                        {issue.origin}
                      </span>
                      <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                        {issue.category}
                      </span>
                      {issue.route ? (
                        <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                          route: {issue.route}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {canReview && selected.has(issue.issue_id) ? (
                        renderDecisionSelector(issue.issue_id)
                      ) : issue.decision ? (
                        <span className="rounded bg-muted/60 px-1.5 py-0.5 text-[0.625rem] font-medium text-foreground">
                          {t(`studio.quality.${issue.decision}`)}
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.625rem] font-medium',
                          statusMeta.className,
                        )}
                      >
                        <span className={cn('size-1.5 rounded-full', statusMeta.dotClassName)} />
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>
                  </div>

                  <p className="text-xs font-medium text-foreground">{issue.title}</p>

                  {issue.expected || issue.actual ? (
                    <div className="space-y-0.5 text-[0.6875rem] text-muted-foreground">
                      <p>
                        {t('studio.quality.expected')} · {issue.expected || '—'}
                      </p>
                      <p>
                        {t('studio.quality.actual')} · {issue.actual || '—'}
                      </p>
                    </div>
                  ) : null}

                  {issue.first_seen_anchor || issue.sample_ids.length > 0 ? (
                    <div className="truncate font-mono text-[0.6875rem] text-muted-foreground">
                      锚点: {issue.first_seen_anchor}
                      {issue.sample_ids.length > 0 ? ` · ${issue.sample_ids.join(', ')}` : ''}
                    </div>
                  ) : null}

                  {issue.open_reason ? (
                    <p className="text-[0.6875rem] text-destructive">未关闭原因: {issue.open_reason}</p>
                  ) : null}

                  {issue.dismissal_reason ? (
                    <p className="text-[0.6875rem] text-muted-foreground">
                      忽略原因: {issue.dismissal_reason}
                    </p>
                  ) : null}

                  {known?.confirmed_root_cause ? (
                    <p className="text-[0.6875rem] text-muted-foreground">{known.confirmed_root_cause}</p>
                  ) : null}

                  {(issue.evidence_refs.length > 0 || (known && projectDir && issue.decision === 'known_issue' && /^[\w-]+$/.test(known.module))) &&
                  targetDirectory ? (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {issue.evidence_refs.map((refPath) => (
                        <button
                          key={refPath}
                          type="button"
                          onClick={() => handleOpenFile(refPath)}
                          className="inline-flex max-w-full items-center gap-1 rounded border border-border/60 bg-muted/20 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
                        >
                          <Icon name="file-code" className="size-3 shrink-0" />
                          <span className="truncate">{refPath}</span>
                        </button>
                      ))}
                      {known && projectDir && issue.decision === 'known_issue' && /^[\w-]+$/.test(known.module) ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          title={known.fingerprint}
                          onClick={() =>
                            handleOpenFile(
                              `knowledge/memory/episodic/known-issues/${known.module}.json`,
                              projectDir,
                            )
                          }
                          className="h-6 px-1.5 text-[0.6875rem]"
                        >
                          KB · {known.module}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}

        {reviewError ? (
          <p role="alert" className="text-xs text-destructive">
            {reviewError}
          </p>
        ) : null}

        {canApprove ? (
          <label className="flex flex-col gap-1 text-xs">
            <span>{t('studio.quality.reason')}</span>
            <textarea
              className="rounded-md border border-border bg-background p-2 text-xs"
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
            />
          </label>
        ) : null}

        {canApprove || canReview ? (
          <div className="pt-1">
            <Button
              size="sm"
              onClick={() => void handleSaveReview()}
              disabled={
                busy ||
                (canApprove ? !reason.trim() : decisions.length !== pendingIssues.length)
              }
            >
              {canApprove
                ? t('studio.quality.approve')
                : fixNowCount
                  ? `${t('studio.quality.rerun')} (${fixNowCount})`
                  : t('studio.quality.save')}
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
};
