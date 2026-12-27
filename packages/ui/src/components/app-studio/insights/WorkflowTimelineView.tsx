import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import type { QualityReport, QualityReportSummary, RunAttemptSummary, WorkflowStepView } from '@/hooks/useAppStudioRunInsights';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { statusFill, statusText, type BadgeTone } from '../studioStatus';
import { currentWorkflowStep, stepReason, useWorkflowLabels } from './workflowProgress';
import {
  computeIsoDurationSeconds,
  formatDurationSeconds,
  WORKFLOW_LIFECYCLE_META,
} from './insightsModel';

interface WorkflowTimelineViewProps {
  targetDirectory?: string;
  sliceId: string | null;
  lifecycle: string;
  steps: WorkflowStepView[];
  qualityProgress?: Record<string, string>;
  attempts: RunAttemptSummary[];
  summary: QualityReportSummary | null;
  performance?: QualityReport['performance'];
}

const stageIcons = {
  passed: 'checkbox-circle',
  failed: 'close-circle',
  blocked: 'error-warning',
  waiting: 'time',
  running: 'loader-4',
  skipped: 'subtract',
  stale: 'history',
  pending: 'checkbox-blank-circle',
} satisfies Record<WorkflowStepView['status'], IconName>;

const statusClass = 'col-end-[-1] row-start-1 typography-micro text-end font-medium [overflow-wrap:anywhere]';
const summaryClass = 'inline-flex max-w-full items-center gap-1.5 rounded-full px-2 py-0.5 typography-micro font-medium [overflow-wrap:anywhere]';
const logClass = 'oc-tile-inset mt-1.5 max-h-48 overflow-y-auto rounded-md px-3 py-2 font-mono typography-micro leading-relaxed whitespace-pre-wrap text-foreground select-text [overflow-wrap:anywhere]';
const rowClass = 'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 @[540px]/log:grid-cols-[minmax(0,1fr)_auto_minmax(4rem,auto)] @[540px]/log:gap-x-4';

function safeLogIdentifier(value: string): string {
  return /^[a-z][a-z0-9_-]{0,63}$/.test(value) ? value : '…';
}

