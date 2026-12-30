import { studioBadge } from '../studioStatus';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAppStudioRunInsights, type WorkflowStepStatus } from '@/hooks/useAppStudioRunInsights';
import { useVerifiedStudioPreview } from '@/hooks/useAppStudioPreviewBridge';
import type { RequirementStatus } from '@/lib/app-studio/apiSchemas';
import { useI18n } from '@/lib/i18n';
import { WorkflowReason } from '../insights/WorkflowReason';
import { currentWorkflowStep, stepReason, useWorkflowLabels } from '../insights/workflowProgress';
import { computeIsoDurationSeconds, formatDurationSeconds } from '../insights/insightsModel';
import { cn } from '@/lib/utils';
import type { SliceBuildProgressState } from '@/stores/appStudioStageHelpers';

const BUILD_STAGE_LABEL_MAP = new Map<string, string>([
  ['ignite', '点火 Worktree'],
  ['clarify', '锁定契约骨架'],
  ['implement', '代码实现'],
  ['implementation_check', '实施检查'],
  ['service_health', '服务更新与健康检查'],
  ['smoke', '冒烟测试'],
  ['fast_api', '冒烟测试'],
]);

function checkDotColor(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === 'passed' || normalized === 'completed' || normalized === 'ok') {
    return 'bg-[var(--status-success)]';
  }
  if (normalized === 'failed' || normalized === 'error' || normalized === 'blocked') {
    return 'bg-[var(--status-error)]';
  }
  if (normalized === 'running' || normalized === 'queued' || normalized === 'in_progress') {
    return 'bg-[var(--status-info)]';
  }
  if (normalized === 'waiting' || normalized === 'stale') {
    return 'bg-[var(--status-warning)]';
  }
  return 'bg-muted-foreground';
}

function stepDotColor(status: WorkflowStepStatus): string {
  if (status === 'passed') return 'bg-[var(--status-success)]';
  if (status === 'failed' || status === 'blocked') return 'bg-[var(--status-error)]';
  if (status === 'running') return 'bg-[var(--status-info)]';
  if (status === 'waiting' || status === 'stale') return 'bg-[var(--status-warning)]';
  return 'bg-muted-foreground';
}

interface RequirementWorkflowCardProps {
  sliceId: string;
  targetDirectory: string;
  title: string;
  requirementStatus: RequirementStatus | null;
  build?: SliceBuildProgressState;
  sessionBusy: boolean;
  driftReasons: string[];
  onConfirm: () => void;
}

