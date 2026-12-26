import { studioBadge } from '../studioStatus';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import type { Review } from '@/stores/appStudioQualityAction';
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
  disabled: boolean;
  onSubmit: (input: Review) => Promise<void>;
  onOpenTests: () => void;
}

type Choice = IssueDecision['decision'];
const CHOICES: readonly Choice[] = ['known_issue', 'not_issue', 'fix_now'];

const RECOMMENDATION_META = {
  ready: {
    label: '可发布',
    desc: '所有封存验证用例通过且无阻断性未关闭问题，可按当前版本交付。',
    ...studioBadge('success'),
    borderClassName: 'border-s-[var(--status-success)]',
  },
  conditional: {
    label: '需人工复核',
    desc: '存在覆盖边界、停机限制或待审候选，需人工确认后再放行。',
    ...studioBadge('warning'),
    borderClassName: 'border-s-[var(--status-warning)]',
  },
  block: {
    label: '阻断发布',
    desc: '存在未关闭阻断缺陷或验证失败，修复并重新通过前禁止发布。',
    ...studioBadge('error'),
    borderClassName: 'border-s-[var(--status-error)]',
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
    ...studioBadge('success'),
  },
  open: {
    label: '未关闭',
    ...studioBadge('error'),
  },
  dismissed: {
    label: '已忽略',
    ...studioBadge('neutral'),
  },
};

const BOUNDARY_KIND_META = {
  not_executed: { label: '未执行', dotClassName: 'bg-[var(--status-warning)]' },
  scope_excluded: { label: '范围外', dotClassName: 'bg-[var(--status-info)]' },
  env_degraded: { label: '环境降级', dotClassName: 'bg-[var(--status-warning)]' },
} as const;

const RISK_PRIORITY_META = {
  critical: { label: 'CRITICAL', dotClassName: 'bg-[var(--status-error)]' },
  high: { label: 'HIGH', dotClassName: 'bg-[var(--status-error)]' },
  medium: { label: 'MEDIUM', dotClassName: 'bg-[var(--status-warning)]' },
  low: { label: 'LOW', dotClassName: 'bg-[var(--status-info)]' },
} as const;

const FAMILY_LABELS: Record<string, string> = {
  api: 'API 接口测试',
  e2e: 'E2E 端到端测试',
  fuzz: 'Fuzz 模糊测试',
  exploratory: '探索性测试',
};

export function validReason(value: string): boolean {
  const length = Array.from(value.trim()).length;
  return length >= 1 && length <= 4096;
}

