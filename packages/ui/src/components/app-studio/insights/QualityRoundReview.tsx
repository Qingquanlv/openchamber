import { findProjectDirForTarget } from '@/stores/appStudioStageHelpers';
import React from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { QualityReport, QualitySummary, IssueDecision } from '@/lib/app-studio/apiSchemas';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

type Choice = IssueDecision['decision'];
const choices: Choice[] = ['known_issue', 'not_issue', 'fix_now'];

export function QualityRoundReview({
  report,
  summary,
  targetDir,
  readOnly,
  refresh,
}: {
  report: QualityReport;
  summary: QualitySummary;
  targetDir: string;
  readOnly: boolean;
  refresh: () => void;
}) {
  const { t } = useI18n();
  const submit = useAppStudioStageStore((state) => state.submitQualityReview);
  const open = useAppStudioStageStore((state) => state.openCodeDrawer);
  const projectDir = findProjectDirForTarget(targetDir);
  const digest = summary.report_sha256;
  const pending = report.issues.filter(
    (i) => i.status === 'open' && (!i.decision || i.decision === 'fix_now'),
  );
  const [selected, setSelected] = React.useState(() => new Map(pending.map((i) => [i.issue_id, i.decision])));
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const decisions: IssueDecision[] = [];
  for (const { issue_id } of pending) {
    const decision = selected.get(issue_id);
    if (decision) decisions.push({ issue_id, decision });
  }
  const count = decisions.filter((item) => item.decision === 'fix_now').length;
  const review = !readOnly && digest && !summary.sealed && summary.awaiting_decision;
  const approve =
    !readOnly &&
    digest &&
    summary.sealed &&
    summary.mandatory_passed &&
    !summary.approved &&
    report.release_recommendation === 'conditional';
  async function save() {
    if (busy || !digest || (!review && !approve)) return;
    setBusy(true);
    setError('');
    try {
      const scope = { round: summary.round_number, targetDir, sliceId: report.slice_id, digest };
      await submit(approve ? { ...scope, reason: reason.trim() } : { ...scope, decisions });
      refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }
  function selector(id?: string) {
    return (
      <select
        className="rounded-md border border-border bg-background p-1"
        disabled={busy}
        value={id ? (selected.get(id) ?? '') : ''}
        aria-label={id ?? t('studio.quality.all')}
        onChange={(event) => {
          const choice = choices.find((c) => c === event.currentTarget.value);
          if (choice)
            setSelected(
              id ? new Map(selected).set(id, choice) : new Map(pending.map((i) => [i.issue_id, choice])),
            );
        }}
      >
        <option value="">{id ? '—' : t('studio.quality.all')}</option>
        {choices.map((c) => (
          <option key={c} value={c}>
            {t(`studio.quality.${c}`)}
          </option>
        ))}
      </select>
    );
  }
  return (
    <div className="min-w-0 shrink-0 space-y-4 p-4 text-xs [overflow-wrap:anywhere]">
      <header className="space-y-1 border-s-2 border-primary ps-3">
        <h2 className="text-sm font-medium">
          {t('studio.quality.report')} #{report.round_number} · {report.release_recommendation} ·{' '}
          {summary.closure_state} {summary.approved ? '✓' : ''}
        </h2>
      </header>
      <dl className="flex flex-wrap gap-4 tabular-nums">
        {['new_count', 'existing_count', 'fixed_count', 'incomparable_count'].map((key) => (
          <div key={key}>
            <dt className="text-muted-foreground">{key}</dt>
            <dd className="text-base">{summary.quality_metrics[key] ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <div className="min-w-0 overflow-x-auto">
        <table className="w-full text-end tabular-nums">
          <thead>
            <tr>
              <th>Σ</th>
              <th>{t('studio.quality.passed')}</th>
              <th>{t('studio.quality.failed')}</th>
              <th>{t('studio.quality.skipped')}</th>
              <th>{t('studio.quality.warnings')}</th>
            </tr>
          </thead>
          <tbody>
            {summary.families.map((f) => (
              <tr key={f.family} className="border-t border-border">
                <td className="py-2 text-start">
                  {f.family} · {f.collected}
                </td>
                <td>{f.passed}</td>
                <td>{f.failed}</td>
                <td>{f.skipped}</td>
                <td>{f.warnings}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        {Object.entries(summary.skipped_reasons).map(([key, value]) => (
          <p key={key}>
            {key} · {value}
          </p>
        ))}
      </div>
      {report.performance && (
        <div>
          HTTP · {report.performance.status} {report.performance.reason}
          {report.performance.rows.map((row, index) => (
            <div key={index} className="my-2">
              <strong>{row.case.scenario_id}</strong> {row.reason}
              {[row.baseline, row.candidate].map((m, i) => (
                <p key={i}>
                  {i ? 'candidate' : 'baseline'} ·{' '}
                  {m
                    ? `n=${m.total} · P50 ${m.p50_ms?.toFixed(1) ?? '—'} ms · P95 ${m.p95_ms?.toFixed(1) ?? '—'} ms · HTTP ⚠ ${(m.error_rate * 100).toFixed(1)}% ${m.breaches.join(', ')}`
                    : '—'}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}
      <details>
        <summary>Eval</summary>
        <dl>
          {Object.entries(summary.quality_metrics).map(([key, value]) => (
            <div key={key} className="flex justify-between gap-2">
              <dt>{key}</dt>
              <dd>{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>Issues · {report.issues.length}</h3>
        {review && selector()}
      </div>
      {report.issues.map((issue) => {
        const known = issue.known_issue_confirmation;
        return (
          <article key={issue.issue_id} data-quality-issue={issue.issue_id} className="space-y-1 border-t border-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>
                {issue.issue_id} · {issue.title}
              </strong>
              {review && selected.has(issue.issue_id)
                ? selector(issue.issue_id)
                : issue.decision && t(`studio.quality.${issue.decision}`)}
            </div>
            <p>
              {issue.origin} · {issue.status} · {issue.category} {issue.route} · {issue.retest ?? '—'} {issue.open_reason} {issue.dismissal_reason}
            </p>
            <p>
              {t('studio.quality.expected')} · {issue.expected || '—'}
            </p>
            <p>
              {t('studio.quality.actual')} · {issue.actual || '—'}
            </p>
            <p>
              {issue.first_seen_anchor} {issue.sample_ids.join(', ')}
            </p>
            {issue.evidence_refs.length > 0 && (
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {issue.evidence_refs.map((ref) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    key={ref}
                    title={ref}
                    className="h-auto max-w-full justify-start px-2 py-1 text-start"
                    onClick={() => open({mode: 'file', targetDirectory: targetDir, filePath: ref})}
                  >
                    <span className="truncate font-mono">{ref}</span>
                  </Button>
                ))}
              </div>
            )}
            {known?.confirmed_root_cause && <p>{known.confirmed_root_cause}</p>}
            {known && projectDir && issue.decision === 'known_issue' && /^[\w-]+$/.test(known.module) && (
              <p>
                <Button
                  variant="ghost"
                  size="sm"
                  title={known.fingerprint}
                  onClick={() =>
                    open({
                      mode: 'file',
                      targetDirectory: projectDir,
                      filePath: `knowledge/memory/episodic/known-issues/${known.module}.json`,
                    })
                  }
                >
                  KB · {known.module}
                </Button>
              </p>
            )}
          </article>
        );
      })}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {approve && (
        <label className="flex flex-col gap-1">
          {t('studio.quality.reason')}
          <textarea
            className="rounded-md border border-border bg-background p-2"
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
          />
        </label>
      )}
      {(approve || review) && (
        <Button
          size="sm"
          onClick={() => void save()}
          disabled={busy || (approve ? !reason.trim() : decisions.length !== pending.length)}
        >
          {approve
            ? t('studio.quality.approve')
            : count
              ? `${t('studio.quality.rerun')} (${count})`
              : t('studio.quality.save')}
        </Button>
      )}
    </div>
  );
}
