import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { RunAttemptSummary, WorkflowStepView } from '@/hooks/useAppStudioRunInsights';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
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
}

type BadgeTone = 'success' | 'error' | 'info' | 'warning' | 'neutral';

const SDK_BADGE_BASE =
  'inline-flex shrink-0 items-center rounded-full px-1.5 py-[1px] text-[0.6875rem] font-medium leading-4 whitespace-nowrap';

function sdkBadgeToneClass(tone: BadgeTone): string {
  if (tone === 'success') {
    return 'bg-[color-mix(in_srgb,var(--status-success)_15%,transparent)] text-[var(--status-success)]';
  }
  if (tone === 'error') {
    return 'bg-[color-mix(in_srgb,var(--status-error)_15%,transparent)] text-[var(--status-error)]';
  }
  if (tone === 'info') {
    return 'bg-[color-mix(in_srgb,var(--status-info)_15%,transparent)] text-[var(--status-info)]';
  }
  if (tone === 'warning') {
    return 'bg-[color-mix(in_srgb,var(--status-warning)_15%,transparent)] text-[var(--status-warning)]';
  }
  return 'bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] text-muted-foreground';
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

export const WorkflowTimelineView: React.FC<WorkflowTimelineViewProps> = ({
  lifecycle,
  steps,
  attempts,
}) => {
  const { t, locale } = useI18n();
  const { labels, stageLabel } = useWorkflowLabels();
  const [expandedLogs, setExpandedLogs] = React.useState<Set<string>>(() => new Set());

  const toggleLog = (key: string) => {
    setExpandedLogs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const lifecycleMeta = WORKFLOW_LIFECYCLE_META.get(lifecycle) ?? {
    label: lifecycle || '未知状态',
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

  const completedPhases = steps.filter((step) => step.status === 'passed').length;
  const phaseProgress = steps.length > 0 ? `${completedPhases} / ${steps.length}` : null;

  return (
    <div
      data-workflow-timeline="true"
      className="flex h-full min-h-0 flex-col overflow-y-auto px-4 py-3.5"
    >
      <section
        data-workflow-execution-log="true"
        className="rounded-lg border border-border/70 bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3.5 py-2.5">
          <h2 className="text-[0.8125rem] font-semibold text-foreground">
            {t('studio.workflow.executionLog')}
          </h2>

          <div className="flex shrink-0 items-center gap-2">
            {phaseProgress ? (
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {phaseProgress}
              </span>
            ) : null}
            {showStage && current ? (
              <span
                data-workflow-current-step={current.stage}
                className={cn(SDK_BADGE_BASE, sdkBadgeToneClass(stepTone(current.status)))}
              >
                <bdi>{stageLabel(current)}</bdi> · {labels[current.status]}
              </span>
            ) : (
              <span
                data-workflow-lifecycle={lifecycle}
                className={cn(SDK_BADGE_BASE, sdkBadgeToneClass(lifecycleTone(lifecycle)))}
              >
                {lifecycleMeta.label}
              </span>
            )}
          </div>
        </div>

        {activeIssueStep && (activeIssueStep.route_decision || reason) ? (
          <div
            data-workflow-gate-notice="true"
            className="space-y-1.5 border-b border-border/60 px-3.5 py-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn(SDK_BADGE_BASE, sdkBadgeToneClass(stepTone(activeIssueStep.status)))}>
                  {t('studio.workflow.interruptionStep')} · {stageLabel(activeIssueStep)}
                </span>
                {activeIssueStep.route_decision ? (
                  <span className={cn(SDK_BADGE_BASE, sdkBadgeToneClass('neutral'), 'font-mono')}>
                    {activeIssueStep.route_decision}
                  </span>
                ) : null}
              </div>
              {reason ? (
                <button
                  type="button"
                  data-workflow-log-toggle="gate"
                  aria-expanded={expandedLogs.has('gate')}
                  onClick={() => toggleLog('gate')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground"
                >
                  <Icon
                    name={expandedLogs.has('gate') ? 'arrow-down-s' : 'arrow-right-s'}
                    className="size-3.5"
                  />
                  <span>{t('studio.workflow.interruptionReason')}</span>
                </button>
              ) : null}
            </div>
            {reason && expandedLogs.has('gate') ? (
              <div
                data-workflow-log-box="gate"
                dir="auto"
                className="max-h-48 overflow-y-auto rounded-md border border-border/70 bg-background px-2.5 py-2 font-mono text-[0.6875rem] leading-relaxed text-foreground/90 whitespace-pre-wrap select-text [overflow-wrap:anywhere]"
              >
                {reason}
              </div>
            ) : null}
          </div>
        ) : null}

        {orderedAttempts.length === 0 ? (
          <p className="px-3.5 py-4 text-xs text-muted-foreground">
            {t('studio.workflow.executionLogEmpty')}
          </p>
        ) : (
          <div className="divide-y divide-border/50">
            {orderedAttempts.map(({ attempt }) => {
              const step = stepByStage.get(attempt.stage);
              const stageName = step ? stageLabel(step) : attempt.stage;
              const startTime = formatClockTime(attempt.started_at, clock, fullTime);
              const endTime = formatClockTime(attempt.finished_at, clock, fullTime);
              const durationSeconds = computeIsoDurationSeconds(
                attempt.started_at,
                attempt.finished_at,
              );
              const statusLabel =
                attempt.state === 'completed'
                  ? labels.passed
                  : attempt.state === 'failed'
                    ? labels.failed
                    : labels.running;

              return (
                <div
                  key={`${attempt.order}-${attempt.session_id}`}
                  data-workflow-attempt={String(attempt.order)}
                  data-workflow-attempt-state={attempt.state}
                  className="space-y-1.5 px-3.5 py-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span
                      title={`${attempt.order}. ${stageName} · ${attempt.role}`}
                      className="min-w-0 truncate text-[0.8125rem] font-medium text-foreground"
                    >
                      {attempt.order}. {stageName}
                    </span>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground tabular-nums">
                        {startTime.dateTime ? (
                          <time dateTime={startTime.dateTime} title={startTime.title}>
                            {startTime.text}
                          </time>
                        ) : (
                          <span>{startTime.text}</span>
                        )}
                        {endTime.dateTime ? (
                          <>
                            <span>–</span>
                            <time dateTime={endTime.dateTime} title={endTime.title}>
                              {endTime.text}
                            </time>
                          </>
                        ) : null}
                        {durationSeconds !== null ? (
                          <>
                            <span>·</span>
                            <span>{formatDurationSeconds(durationSeconds)}</span>
                          </>
                        ) : null}
                      </span>

                      <span className={cn(SDK_BADGE_BASE, sdkBadgeToneClass(attemptTone(attempt.state)))}>
                        {statusLabel}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                      {attempt.role}
                    </div>

                    {attempt.error_summary ? (
                      <button
                        type="button"
                        data-workflow-log-toggle={String(attempt.order)}
                        aria-expanded={expandedLogs.has(`attempt:${attempt.order}`)}
                        onClick={() => toggleLog(`attempt:${attempt.order}`)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground"
                      >
                        <Icon
                          name={expandedLogs.has(`attempt:${attempt.order}`) ? 'arrow-down-s' : 'arrow-right-s'}
                          className="size-3.5"
                        />
                        <span>{t('studio.workflow.failureLog')}</span>
                      </button>
                    ) : null}
                  </div>

                  {attempt.error_summary && expandedLogs.has(`attempt:${attempt.order}`) ? (
                    <div
                      data-workflow-log-box={String(attempt.order)}
                      dir="auto"
                      className="max-h-48 overflow-y-auto rounded-md border border-border/70 bg-background px-2.5 py-2 font-mono text-[0.6875rem] leading-relaxed text-foreground/90 whitespace-pre-wrap select-text [overflow-wrap:anywhere]"
                    >
                      {attempt.error_summary}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