export function RequirementWorkflowCard({
  sliceId,
  targetDirectory,
  title,
  requirementStatus,
  build: stream,
  sessionBusy,
  driftReasons,
  onConfirm,
}: RequirementWorkflowCardProps) {
  const { t } = useI18n();
  const { labels, stageLabel } = useWorkflowLabels();
  const building = stream?.status === 'building';

  const { data, status, refresh } = useAppStudioRunInsights({
    enabled: !building,
    targetDirectory,
    sliceId,
    revision: `${requirementStatus}:${stream?.status}`,
    followWorkflow: sessionBusy || stream?.pendingRepair ? 'busy' : 'idle',
  });

  useVerifiedStudioPreview(sliceId, targetDirectory, status === 'loaded' && data?.sliceId === sliceId ? data.previewPort ?? null : null);
  const loading = status === 'loading' || status === 'idle';
  const steps = data?.sliceId === sliceId && status !== 'error' ? data.workflowSteps : [];
  const step = currentWorkflowStep(steps);
  const clarify = steps.find((entry) => entry.stage === 'clarify');
  const confirmed = clarify?.status === 'passed';
  const attempted = stream?.stages.filter((entry) => entry.status !== 'pending');
  const draftRejectionResolved = confirmed && status === 'loaded' && data?.workflowStepsComplete &&
    stream?.status === 'failed' && !stream.pendingRepair && attempted?.length === 1 &&
    attempted[0]?.stage === 'clarify' && attempted[0].status === 'failed';
  const build = draftRejectionResolved ? undefined : stream;
  const buildStatus = build?.status;
  const hasBuildProgress = Boolean(build && buildStatus !== 'idle' && buildStatus !== 'awaiting_agent_stage');
  const rawQualityChecks = Object.entries(data?.qualityProgress ?? {});
  const fuzz = data?.qualityReportSummary?.test_runs.find((run) => run.family === 'fuzz');
  const baseline = rawQualityChecks.find(([key]) => key === 'openapi_fuzz');
  if (baseline) {
    baseline[0] = 'openapi_fuzz_baseline';
    if (baseline[1] === 'pending' && fuzz?.baseline_status) baseline[1] = fuzz.baseline_status;
  }
  if (fuzz) rawQualityChecks.push(['openapi_fuzz', fuzz.status]);
  const qualityChecks = rawQualityChecks.filter(([, checkStatus]) => checkStatus.toLowerCase() !== 'pending');

  const refreshButton = !building ? (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="size-6 shrink-0 text-muted-foreground"
      aria-label={t('walkthrough.action.refresh')}
      data-app-studio-workflow-refresh="true"
      disabled={loading}
      onClick={refresh}
    >
      <Icon name="refresh" className="size-3.5" />
    </Button>
  ) : null;

  const hasInsightsStep = Boolean(data && step && data.workflowStepsComplete);
  if (!building && !hasInsightsStep && !hasBuildProgress) {
    return (
      <div role="status" className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{loading ? t('common.loading') : t('studio.workflow.unavailable')}</span>
        {refreshButton}
      </div>
    );
  }

  const activeBuildStage = build?.stages.find((entry) => entry.status === 'running')
    ?? build?.stages.find((entry) => entry.status === 'failed')
    ?? build?.stages[build.stages.length - 1];

  const failed = building
    ? false
    : hasInsightsStep && step
      ? step.status === 'failed' || step.status === 'blocked'
      : buildStatus === 'failed';
  const running = building || (hasInsightsStep && step?.status === 'running');

  const headline = building
    ? activeBuildStage
      ? (BUILD_STAGE_LABEL_MAP.get(activeBuildStage.stage) ?? activeBuildStage.stage)
      : t('studio.workflow.building')
    : hasInsightsStep && step
      ? stageLabel(step)
      : title;

  const statusText = building
    ? labels.running
    : hasInsightsStep && step
      ? labels[step.status]
      : buildStatus === 'preview_ready'
        ? t('studio.workflow.previewReady')
        : buildStatus === 'failed'
          ? labels.failed
          : labels.pending;

  const statusDotClass = building
    ? 'bg-[var(--status-info)]'
    : hasInsightsStep && step
      ? stepDotColor(step.status)
      : buildStatus === 'preview_ready'
        ? 'bg-[var(--status-success)]'
        : buildStatus === 'failed'
          ? 'bg-[var(--status-error)]'
          : 'bg-muted-foreground';

  const clarifySettled = !clarify || clarify.status === 'passed' || clarify.status === 'skipped';
  const reason = hasInsightsStep && step
    ? stepReason(data?.attempts ?? [], step) ||
      (buildStatus === 'failed' && !build?.pendingRepair && (failed || step.status === 'pending')
        ? (build?.summary ?? '')
        : '')
    : buildStatus === 'failed' && !build?.pendingRepair
      ? (build?.summary ?? '')
      : '';

  const canConfirm = !building &&
    hasInsightsStep &&
    status === 'loaded' &&
    !sessionBusy &&
    (!buildStatus || buildStatus === 'idle') &&
    requirementStatus === 'clarifying' &&
    data?.lifecycle === 'clarifying' &&
    Boolean(clarify && clarify.status === 'waiting') &&
    !clarify?.error_summary &&
    Boolean(step === clarify || (step?.stage === 'ignite' && step.status === 'pending')) &&
    steps.every((entry) => !clarify || entry.step_number <= clarify.step_number || ['pending', 'skipped'].includes(entry.status));

  const canAdvance = hasInsightsStep &&
    status === 'loaded' &&
    !sessionBusy &&
    !failed &&
    !running &&
    buildStatus !== 'failed';

  const drifted = canAdvance && driftReasons.length > 0;
  const readyForStep = canAdvance && !canConfirm && !drifted && clarifySettled;
  const canLockSpec = readyForStep && step?.status === 'waiting' && (step.stage === 'spec' || step.stage === 'repro');
  const canResumeBuild = readyForStep && step?.status === 'pending' &&
    ['ignite', 'skeleton', 'spec', 'repro', 'spec-review', 'implement'].includes(step.stage);

  const executedSteps = steps.filter((entry) => entry.status !== 'pending');
  if (
    !building &&
    !hasBuildProgress &&
    !canConfirm &&
    !drifted &&
    !failed &&
    !running &&
    executedSteps.length === 0 &&
    step?.status === 'pending'
  ) {
    return null;
  }
  const buildStagesToShow = build?.stages.length
    ? (building || executedSteps.length === 0 ? build.stages : [])
    : [];
  const detailCount = buildStagesToShow.length + (building ? 0 : executedSteps.length) + qualityChecks.length;

  return (
    <div
      data-app-studio-workflow={building ? (activeBuildStage?.stage ?? 'build') : (step?.stage ?? buildStatus ?? 'idle')}
      data-app-studio-build-progress={hasBuildProgress ? 'true' : undefined}
      className="oc-tile min-w-0 space-y-2 rounded-xl px-3.5 py-3 typography-meta [overflow-wrap:anywhere]"
    >
      <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {running ? (
          <Spinner className="size-3.5 shrink-0 text-[var(--status-info)]" aria-hidden />
        ) : (
          <span className={cn('size-1.5 shrink-0 rounded-full', statusDotClass)} />
        )}
        <bdi className="typography-ui-label font-semibold text-foreground">{headline}</bdi>
        <span
          className={cn(
            'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 typography-micro font-medium whitespace-nowrap',
            failed
              ? studioBadge('error').className
              : running
                ? studioBadge('info').className
                : (hasInsightsStep && step?.status === 'passed') || buildStatus === 'preview_ready'
                  ? studioBadge('success').className
                  : hasInsightsStep && step && (step.status === 'waiting' || step.status === 'stale')
                    ? studioBadge('warning').className
                    : studioBadge('neutral').className,
          )}
        >
          {statusText}
        </span>
        <div className="ms-auto flex items-center gap-1 text-muted-foreground">
          {confirmed ? (
            <span className="inline-flex items-center gap-1">
              <Icon name="check" className="size-3.5" />
              <span>{t('studio.workflow.confirmed')}</span>
            </span>
          ) : null}
          {refreshButton}
        </div>
      </div>

      {build?.pendingRepair ? (
        <p dir="auto" className="text-muted-foreground">{build.summary}</p>
      ) : building && build?.summary ? (
        <p dir="auto" className="text-muted-foreground">{build.summary}</p>
      ) : reason ? (
        <WorkflowReason reason={reason} />
      ) : null}

      {buildStatus === 'failed' && build && build.errors.length > 0 ? (
        <p dir="auto" className="text-[var(--status-error-text)]">
          {build.errors.join('；')}
        </p>
      ) : null}

      {buildStatus === 'failed' && !build?.pendingRepair && step?.status !== 'running' && step?.status !== 'passed' ? (
        <div>
          <Button
            type="button"
            size="sm"
            data-app-studio-retry-build="true"
            disabled={loading || sessionBusy}
            onClick={onConfirm}
          >
            {t('studio.workflow.retryBuild')}
          </Button>
        </div>
      ) : null}

      {canConfirm || drifted ? (
        <div data-app-studio-plan-card="true" className="space-y-2 pt-0.5">
          <p dir="auto">{title}</p>
          {drifted ? <p dir="auto" className="text-muted-foreground">{driftReasons.join(' · ')}</p> : null}
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              data-app-studio-confirm-build="true"
              onClick={onConfirm}
            >
              <Icon name="play" className="size-3.5 shrink-0" />
              {drifted ? t('studio.workflow.confirmChanges') : t('studio.workflow.confirm')}
            </Button>
          </div>
        </div>
      ) : canLockSpec ? (
        <div className="flex justify-end pt-0.5">
          <Button
            type="button"
            size="sm"
            data-app-studio-lock-spec="true"
            onClick={onConfirm}
          >
            <Icon name="check" className="size-3.5 shrink-0" />
            {step?.stage === 'repro' ? t('studio.workflow.lockRepro') : t('studio.workflow.lockSpec')}
          </Button>
        </div>
      ) : canResumeBuild ? (
        <div className="flex justify-end pt-0.5">
          <Button
            type="button"
            size="sm"
            data-app-studio-resume-build="true"
            onClick={onConfirm}
          >
            <Icon name="play" className="size-3.5 shrink-0" />
            {t('studio.workflow.continueBuild')}
          </Button>
        </div>
      ) : null}

      {detailCount > 0 ? (
        <details data-app-studio-workflow-details="true" className="pt-0.5">
          <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
            {t('studio.workflow.detailsCount', { count: detailCount })}
          </summary>
          <div className="mt-2 space-y-2 border-t border-edge-muted pt-2">
            {buildStagesToShow.length > 0 ? (
              <ul className="space-y-1">
                {buildStagesToShow.map((entry) => (
                  <li key={entry.stage} className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className={cn('size-1.5 shrink-0 rounded-full', checkDotColor(entry.status))} />
                      <span className="truncate text-foreground">
                        {BUILD_STAGE_LABEL_MAP.get(entry.stage) ?? entry.stage}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono typography-micro">
                      {entry.detail ?? entry.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}

            {!building && executedSteps.length > 0 ? (
              <ul className="space-y-1">
                {executedSteps.map((entry) => {
                  const durationSeconds = computeIsoDurationSeconds(entry.started_at, entry.ended_at);
                  return (
                    <li key={`${entry.step_number}-${entry.stage}`} className="flex items-center justify-between gap-2 text-muted-foreground">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className={cn('size-1.5 shrink-0 rounded-full', stepDotColor(entry.status))} />
                        <span className="truncate text-foreground">{stageLabel(entry)}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 tabular-nums">
                        {durationSeconds !== null && durationSeconds > 0 ? (
                          <span className="font-mono typography-micro">
                            {durationSeconds < 1 ? `${Math.round(durationSeconds * 1000)} ms` : formatDurationSeconds(durationSeconds)}
                          </span>
                        ) : null}
                        <span>{labels[entry.status]}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            {qualityChecks.length > 0 ? (
              <div data-app-studio-workflow-checks="true" className="space-y-1">
                <div className="typography-micro font-medium text-muted-foreground">
                  {t('studio.workflow.checks')}
                </div>
                <ul className="space-y-1">
                  {qualityChecks.map(([name, checkStatus]) => (
                    <li key={name} className="flex items-center justify-between gap-2 text-muted-foreground">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className={cn('size-1.5 shrink-0 rounded-full', checkDotColor(checkStatus))} />
                        <span className="truncate font-mono typography-micro text-foreground">{name}</span>
                      </span>
                      <span className="shrink-0 font-mono typography-micro">{checkStatus}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