export const QualityReportView: React.FC<QualityReportViewProps> = ({
  targetDirectory = '',
  report,
  summary = null,
  readOnly = false,
  disabled,
  onSubmit,
  onOpenTests,
}) => {
  const { t } = useI18n();
  const [showReleaseHelp, setShowReleaseHelp] = React.useState(false);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const [confirming, setConfirming] = React.useState(false);
  const formatPercent = (passed: number, total: number) =>
    total > 0 ? `${Math.round((passed / total) * 100)}%` : t('studio.quality.notCalculated');

  const pendingIssues = React.useMemo(
    () =>
      (report?.issues ?? []).filter(
        (item) => item.status === 'open' && (!item.decision || item.decision === 'fix_now'),
      ),
    [report],
  );

  const [selected, setSelected] = React.useState<Map<string, Choice | null | undefined>>(
    () => new Map(pendingIssues.map((i) => [i.issue_id, i.decision])),
  );
  const [reason, setReason] = React.useState('');
  if (!report) {
    return (
      <div
        data-quality-report-view="true"
        className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground"
      >
        <Icon name="file-code" className="size-7 text-muted-foreground/50" />
        <p className="text-xs">{t('studio.flow.awaiting')}</p>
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
    !readOnly && validDigest && summary && !summary.sealed && summary.awaiting_decision && pendingIssues.length > 0,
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

  const locked = disabled || readOnly;
  const reasonValid = validReason(reason);
  const needsRepair = !canApprove && fixNowCount > 0;
  const canSubmit = !locked && (canApprove ? reasonValid : canReview && decisions.length === pendingIssues.length);
  const handleSaveReview = () => {
    if (!canSubmit || !validDigest || !summary || (needsRepair && !confirming)) return;
    setConfirming(false);
    const scope = {
      round: summary.round_number,
      targetDir: targetDirectory,
      sliceId: report.slice_id,
      digest: validDigest,
    };
    void onSubmit(canApprove ? { ...scope, reason: reason.trim() } : { ...scope, decisions });
  };

  const renderDecisionSelector = (issueId?: string) => (
    <select
      className="rounded-md border border-border bg-background p-1 text-xs"
      disabled={locked}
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
      className="@container/report flex h-full min-h-0 flex-col gap-5 overflow-y-auto p-4 [overflow-wrap:anywhere]"
    >
      {/* Block 1: Quality Summary Overview */}
      <section
        data-quality-report-overview="true"
        className="space-y-3 oc-tile rounded-xl p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted pb-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="typography-ui-label font-semibold text-foreground">
              {showRoundHeader
                ? `${t('studio.quality.report')} #${report.round_number}`
                : '质量总览'}
            </span>
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
              {report.slice_id}
            </span>
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
              {report.track}
            </span>
            {summary?.verify_mode ? (
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
                {summary.verify_mode}
              </span>
            ) : null}
            {locked && <span role="status" className="typography-micro text-muted-foreground">{t('studio.flow.readOnly')}</span>}
            {showRoundHeader && summary ? (
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
                {summary.closure_state} {summary.approved && t('studio.quality.approvedScope')}
              </span>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span
              data-quality-report-recommendation={report.release_recommendation}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 typography-micro font-medium',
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
              className="inline-flex size-5 items-center justify-center rounded-full border border-border/80 bg-background font-mono typography-micro text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              ?
            </button>
          </div>
        </div>

        {showReleaseHelp ? (
          <div
            data-quality-release-help-panel="true"
            className="space-y-1.5 oc-tile-inset rounded-md p-2.5 typography-micro"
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

        <div className="flex flex-wrap items-center justify-between gap-2 typography-micro text-muted-foreground">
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
              className="h-6 gap-1 whitespace-nowrap px-2 typography-micro"
            >
              <Icon name="file-code" className="size-3 text-muted-foreground" />
              <span>查看源文件</span>
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-3 @[620px]/report:grid-cols-4">
          <div className="min-w-0">
            <div className="typography-micro text-muted-foreground">测试总通过率</div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                data-quality-pass-rate="true"
                className="font-mono text-sm font-semibold text-foreground tabular-nums"
              >
                {formatPercent(passed, collected)}
              </span>
              {collected > 0 ? (
                <span className="font-mono typography-micro text-muted-foreground tabular-nums">
                  {passed}/{collected}
                </span>
              ) : null}
            </div>
            {collected > 0 ? (
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    passed === collected && !failed && !skipped ? 'bg-[var(--status-success)]' : passed > 0 ? 'bg-[var(--status-warning)]' : 'bg-[var(--status-error)]',
                  )}
                  style={{ width: `${passRatio}%` }}
                />
              </div>
            ) : null}
          </div>

          <div className="min-w-0">
            <div className="typography-micro text-muted-foreground">验证修复轮次</div>
            <div className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
              {report.verify_fix_cycles_used} / {report.max_verify_fix_cycles}
            </div>
            <div className="mt-0.5 typography-micro text-muted-foreground">
              {summary && <>{t('studio.quality.failed')} {failed} · {t('studio.quality.skipped')} {skipped}</>}
            </div>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 typography-micro text-muted-foreground">
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  report.open_issue_count > 0 ? 'bg-[var(--status-error)]' : 'bg-[var(--status-success)]',
                )}
              />
              <span>未关闭 / 已解决</span>
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
              <span className={report.open_issue_count > 0 ? 'text-[var(--status-error-text)]' : undefined}>
                {report.open_issue_count}
              </span>
              <span className="mx-1 text-muted-foreground">/</span>
              <span>{report.resolved_issue_count}</span>
            </div>
          </div>

          <div className="min-w-0">
            <div className="typography-micro text-muted-foreground">探索性测试</div>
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
          <dl className="flex flex-wrap gap-4 border-t border-edge-muted pt-2 text-xs tabular-nums">
            {['new_count', 'existing_count', 'fixed_count', 'incomparable_count'].map((key) => (
              <div key={key}>
                <dt className="typography-micro text-muted-foreground">{key}</dt>
                <dd className="font-mono text-sm font-semibold text-foreground">
                  {summary?.quality_metrics[key] ?? '—'}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}

        {summary && summary.families.length > 0 ? (
          <div data-quality-families="true" className="space-y-1.5 pt-1">
            <div className="typography-micro font-semibold text-muted-foreground">
              分家族测试明细 ({summary.families.length})
            </div>
            <div className="flex flex-col gap-1.5">
              {summary.families.map((fam) => {
                const pct =
                  fam.collected > 0 ? Math.max(0, Math.min(100, (fam.passed / fam.collected) * 100)) : 0;
                const allPassed = fam.passed === fam.collected && fam.collected > 0 && !fam.failed && !fam.skipped;
                const tone = allPassed ? 'bg-[var(--status-success)]'
                  : fam.failed ? 'bg-[var(--status-error)]' : 'bg-[var(--status-warning)]';
                const familyLabel = FAMILY_LABELS[fam.family];
                return (
                  <div
                    key={fam.family}
                    data-quality-family-row={fam.family}
                    className="flex flex-wrap items-center justify-between gap-2 oc-tile-inset rounded-md px-2.5 py-2 text-xs"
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
                          className="typography-micro text-muted-foreground hover:text-foreground hover:underline"
                        >
                          查看测试
                        </button>
                      </div>
                      <div className="mt-0.5 font-mono typography-micro text-muted-foreground tabular-nums">
                        {t('studio.quality.passed')} {fam.passed} · {t('studio.quality.failed')} {fam.failed}
                        {fam.skipped > 0 ? ` · ${t('studio.quality.skipped')} ${fam.skipped}` : ''}
                        {fam.warnings > 0 ? ` · ${t('studio.quality.warnings')} ${fam.warnings}` : ''}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <div className="w-24">
                        <div className="flex items-center justify-between font-mono typography-micro tabular-nums">
                          <span className="font-medium text-foreground">
                            {formatPercent(fam.passed, fam.collected)}
                          </span>
                          <span className="text-muted-foreground">
                            {fam.passed}/{fam.collected}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted/70">
                          <div
                            className={cn('h-full rounded-full', tone)}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 typography-micro font-medium text-foreground">
                        <span className={cn('size-1.5 rounded-full', tone)} />
                        <span>{allPassed ? t('studio.quality.passed') : fam.failed ? t('studio.quality.failed')
                          : fam.skipped ? t('studio.quality.skipped') : t('studio.quality.notCalculated')}</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {skippedReasonEntries.length > 0 ? (
          <div className="space-y-0.5 border-t border-edge-muted pt-2 typography-micro text-muted-foreground">
            {skippedReasonEntries.map(([key, value]) => (
              <p key={key}>
                {key} · {value}
              </p>
            ))}
          </div>
        ) : null}

        {report.performance ? (
          <div className="space-y-1.5 border-t border-edge-muted pt-2 text-xs">
            <div className="font-medium text-foreground">
              HTTP · {report.performance.status} {report.performance.reason}
            </div>
            {report.performance.rows.map((row, index) => (
              <div key={index} className="oc-tile-inset rounded-md p-2 typography-micro">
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
        className="space-y-2.5 oc-tile rounded-xl p-4"
      >
        <h3 className="typography-ui-label font-semibold text-foreground">测试结论</h3>
        {report.verdict_summary ? (
          <p
            className={cn(
              'oc-tile-inset rounded-md border-s-2 px-3 py-2 text-xs font-medium text-foreground',
              recMeta.borderClassName,
            )}
          >
            {report.verdict_summary}
          </p>
        ) : null}

        {summary && summary.verified_highlights.length > 0 ? (
          <div className="space-y-1.5">
            <div className="typography-micro font-medium text-muted-foreground">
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
          <div className="space-y-1.5 border-t border-edge-muted pt-2">
            {report.promoted_cases.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 typography-micro">
                <span className="text-muted-foreground">已沉淀用例:</span>
                {report.promoted_cases.map((caseId) => (
                  <span
                    key={caseId}
                    className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground"
                  >
                    <span className="size-1.5 rounded-full bg-[var(--status-success)]" />
                    <span>{caseId}</span>
                  </span>
                ))}
              </div>
            ) : null}
            {report.coverage_promoted_cases.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 typography-micro">
                <span className="text-muted-foreground">覆盖率沉淀:</span>
                {report.coverage_promoted_cases.map((caseId) => (
                  <span
                    key={caseId}
                    className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground"
                  >
                    <span className="size-1.5 rounded-full bg-[var(--status-info)]" />
                    <span>{caseId}</span>
                  </span>
                ))}
              </div>
            ) : null}
            {report.review_candidates.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 typography-micro">
                <span className="text-muted-foreground">待审候选:</span>
                {report.review_candidates.map((caseId) => (
                  <span
                    key={caseId}
                    className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground"
                  >
                    <span className="size-1.5 rounded-full bg-[var(--status-warning)]" />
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
          className="space-y-2 oc-tile rounded-xl p-4"
        >
          <h3 className="typography-ui-label font-semibold text-foreground">
            覆盖边界与说明 ({summary.coverage_boundaries.length})
          </h3>
          <div className="flex flex-col gap-1.5">
            {summary.coverage_boundaries.map((boundary, idx) => {
              const bMeta = boundary.kind ? BOUNDARY_KIND_META[boundary.kind] : null;
              return (
                <div
                  key={`${boundary.kind ?? 'boundary'}-${idx}`}
                  data-quality-boundary={boundary.kind ?? 'note'}
                  className="flex items-start gap-2 oc-tile-inset rounded-md px-2.5 py-2 text-xs"
                >
                  {bMeta ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 typography-micro font-medium text-foreground">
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
          className="space-y-3 oc-tile rounded-xl p-4"
        >
          <h3 className="typography-ui-label font-semibold text-foreground">残留风险与行动建议</h3>

          <div className="space-y-1.5">
            <div className="typography-micro font-medium text-muted-foreground">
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
                      className="space-y-1 oc-tile-inset rounded-md p-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {pMeta ? (
                          <span className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 font-mono typography-micro font-medium text-foreground">
                            <span className={cn('size-1.5 rounded-full', pMeta.dotClassName)} />
                            <span>{pMeta.label}</span>
                          </span>
                        ) : null}
                        {risk.category ? (
                          <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
                            {risk.category}
                          </span>
                        ) : null}
                        <span className="font-medium text-foreground">{risk.summary}</span>
                      </div>
                      {risk.impact ? (
                        <p className="typography-micro text-muted-foreground">影响: {risk.impact}</p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {summary.recommendations.length > 0 ? (
            <div className="space-y-1.5">
              <div className="typography-micro font-medium text-muted-foreground">
                行动建议 ({summary.recommendations.length})
              </div>
              <div className="flex flex-col gap-1.5">
                {summary.recommendations.map((rec, idx) => (
                  <div
                    key={`${rec.horizon}-${idx}`}
                    className="flex items-start gap-2 oc-tile-inset rounded-md px-2.5 py-2 text-xs"
                  >
                    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 typography-micro font-medium text-foreground">
                      <span
                        className={cn(
                          'size-1.5 rounded-full',
                          rec.horizon === 'before_release' ? 'bg-[var(--status-warning)]' : 'bg-[var(--status-info)]',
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
      <section className="space-y-2.5 oc-tile rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted pb-2">
          <div className="flex items-center gap-2">
            <h3 className="typography-ui-label font-semibold text-foreground">问题账本 (Issues)</h3>
            <span className="font-mono typography-micro text-muted-foreground">
              共 {report.issues.length} 项
            </span>
          </div>
          {canReview ? renderDecisionSelector() : null}
        </div>

        {report.issues.length === 0 ? (
          <div className="oc-tile rounded-lg p-4 text-center text-xs text-muted-foreground">
            本次验证无未闭环或历史问题记录。
          </div>
        ) : (
          <div className="space-y-2">
            {report.issues.map((issue) => {
              const statusMeta = ISSUE_STATUS_META[issue.status] ?? {
                label: issue.status,
                ...studioBadge('neutral'),
              };
              const known = issue.known_issue_confirmation;
              return (
                <article
                  key={issue.issue_id}
                  data-quality-issue={issue.issue_id}
                  className="space-y-1.5 oc-tile-inset rounded-lg p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="font-mono typography-micro font-semibold text-foreground">
                        {issue.issue_id}
                      </span>
                      <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
                        {issue.origin}
                      </span>
                      <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
                        {issue.category}
                      </span>
                      {issue.route ? (
                        <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
                          route: {issue.route}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {canReview && selected.has(issue.issue_id) ? (
                        renderDecisionSelector(issue.issue_id)
                      ) : issue.decision ? (
                        <span className="rounded bg-muted/60 px-1.5 py-0.5 typography-micro font-medium text-foreground">
                          {t(`studio.quality.${issue.decision}`)}
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 typography-micro font-medium',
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
                    <div className="space-y-0.5 typography-micro text-muted-foreground">
                      <p>
                        {t('studio.quality.expected')} · {issue.expected || '—'}
                      </p>
                      <p>
                        {t('studio.quality.actual')} · {issue.actual || '—'}
                      </p>
                    </div>
                  ) : null}

                  {issue.first_seen_anchor || issue.sample_ids.length > 0 ? (
                    <div className="truncate font-mono typography-micro text-muted-foreground">
                      锚点: {issue.first_seen_anchor}
                      {issue.sample_ids.length > 0 ? ` · ${issue.sample_ids.join(', ')}` : ''}
                    </div>
                  ) : null}

                  {issue.open_reason ? (
                    <p className="typography-micro text-[var(--status-error-text)]">未关闭原因: {issue.open_reason}</p>
                  ) : null}

                  {issue.dismissal_reason ? (
                    <p className="typography-micro text-muted-foreground">
                      忽略原因: {issue.dismissal_reason}
                    </p>
                  ) : null}

                  {known?.confirmed_root_cause ? (
                    <p className="typography-micro text-muted-foreground">{known.confirmed_root_cause}</p>
                  ) : null}

                  {(issue.evidence_refs.length > 0 || (known && projectDir && issue.decision === 'known_issue' && /^[\w-]+$/.test(known.module))) &&
                  targetDirectory ? (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {issue.evidence_refs.map((refPath) => (
                        <button
                          key={refPath}
                          type="button"
                          onClick={() => handleOpenFile(refPath)}
                          className="inline-flex max-w-full items-center gap-1 rounded border border-border/60 bg-muted/20 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
                        >
                          <Icon name="file-code" className="size-3 shrink-0" />
                          <span className="truncate">{refPath.split(/[\\/]/).at(-1)}</span>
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
                          className="h-6 px-1.5 typography-micro"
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

        {canApprove ? (
          <label className="flex flex-col gap-1 text-xs">
            <span>{t('studio.quality.reason')} (1–4096)</span>
            <textarea
              className="rounded-md border border-border bg-background p-2 text-xs"
              disabled={locked}
              aria-invalid={reason.length > 0 && !reasonValid}
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
            />
          </label>
        ) : null}

        {canApprove || canReview ? (
          <div className="pt-1">
            <Button
              size="sm"
              onClick={() => needsRepair ? setConfirming(true) : handleSaveReview()}
              disabled={!canSubmit}
            >
              {canApprove
                ? t('studio.quality.approve')
                : fixNowCount
                  ? `${t('studio.quality.rerun')} (${fixNowCount})`
                  : t('studio.quality.save')}
            </Button>
            <Dialog open={confirming && canSubmit} onOpenChange={setConfirming}>
              <DialogContent>
                <DialogTitle>{t('studio.quality.rerun')}</DialogTitle>
                <DialogDescription>{t('studio.quality.authorizeRepair', { count: fixNowCount })}</DialogDescription>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setConfirming(false)}>
                    {t('dialog.common.actions.cancel')}
                  </Button>
                  <Button data-confirm-repair disabled={!canSubmit} onClick={handleSaveReview}>
                    {t('studio.quality.rerun')}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        ) : null}
      </section>
    </div>
  );
};
