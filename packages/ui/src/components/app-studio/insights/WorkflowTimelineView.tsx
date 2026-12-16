import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { RunAttemptSummary, WorkflowStepView } from '@/hooks/useAppStudioRunInsights';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import {
  ATTEMPT_STATE_META,
  computeIsoDurationSeconds,
  formatDurationSeconds,
  formatTimestampCompact,
  WORKFLOW_LIFECYCLE_META,
  WORKFLOW_STEP_STATUS_META,
} from './insightsModel';

interface WorkflowTimelineViewProps {
  targetDirectory: string;
  sliceId: string | null;
  lifecycle: string;
  steps: WorkflowStepView[];
  qualityProgress?: Record<string, string>;
  attempts: RunAttemptSummary[];
}

export const WorkflowTimelineView: React.FC<WorkflowTimelineViewProps> = ({
  targetDirectory,
  sliceId,
  lifecycle,
  steps,
  attempts,
  qualityProgress = {},
}) => {
  const [expandedSteps, setExpandedSteps] = React.useState<Set<number>>(() => new Set());
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  const lifecycleMeta = WORKFLOW_LIFECYCLE_META.get(lifecycle) ?? {
    label: lifecycle || '未知状态',
    className: 'bg-muted/60 text-muted-foreground',
    dotClassName: 'bg-muted-foreground/50',
  };

  const toggleOutputs = (stepNumber: number) => {
    setExpandedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepNumber)) next.delete(stepNumber);
      else next.add(stepNumber);
      return next;
    });
  };

  const activeIssueStep =
    steps.find((step) => step.status === 'failed') ??
    steps.find((step) => step.status === 'blocked') ??
    steps.find((step) => step.status === 'waiting') ??
    null;

  return (
    <div
      data-workflow-timeline="true"
      className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4"
    >
      {Object.entries(qualityProgress).map(([name, status]) => (
        <div key={name} className="text-xs">{name} · {status}</div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Icon name="git-branch" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="text-xs font-semibold text-foreground">当前生命周期与门禁状态</span>
          <span
            data-workflow-lifecycle={lifecycle}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium',
              lifecycleMeta.className,
            )}
          >
            <span className={cn('size-1.5 shrink-0 rounded-full', lifecycleMeta.dotClassName)} />
            <span>{lifecycleMeta.label}</span>
          </span>
          {sliceId ? (
            <span className="max-w-full truncate rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
              {sliceId}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3 text-[0.6875rem] text-muted-foreground tabular-nums">
          <span>阶段数: {steps.length}</span>
          <span>派发轮次: {attempts.length}</span>
        </div>
      </div>

      {activeIssueStep && (activeIssueStep.route_decision || activeIssueStep.error_summary) ? (
        <div
          data-workflow-gate-notice="true"
          className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-foreground"
        >
          <Icon name="error-warning" className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-medium">
              <span>阶段 {activeIssueStep.label_zh || activeIssueStep.stage}</span>
              {activeIssueStep.route_decision ? (
                <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                  {activeIssueStep.route_decision}
                </span>
              ) : null}
            </div>
            {activeIssueStep.error_summary ? (
              <p className="break-words text-xs text-muted-foreground">{activeIssueStep.error_summary}</p>
            ) : null}
          </div>
        </div>
      ) : null}

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-foreground">阶段执行时间线</h3>
          <span className="text-[0.6875rem] text-muted-foreground">点击产出文件可在代码抽屉中预览</span>
        </div>

        {steps.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border/80 p-6 text-center text-xs text-muted-foreground">
            暂无阶段执行记录。
          </div>
        ) : (
          <ol className="space-y-2">
            {steps.map((step) => {
              const statusMeta = WORKFLOW_STEP_STATUS_META.get(step.status) ?? {
                label: step.status,
                className: 'bg-muted/60 text-muted-foreground',
                dotClassName: 'bg-muted-foreground/50',
              };
              const durationSeconds = computeIsoDurationSeconds(step.started_at, step.ended_at);
              const outputsExpanded = expandedSteps.has(step.step_number);
              const roundLabel =
                step.max_rounds && step.max_rounds > 0
                  ? `${step.attempt_count}/${step.max_rounds} 轮`
                  : step.attempt_count > 0
                    ? `${step.attempt_count} 次`
                    : null;

              return (
                <li
                  key={`${step.step_number}-${step.stage}`}
                  data-workflow-step-stage={step.stage}
                  data-workflow-step-status={step.status}
                  className="rounded-lg border border-border/70 bg-background p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-[14rem] flex-1 items-start gap-2.5">
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-muted/70 font-mono text-[0.6875rem] font-medium text-muted-foreground">
                        {step.step_number}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-foreground">
                            {step.label_zh || step.stage}
                          </span>
                          {step.label_en ? (
                            <span className="text-[0.6875rem] text-muted-foreground">
                              {step.label_en}
                            </span>
                          ) : null}
                          <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                            {step.stage}
                          </span>
                          <span className="rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.625rem] text-muted-foreground">
                            {step.execution_kind}
                          </span>
                        </div>
                        {step.summary ? (
                          <p className="text-xs text-muted-foreground">{step.summary}</p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {roundLabel ? (
                        <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                          {roundLabel}
                        </span>
                      ) : null}
                      {durationSeconds !== null ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                          <Icon name="time" className="size-3.5 text-muted-foreground" />
                          <span>{formatDurationSeconds(durationSeconds)}</span>
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium',
                          statusMeta.className,
                        )}
                      >
                        <span className={cn('size-1.5 rounded-full', statusMeta.dotClassName)} />
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>
                  </div>

                  {step.route_decision || step.error_summary ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/50 pt-2 text-[0.6875rem]">
                      {step.route_decision ? (
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground">
                          <span className="size-1.5 rounded-full bg-amber-500" />
                          <span>路由: {step.route_decision}</span>
                        </span>
                      ) : null}
                      {step.error_summary ? (
                        <span className="break-words text-destructive">{step.error_summary}</span>
                      ) : null}
                    </div>
                  ) : null}

                  {step.output_refs.length > 0 ? (
                    <div className="mt-2 border-t border-border/50 pt-2">
                      <button
                        type="button"
                        data-workflow-outputs-toggle={String(step.step_number)}
                        aria-expanded={outputsExpanded}
                        onClick={() => toggleOutputs(step.step_number)}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground"
                      >
                        <Icon
                          name={outputsExpanded ? 'arrow-down-s' : 'arrow-right-s'}
                          className="size-3.5"
                        />
                        <span>产出物 ({step.output_refs.length})</span>
                      </button>

                      {outputsExpanded ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5 ps-2">
                          {step.output_refs.map((outputRef) => (
                            <button
                              key={`${outputRef.output_id}-${outputRef.logical_path}`}
                              type="button"
                              data-workflow-output-path={outputRef.logical_path}
                              onClick={() =>
                                openCodeDrawer({
                                  mode: 'file',
                                  filePath: outputRef.logical_path,
                                  targetDirectory,
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/20 px-2 py-1 text-start font-mono text-[0.6875rem] text-foreground transition-colors hover:bg-interactive-hover"
                            >
                              <Icon name="file-text" className="size-3.5 shrink-0 text-muted-foreground" />
                              <span className="truncate">{outputRef.logical_path}</span>
                              <span className="rounded bg-muted/70 px-1 text-[0.625rem] text-muted-foreground">
                                {outputRef.kind}
                              </span>
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Icon name="history" className="size-3.5 text-muted-foreground" />
            <span>子任务派发记录 (Attempts)</span>
          </h3>
          <span className="text-[0.6875rem] text-muted-foreground">共 {attempts.length} 条</span>
        </div>

        {attempts.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border/80 p-5 text-center text-xs text-muted-foreground">
            暂无子任务派发记录。
          </div>
        ) : (
          <div className="space-y-1.5">
            {attempts.map((attempt) => {
              const stateMeta = ATTEMPT_STATE_META.get(attempt.state) ?? {
                label: attempt.state,
                className: 'bg-muted/60 text-muted-foreground',
                dotClassName: 'bg-muted-foreground/50',
              };
              const durationSeconds = computeIsoDurationSeconds(
                attempt.started_at,
                attempt.finished_at,
              );
              return (
                <div
                  key={`${attempt.order}-${attempt.session_id}`}
                  data-workflow-attempt={String(attempt.order)}
                  data-workflow-attempt-state={attempt.state}
                  className="rounded-lg border border-border/70 bg-background px-3 py-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] font-semibold text-foreground">
                        #{attempt.order}
                      </span>
                      <span className="text-xs font-medium text-foreground">{attempt.role}</span>
                      <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                        {attempt.stage}
                      </span>
                      <span className="truncate font-mono text-[0.625rem] text-muted-foreground">
                        {attempt.session_id}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                        <Icon name="timer" className="size-3.5 text-muted-foreground" />
                        <span>{formatDurationSeconds(durationSeconds)}</span>
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[0.6875rem] font-medium',
                          stateMeta.className,
                        )}
                      >
                        <span className={cn('size-1.5 rounded-full', stateMeta.dotClassName)} />
                        <span>{stateMeta.label}</span>
                      </span>
                    </div>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground">
                    <span>开始: {formatTimestampCompact(attempt.started_at)}</span>
                    {attempt.finished_at ? (
                      <span>结束: {formatTimestampCompact(attempt.finished_at)}</span>
                    ) : null}
                  </div>

                  {attempt.error_summary ? (
                    <div className="mt-1.5 rounded border border-destructive/30 bg-destructive/10 px-2 py-1 text-[0.6875rem] text-destructive">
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
