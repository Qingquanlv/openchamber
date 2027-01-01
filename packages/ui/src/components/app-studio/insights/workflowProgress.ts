import type { RunAttemptSummary, WorkflowStepView } from '@/hooks/useAppStudioRunInsights';
import { useI18n } from '@/lib/i18n';

export function currentWorkflowStep(steps: WorkflowStepView[]) {
  const latestFirst = [...steps].reverse();
  const active = latestFirst.find((step) => step.status === 'running')
    ?? latestFirst.find((step) => step.status === 'failed' || step.status === 'blocked')
    ?? latestFirst.find((step) => step.status === 'waiting');
  if (active) return active;
  const last = latestFirst.find((step) => step.status === 'passed');
  return steps.find((step) => step.status === 'stale')
    ?? steps.find((step) => step.status === 'pending' && (!last || step.step_number > last.step_number))
    ?? last;
}

export function stepReason(attempts: RunAttemptSummary[], step: WorkflowStepView) {
  if (!['blocked', 'failed', 'waiting', 'stale', 'pending'].includes(step.status)) return '';
  const attempt = step.latest_session_id && step.status === 'failed'
    ? [...attempts].reverse().find((entry) => entry.stage === step.stage && entry.session_id === step.latest_session_id)
    : null;
  return step.error_summary?.trim() || attempt?.error_summary?.trim() || step.summary.trim();
}

export function useWorkflowLabels() {
  const { t, locale } = useI18n();
  const labels = {
    failed: t('studio.quality.failed'), blocked: t('chat.goal.status.blocked'),
    running: t('studio.quality.running'), passed: t('studio.quality.passed'),
    pending: t('studio.quality.pending'), skipped: t('studio.quality.skipped'),
    stale: t('studio.workflow.stale'), waiting: t('studio.workflow.waiting'),
  };
  function stageLabel(step: WorkflowStepView) {
    return (locale.startsWith('zh') ? step.label_zh : step.label_en) || step.label_en || step.label_zh || step.stage;
  }
  return { labels, stageLabel };
}
