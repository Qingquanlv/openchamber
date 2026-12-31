import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import { Input } from '@/components/ui/input';
import type { RetroDecisionError } from '@/hooks/appStudioRetroDecision';
import type {
  RetroCandidate,
  RetroFrictionPattern,
  RetroHotspot,
  RetroRecord,
} from '@/hooks/useAppStudioRunInsights';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { formatDurationSeconds, formatTimestampCompact, RETRO_LAYERS, RETRO_STATE_META } from './insightsModel';

interface RetroLedgerViewProps {
  targetDirectory: string;
  requirements: ReadonlyMap<string, string>;
  items: RetroCandidate[];
  record: RetroRecord | null;
  patterns: RetroFrictionPattern[];
  hotspots: RetroHotspot[];
  readOnly: boolean;
  olderArchive: boolean;
  pendingById: Map<string, boolean>;
  decisionErrorById: Map<string, RetroDecisionError>;
  onOverview: () => void;
  onDecide: (candidateId: string, action: 'apply' | 'reject', note?: string) => Promise<boolean>;
}

function displayText(value?: string) {
  const text = value?.trim();
  return text && !/[\\/\r\n]|ImprovementLedgerV1|\b(?:SUT|L[12]|Retro)\b/i.test(text) ? text : '';
}

const observationLabels = new Map<string, I18nKey>([
  ['l0.environment', 'studio.suggestions.environment'],
  ['l1.adapter', 'studio.suggestions.adapter'],
  ['l2.spec-reconfirm', 'studio.suggestions.spec'],
  ['l3.product', 'studio.suggestions.product'],
  ['analysis-retry', 'studio.suggestions.retryAnalysis'],
  ['analysis-escalation', 'studio.suggestions.escalation'],
  ['review-blocked', 'studio.suggestions.reviewBlocked'],
  ['repeated-implementation', 'studio.suggestions.repeatedBuild'],
  ['ignition-blocked', 'studio.suggestions.ignitionBlocked'],
]);

function observationName(key: string, t: ReturnType<typeof useI18n>['t']) {
  const label = observationLabels.get(key);
  if (label) return t(label);
  if (key.startsWith('attempt-failed:')) {
    return t('studio.suggestions.attemptFailed', { role: displayText(key.slice('attempt-failed:'.length)) });
  }
  return displayText(key).replaceAll('_', ' ').replaceAll('.', ' · ') || t('studio.insights.suggestions');
}