function attemptTimestamp(attempt: RunAttemptSummary): number | null {
  const value = attempt.started_at || attempt.finished_at;
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function lifecycleTone(lifecycle: string): BadgeTone {
  if (lifecycle === 'verified' || lifecycle === 'finalized') return 'success';
  if (lifecycle === 'failed' || lifecycle === 'aborted') return 'error';
  if (lifecycle === 'running' || lifecycle === 'active') return 'info';
  if (lifecycle === 'paused' || lifecycle === 'interrupted') return 'warning';
  return 'neutral';
}

function stepTone(status: WorkflowStepView['status']): BadgeTone {
  if (status === 'passed') return 'success';
  if (status === 'failed') return 'error';
  if (status === 'running') return 'info';
  if (status === 'blocked' || status === 'waiting' || status === 'stale') return 'warning';
  return 'neutral';
}

function attemptTone(state: RunAttemptSummary['state']): BadgeTone {
  if (state === 'completed') return 'success';
  if (state === 'failed') return 'error';
  return 'info';
}

interface FormattedClockTime {
  text: string;
  dateTime?: string;
  title?: string;
}

function formatClockTime(
  iso: string | null | undefined,
  clock: Intl.DateTimeFormat,
  fullTime: Intl.DateTimeFormat,
): FormattedClockTime {
  if (!iso) return { text: '–' };
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return { text: '–' };
  return {
    text: clock.format(date),
    dateTime: date.toISOString(),
    title: fullTime.format(date),
  };
}

type TestRun = QualityReportSummary['test_runs'][number];
type TestFamily = TestRun['family'];
type TestRow = {
  family: TestFamily;
  status: TestRun['status'] | 'running' | 'pending' | 'missing';
  run?: TestRun;
};

const testNames = {
  baseline: 'studio.workflow.baseline',
  exploratory: 'studio.workflow.exploratory',
  fuzz: 'studio.workflow.fuzz',
  performance: 'studio.workflow.performance',
} as const;

function testRow(family: TestFamily, { summary, performance, qualityProgress }: WorkflowTimelineViewProps): TestRow {
  const run = summary?.test_runs.find((row) => row.family === family);
  if (run) return { family, status: run.status, run };
  const progress = qualityProgress?.[family];
  if (qualityProgress) {
    if (progress === 'running' || progress === 'passed' || progress === 'failed' || progress === 'skipped') {
      return { family, status: progress };
    }
    return { family, status: 'pending' };
  }

  const counts = summary?.families.find((item) => item.family === family);
  const empty = { family, passed: 0, failed: 0, skipped: 0, skipped_routes: 0 };
  if (counts) {
    const status = counts.failed ? 'failed' : counts.passed ? 'passed' : counts.skipped ? 'skipped' : 'unavailable';
    return { family, status, run: { ...empty, ...counts, family, status } };
  }
  if (family === 'performance' && performance) {
    const metrics = performance.rows.flatMap((row) => row.candidate ? [row.candidate] : []);
    const failed = metrics.reduce((n, m) => n + Math.round(m.error_rate * m.total), 0);
    const status = failed || metrics.some((m) => m.breaches.length) ? 'failed'
      : performance.status === 'skipped' ? 'skipped'
      : performance.status === 'measured' && metrics.length ? 'passed' : 'unavailable';
    const passed = metrics.reduce((n, m) => n + m.total, 0) - failed;
    return { family, status, run: { ...empty, status, passed, failed, p95_ms: metrics.length === 1 ? metrics[0].p95_ms : null } };
  }
  return { family, status: 'missing' };
}

function TestExecution({ family, status, run }: TestRow) {
  const { t } = useI18n();
  const { labels } = useWorkflowLabels();
  const tone = status === 'unavailable' || status === 'missing' ? 'neutral' : stepTone(status);
  const result = status === 'unavailable' ? t('common.unavailable')
    : status === 'missing' ? t('studio.workflow.noRecord') : labels[status];
  const duration = run?.duration_ms;
  const hasCounts = Boolean(
    run && (
      run.passed + run.failed > 0 ||
      run.skipped > 0 ||
      run.routes != null ||
      run.skipped_routes > 0 ||
      run.p95_ms != null
    ),
  );
  const hasDuration = duration != null || status === 'passed' || status === 'failed';
  return (
    <div data-test-run={family} data-result={status} className="py-1.5 typography-micro">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 text-foreground [overflow-wrap:anywhere]">
          {run?.included_in && <bdi>{run.included_in.toUpperCase()} · </bdi>}{t(testNames[family])}
        </span>
        <span className={cn(statusClass, statusText[tone])}>{result}</span>
      </div>
      {(hasCounts || hasDuration) && (
        <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-muted-foreground tabular-nums">
          <div className="flex flex-wrap items-center gap-x-2">
            {run && (run.passed + run.failed > 0) && <span>{labels.passed} <bdi>{run.passed}/{run.passed + run.failed}</bdi></span>}
            {run && run.failed > 0 && <span className="text-[var(--status-error-text)]">{labels.failed} {run.failed}</span>}
            {run && run.skipped > 0 && <span>{labels.skipped} {run.skipped}</span>}
            {run?.routes != null && <span>{t('studio.workflow.routes')} {run.routes}</span>}
            {run && run.skipped_routes > 0 && <span>{t('studio.workflow.skippedRoutes')} {run.skipped_routes}</span>}
            {run?.p95_ms != null && <bdi>P95 {run.p95_ms} ms</bdi>}
          </div>
          {hasDuration && (
            <span>
              {duration != null ? <>{t('studio.workflow.testTime')} <bdi>{duration < 1000 ? `${duration} ms` : formatDurationSeconds(duration / 1000)}</bdi></>
                : (status === 'passed' || status === 'failed') && t('studio.workflow.durationMissing')}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export const WorkflowTimelineView: React.FC<WorkflowTimelineViewProps> = (props) => {
  const { lifecycle, steps, summary } = props;
  const attempts = React.useMemo(() => {
    const stages = new Map<number, string>();
    for (const step of steps) {
      for (const order of step.attempt_orders ?? []) stages.set(order, step.stage);
    }
    return props.attempts.map((attempt) => {
      const stage = stages.get(attempt.order);
      return stage && stage !== attempt.stage ? { ...attempt, stage } : attempt;
    });
  }, [steps, props.attempts]);
  const { t, locale } = useI18n();
  const { labels } = useWorkflowLabels();
  const [expandedLogs, setExpandedLogs] = React.useState<Set<string>>(() => new Set());

  const explanation = (detail: string, route?: string | null) => {
    if (/\b(needs_human_review|human_review_required|human_review)\b/.test(detail) || route === 'human_escalation') {
      return t('studio.workflow.humanReview');
    }
    if (route === 'environment_pause') return t('studio.suggestions.environment');
    if (route === 'repair_adapter') return t('studio.suggestions.adapter');
    if (route === 'propose_spec_reconfirm') return t('studio.suggestions.spec');
    if (route === 'fix_code') return t('studio.suggestions.product');
    return null;
  };

  const toggleLog = (key: string) => {
    setExpandedLogs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const lifecycleMeta = WORKFLOW_LIFECYCLE_META.get(lifecycle) ?? {
    label: t('studio.flow.review'),
    className: 'bg-muted/60 text-muted-foreground',
    dotClassName: 'bg-muted-foreground/50',
  };

  const current = currentWorkflowStep(steps);
  const showStage =
    lifecycle === 'clarifying' &&
    steps.some((step) => step.stage === 'clarify' && step.status === 'passed');
  const activeIssueStep =
    current && ['failed', 'blocked', 'waiting', 'stale'].includes(current.status) ? current : null;
  const reason = activeIssueStep ? stepReason(attempts, activeIssueStep) : '';

  const stepByStage = React.useMemo(
    () => new Map(steps.map((step) => [step.stage, step])),
    [steps],
  );

  const orderedAttempts = React.useMemo(() => {
    return attempts
      .map((attempt, index) => ({ attempt, index, timestamp: attemptTimestamp(attempt) }))
      .sort((left, right) => {
        if (left.timestamp !== null && right.timestamp !== null && left.timestamp !== right.timestamp) {
          return left.timestamp - right.timestamp;
        }
        if (left.timestamp !== null && right.timestamp === null) return -1;
        if (left.timestamp === null && right.timestamp !== null) return 1;
        if (left.attempt.order !== right.attempt.order) return left.attempt.order - right.attempt.order;
        return left.index - right.index;
      });
  }, [attempts]);

  const clock = React.useMemo(
    () => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }),
    [locale],
  );
  const fullTime = React.useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'long' }),
    [locale],
  );

  const byStage = new Map<string, RunAttemptSummary[]>();
  for (const { attempt } of orderedAttempts) {
    const entries = byStage.get(attempt.stage) ?? [];
    entries.push(attempt);
    byStage.set(attempt.stage, entries);
  }

  const timeRange = (start?: string | null, end?: string | null, showDuration = true) => {
    const from = formatClockTime(start, clock, fullTime);
    const to = formatClockTime(end, clock, fullTime);
    const seconds = computeIsoDurationSeconds(start, end);
    if (!from.dateTime && !to.dateTime) return null;
    return (
      <span
        dir="ltr"
        className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-center gap-x-2 justify-self-start typography-micro text-muted-foreground tabular-nums @[540px]/log:col-span-1 @[540px]/log:col-start-2 @[540px]/log:row-start-1 @[540px]/log:grid @[540px]/log:grid-cols-[minmax(18ch,auto)_minmax(3.5rem,auto)]"
      >
        <span className="inline-flex flex-wrap items-center gap-x-1">
          {from.dateTime && <time dateTime={from.dateTime} title={from.title}>{from.text}</time>}
          {to.dateTime && to.dateTime !== from.dateTime && (
            <>{from.dateTime && '–'}<time dateTime={to.dateTime} title={to.title}>{to.text}</time></>
          )}
        </span>
        {showDuration && seconds != null && seconds > 0 && (
          <span className="whitespace-nowrap text-end text-foreground">
            {seconds < 1 ? `${Math.round(seconds * 1000)} ms` : formatDurationSeconds(seconds)}
          </span>
        )}
      </span>
    );
  };

  const renderAttempt = (attempt: RunAttemptSummary) => {
    const key = `attempt:${attempt.order}`;
    const isOpen = expandedLogs.has(key);
    const parentStep = stepByStage.get(attempt.stage);
    const isHumanReviewPause =
      attempt.state === 'failed' &&
      parentStep?.status === 'waiting' &&
      (attempt.stage === 'spec-review' || (attempt.error_summary ?? '').includes('needs_human_review'));
    const status = isHumanReviewPause ? 'waiting' : attempt.state === 'completed' ? 'passed' : attempt.state;
    const tone = isHumanReviewPause ? 'warning' : attemptTone(attempt.state);
    return (
      <div
        key={`${attempt.order}-${attempt.session_id}`}
        data-workflow-attempt={String(attempt.order)}
        data-workflow-attempt-state={attempt.state}
        className="min-w-0 py-1.5 typography-micro"
      >
        <div className={rowClass}>
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <bdi className="min-w-0 text-foreground [overflow-wrap:anywhere]">{attempt.order}. {!stepByStage.has(attempt.stage) && safeLogIdentifier(attempt.stage) + ' · '}{safeLogIdentifier(attempt.role)}</bdi>
            {attempt.error_summary && (
              <Button
                variant="ghost"
                size="xs"
                data-workflow-log-toggle={String(attempt.order)}
                className="text-muted-foreground"
                aria-expanded={isOpen}
                onClick={() => toggleLog(key)}
              >
                <Icon name={isOpen ? 'arrow-down-s' : 'arrow-right-s'} className="size-3.5" />
                {t('studio.workflow.failureLog')}
              </Button>
            )}
          </div>
          {timeRange(attempt.started_at, attempt.finished_at)}
          <span className={cn(statusClass, statusText[tone])}>
            {labels[status]}
          </span>
        </div>
        {attempt.error_summary && isOpen && (
          <div data-workflow-log-box={String(attempt.order)} dir="auto" className={logClass}>
            <bdi>{safeLogIdentifier(attempt.stage)} · {safeLogIdentifier(attempt.role)}</bdi> · {labels[status]}
            <div>{explanation(attempt.error_summary)}</div>
            <p>{t('studio.flow.chat')}</p>
          </div>
        )}
      </div>
    );
  };

  const completedPhases = steps.filter((step) => step.status === 'passed').length;
  const phaseProgress = steps.length > 0 ? `${completedPhases} / ${steps.length}` : null;
  const summaryTone = showStage && current ? stepTone(current.status) : lifecycleTone(lifecycle);
  const issueTone = activeIssueStep ? stepTone(activeIssueStep.status) : 'neutral';

  return (
    <div
      data-workflow-timeline="true"
      className="@container/log min-w-0"
    >
      <section data-workflow-execution-log="true" className="px-3 py-3 @[540px]/log:px-5 @[540px]/log:py-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="typography-ui-header font-semibold text-foreground">
              {t('studio.workflow.executionLog')}
            </h2>
            {phaseProgress && (
              <span className="inline-flex items-center gap-1.5 typography-micro text-muted-foreground">
                {t('studio.workflow.stagesPassed')}
                <bdi className="font-medium text-foreground tabular-nums">{phaseProgress}</bdi>
              </span>
            )}
          </div>
          <span
            data-workflow-current-step={showStage ? current?.stage : undefined}
            data-workflow-lifecycle={showStage && current ? undefined : safeLogIdentifier(lifecycle)}
            className={cn(summaryClass, statusFill[summaryTone], statusText[summaryTone])}
          >
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
            {showStage && current ? (
              <span><bdi>{safeLogIdentifier(current.stage)}</bdi> · {labels[current.status]}</span>
            ) : lifecycleMeta.label}
          </span>
        </div>

        {activeIssueStep && (activeIssueStep.route_decision || reason) ? (
          <div
            data-workflow-gate-notice="true"
            className={cn('mt-3 rounded-lg px-3 py-2 typography-meta', statusFill[issueTone])}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <div className="flex min-w-0 flex-auto flex-wrap items-center gap-x-2 gap-y-1 [overflow-wrap:anywhere]">
                <span className={cn('inline-flex min-w-0 items-start gap-1.5 font-medium', statusText[issueTone])}>
                  <Icon name="error-warning" className="size-4 shrink-0" />
                  <span>{t('studio.workflow.interruptionStep')} · <bdi>{safeLogIdentifier(activeIssueStep.stage)}</bdi></span>
                </span>
                {activeIssueStep.route_decision && (
                  <bdi className="font-mono typography-micro text-muted-foreground">{safeLogIdentifier(activeIssueStep.route_decision)}</bdi>
                )}
              </div>
              {reason && (
                <Button
                  variant="ghost"
                  size="xs"
                  data-workflow-log-toggle="gate"
                  className="ms-auto"
                  aria-expanded={expandedLogs.has('gate')}
                  onClick={() => toggleLog('gate')}
                >
                  <Icon name={expandedLogs.has('gate') ? 'arrow-down-s' : 'arrow-right-s'} className="size-3.5" />
                  {t('studio.workflow.interruptionReason')}
                </Button>
              )}
            </div>
            {reason && expandedLogs.has('gate') && (
              <div data-workflow-log-box="gate" className={logClass}>
                <bdi>{activeIssueStep.step_number}. {safeLogIdentifier(activeIssueStep.stage)}</bdi> · {labels[activeIssueStep.status]}
                <div>{explanation(reason, activeIssueStep.route_decision)}</div>
                <p>{t('studio.flow.chat')}</p>
              </div>
            )}
          </div>
        ) : null}

        {steps.length === 0 && orderedAttempts.length === 0 && !summary?.test_runs.length ? (
          <p className="py-12 text-center typography-meta text-muted-foreground">
            {t('studio.workflow.executionLogEmpty')}
          </p>
        ) : (
          <div className="mt-2">
            {steps.map((step, index) => {
              const stepTime = timeRange(step.started_at, step.ended_at, step.attempt_count <= 1);
              const tone = stepTone(step.status);
              return (
                <div key={step.step_number} data-workflow-stage={safeLogIdentifier(step.stage)} className="relative py-2.5 ps-7">
                  {index < steps.length - 1 && (
                    <span aria-hidden="true" className="absolute start-2 top-8 -bottom-1.5 w-px bg-edge" />
                  )}
                  <Icon
                    name={stageIcons[step.status]}
                    className={cn('absolute start-0 top-3 size-4', statusText[tone], step.status === 'running' && 'motion-safe:animate-spin')}
                  />
                  <div className={rowClass}>
                    <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <h3 className="min-w-0 typography-ui-label font-medium text-foreground [overflow-wrap:anywhere]">
                        <bdi className="text-muted-foreground tabular-nums">{step.step_number}.</bdi> <bdi>{safeLogIdentifier(step.stage)}</bdi>
                      </h3>
                      {step.attempt_count > 1 && !step.command_runs?.length && (
                        <span className="typography-micro text-muted-foreground">{t('studio.workflow.runs')} {step.attempt_count}</span>
                      )}
                    </div>
                    {stepTime}
                    <span className={cn(statusClass, statusText[tone])}>{labels[step.status]}</span>
                  </div>
                  <div className="oc-tile mt-1.5 divide-y divide-edge-muted rounded-lg px-3 py-0.5 empty:hidden">
                    {step.command_runs && step.command_runs.length > 0 && (
                      <details className="group/commands typography-micro">
                        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded-md py-2 text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover [&::-webkit-details-marker]:hidden">
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            <Icon name="arrow-right-s" className="size-3.5 group-open/commands:rotate-90 rtl:group-open/commands:-rotate-90" />
                            {t('studio.workflow.runs')} {step.command_runs.length}
                          </span>
                          <span>{labels.passed} {step.command_runs.filter((item) => item.passed).length}</span>
                          <span>{labels.failed} {step.command_runs.filter((item) => !item.passed).length}</span>
                        </summary>
                        {step.command_runs.map((command, index) => (
                          <div key={`${index}-${command.ended_at}`} className={cn(rowClass, 'py-1.5 ps-4')} data-workflow-command={index + 1}>
                            <bdi className="text-muted-foreground">#{index + 1}</bdi>
                            {timeRange(command.started_at, command.ended_at)}
                            <span className={cn(statusClass, command.passed ? statusText.success : statusText.error)}>
                              {command.passed ? labels.passed : labels.failed}
                            </span>
                          </div>
                        ))}
                      </details>
                    )}
                    {step.stage === 'verify' && (
                      <div className="divide-y divide-edge-muted">
                        {summary?.families.filter((item) => item.family === 'api' || item.family === 'e2e').map((item) => (
                          <div key={item.family} className="flex flex-wrap items-center justify-between gap-2 py-1.5 typography-micro tabular-nums">
                            <span className="font-medium text-foreground">{item.family.toUpperCase()}</span>
                            <div className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                              <span>{labels.passed} <bdi>{item.passed}/{item.collected}</bdi></span>
                              {item.failed > 0 && <span className="text-[var(--status-error-text)]">{labels.failed} {item.failed}</span>}
                              {item.skipped > 0 && <span>{labels.skipped} {item.skipped}</span>}
                            </div>
                          </div>
                        ))}
                        {(['baseline', 'fuzz', 'performance'] as const).map((family) => (
                          <TestExecution key={family} {...testRow(family, props)} />
                        ))}
                      </div>
                    )}
                    {step.stage === 'exploratory' && (
                      <TestExecution {...testRow('exploratory', props)} />
                    )}
                    {byStage.get(step.stage)?.map(renderAttempt)}
                  </div>
                </div>
              );
            })}
            {summary?.test_runs.map((run) => {
              const stage = run.family === 'exploratory' ? 'exploratory' : 'verify';
              return stepByStage.has(stage) ? null : (
                <div key={run.family} className="py-1">
                  <TestExecution family={run.family} run={run} status={run.status} />
                </div>
              );
            })}
            {orderedAttempts.filter(({ attempt }) => !stepByStage.has(attempt.stage))
              .map(({ attempt }) => renderAttempt(attempt))}
          </div>
        )}
      </section>
    </div>
  );
};