function Artifact({ path, directory }: { path: string; directory: string }) {
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  if (!/^(knowledge|qa)\//.test(path) || /\\|\.worktrees|(?:^|\/)\.\.(?:\/|$)/.test(path)) return null;
  return (
    <Button
      size="sm" variant="ghost" dir="ltr" className="max-w-full"
      onClick={() => openCodeDrawer({ mode: 'file', filePath: path, targetDirectory: directory })}
    >
      <Icon name="file-code" className="size-3.5 shrink-0" />
      <span className="truncate">{path}</span>
    </Button>
  );
}

function Suggestion({
  item, targetDirectory, requirements, record, readOnly, pendingById, decisionErrorById, onDecide,
}: Pick<RetroLedgerViewProps, 'requirements' | 'targetDirectory' | 'record' | 'readOnly' | 'pendingById' | 'decisionErrorById' | 'onDecide'> & {
  item: RetroCandidate;
}) {
  const { t } = useI18n();
  const [choice, setChoice] = React.useState<'apply' | 'reject' | null>(null);
  const [note, setNote] = React.useState('');
  const error = decisionErrorById.get(item.id);
  const pending = pendingById.get(item.id);
  const locked = readOnly || error === 'denied' || pending || item.layer !== item.event.layer || !item.id.trim();
  const state = RETRO_STATE_META.get(item.state);
  const source = item.proposed_at_run_id.match(/^([\w.-]+)@[^@\s]+$/)?.[1];
  const current = source && record?.slice_id === source && record.episodic?.run_id === item.proposed_at_run_id;
  const origin = source && displayText(requirements.get(source));
  const summary = displayText(item.summary);
  const title = displayText(item.title) || summary || observationName(item.event.key, t);
  const moduleId = item.event.module !== 'project' && /^[a-zA-Z0-9_.:-]{1,150}$/.test(item.event.module)
    ? displayText(item.event.module) : '';
  const decisionNote = displayText(item.note);
  const status = {
    proposed: t('studio.quality.pending'),
    applied_observing: t('studio.suggestions.observing'),
    verified_keep: t('studio.suggestions.kept'),
    ineffective: t('studio.suggestions.ineffective'),
    rolled_back: t('studio.suggestions.rolledBack'),
    rejected: t('studio.quality.dismissed'),
    superseded: t('studio.suggestions.replaced'),
    reported: t('studio.flow.recorded'),
  };
  const impact = {
    sut_knowledge: t('studio.suggestions.knowledgeEffect'),
    agent_skill: t('studio.suggestions.draftEffect'),
    platform_engine: t('studio.suggestions.issueEffect'),
  };
  const action = {
    sut_knowledge: t('studio.suggestions.saveKnowledge'),
    agent_skill: t('studio.suggestions.createDraft'),
    platform_engine: t('studio.suggestions.logIssue'),
  };
  return (
    <article data-retro-card={item.id} data-retro-state={item.state} className="oc-tile space-y-2 rounded-xl p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 dir="auto" className="min-w-0 font-medium">{title}</h4>
        <span className={cn('rounded-full px-2 py-0.5 typography-meta', state?.className)}>
          {status[item.state]}
        </span>
      </div>
      <div className="typography-meta text-muted-foreground">
        {current ? t('studio.flow.retro') : t('studio.quality.project')}
        {!current && origin && <> · <bdi>{origin}</bdi></>}
        {moduleId && <> · <bdi>{moduleId}</bdi></>}
        {item.applied_at && Number.isFinite(Date.parse(item.applied_at)) && <> · {formatTimestampCompact(item.applied_at)}</>}
        {item.state === 'applied_observing' && <> · {item.observed_slice_ids.length}/{item.observe_runs}</>}
      </div>
      {summary && summary !== title && <p dir="auto" className="oc-ui-start-align">{summary}</p>}
      {decisionNote && <p dir="auto" className="oc-ui-start-align">{decisionNote}</p>}
      {item.artifact && <Artifact path={item.artifact.path} directory={targetDirectory} />}
      {item.expected_delta && (
        <div className="flex flex-wrap items-center gap-2 typography-meta">
          {t('studio.quality.expected')}
          {Object.entries(item.expected_delta).map(([metric, change]) => (
            <span
              key={metric} dir="ltr" data-retro-delta-metric={metric}
              className={cn('tabular-nums', change > 0 && 'text-[var(--status-success-text)]', change < 0 && 'text-[var(--status-error-text)]')}
            >
              {displayText(metric)} {change > 0 ? '+' : ''}{Math.round(change * 1000) / 10}%
            </span>
          ))}
        </div>
      )}
      {item.baseline_regressions.length > 0 && (
        <p className="typography-meta text-[var(--status-warning-text)]">
          {t('studio.workflow.baseline')} · {t('studio.quality.warnings')} ({item.baseline_regressions.length})
        </p>
      )}
      {error && (
        <p role="alert" data-retro-error={item.id} className="rounded-lg bg-[var(--status-error-background)] p-2 text-[var(--status-error-text)]">
          {t(`studio.suggestions.${error}`)}
        </p>
      )}
      {item.state === 'proposed' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline" data-retro-reject={item.id} disabled={locked} className="pointer-coarse:min-h-9"
              aria-pressed={choice === 'reject'} onClick={() => setChoice(choice === 'reject' ? null : 'reject')}
            >
              {t('chat.questionCard.dismiss')}
            </Button>
            <Button
              data-retro-apply={item.id} disabled={locked} className="max-w-full whitespace-normal pointer-coarse:min-h-9"
              aria-pressed={choice === 'apply'} onClick={() => setChoice(choice === 'apply' ? null : 'apply')}
            >
              {action[item.layer]}
            </Button>
            {locked && !pending && <span className="text-muted-foreground">{t('studio.flow.readOnly')}</span>}
          </div>
          {choice && (
            <div className="space-y-2 pt-1">
              <p>{choice === 'apply' ? impact[item.layer] : t('studio.suggestions.cooldown')}</p>
              <div className="flex flex-wrap gap-2">
                <Input
                  value={note} disabled={locked} maxLength={4096}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder={t('chat.workflow.question.note')} aria-label={t('chat.workflow.question.note')}
                  className="basis-full pointer-coarse:min-h-9 @lg/insights:flex-1"
                />
                <Button
                  variant="ghost" data-retro-cancel={item.id} disabled={pending} className="pointer-coarse:min-h-9"
                  onClick={() => setChoice(null)}
                >
                  {t('filesView.dialog.cancel')}
                </Button>
                <Button
                  data-retro-confirm={item.id} disabled={locked} className="pointer-coarse:min-h-9"
                  onClick={() => void onDecide(item.id, choice, note)}
                >
                  {pending && <Icon name="loader-4" className="size-3.5 animate-spin" />}
                  {choice === 'apply' ? t('studio.suggestions.confirmWrite') : t('studio.suggestions.confirmDismiss')}
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </article>
  );
}

export function RetroLedgerView({
  items, record, patterns, hotspots, onOverview, olderArchive, ...actions
}: RetroLedgerViewProps) {
  const { t } = useI18n();
  const layers = {
    sut_knowledge: t('studio.suggestions.knowledge'),
    agent_skill: t('studio.suggestions.draft'),
    platform_engine: t('studio.suggestions.issue'),
  };
  return (
    <div
      data-retro-ledger-view="true"
      className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto p-4 typography-ui-label text-foreground [overflow-wrap:anywhere]"
    >
      {!record && !items.length ? (
        <div data-retro-empty className="oc-tile flex flex-col items-center gap-3 rounded-xl p-6 text-center">
          <p>{t('studio.suggestions.empty')}</p>
          <Button variant="outline" onClick={onOverview}>{t('studio.insights.overview')}</Button>
        </div>
      ) : (
        <>
          {record ? (
            <section data-retro-observation-summary="true" className="space-y-2">
              <h3 className="font-semibold">{t('studio.flow.retro')}</h3>
              <div className="flex flex-wrap items-center gap-2 typography-meta text-muted-foreground">
                {Number.isFinite(Date.parse(record.summary.verified_at)) && formatTimestampCompact(record.summary.verified_at)}
                {Object.entries(record.summary.stage_attempts).map(([stage, count]) => (
                  <span key={stage}>
                    {displayText(stage)} × {count}
                    {typeof record.summary.stage_seconds[stage] === 'number' && <> · {formatDurationSeconds(record.summary.stage_seconds[stage])}</>}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-1">
                {[...record.knowledge_paths, ...record.baseline_paths].map((path) => (
                  <Artifact key={path} path={path} directory={actions.targetDirectory} />
                ))}
              </div>
            </section>
          ) : <p className="text-muted-foreground">{t('studio.flow.noRetro')}</p>}
          <section className="space-y-4">
            <h2 className="font-semibold">{t('studio.suggestions.title')}</h2>
            {olderArchive && items.some((item) => item.state === 'proposed') && (
              <p className="text-muted-foreground">{t('studio.suggestions.archiveMismatch')}</p>
            )}
            {!items.length && <p className="text-muted-foreground">{t('studio.suggestions.none')}</p>}
            {RETRO_LAYERS.map(({ id }) => {
              const candidates = items.filter((item) => item.layer === id);
              if (!candidates.length) return null;
              return (
                <section key={id} data-retro-layer={id} className="space-y-2">
                  <h3 className="text-muted-foreground">{layers[id]}</h3>
                  {candidates.map((item) => <Suggestion key={item.id + ':' + item.fingerprint} item={item} record={record} {...actions} />)}
                </section>
              );
            })}
          </section>
          {(patterns.length > 0 || hotspots.length > 0) && (
            <details className="space-y-2 typography-meta">
              <DisclosureSummary className="text-muted-foreground">{t('studio.suggestions.observations')}</DisclosureSummary>
              {patterns.map((pattern) => (
                <p key={pattern.fingerprint} data-retro-pattern={pattern.fingerprint}>
                  {observationName(pattern.event.key, t)} · {pattern.distinct_slices.length}/2 · {t('studio.workflow.runs')} {pattern.occurrences}
                </p>
              ))}
              {hotspots.map((hotspot) => (
                <p key={hotspot.module}>{displayText(hotspot.module)} · {hotspot.distinct_slices.length}</p>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}
