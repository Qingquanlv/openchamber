import { HostedDesktop } from '../host/HostedDesktop';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { ParsedRunInsights, WorkflowStepStatus } from '@/hooks/useAppStudioRunInsights';
import type { RequirementSliceItemV1 } from '@/lib/app-studio/apiSchemas';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { statusFill, statusText, type BadgeTone } from '../studioStatus';
import type { InsightsSectionId } from './insightsModel';
import { focusGroup, groupRun } from './runOverview';
import { useWorkflowLabels } from './workflowProgress';

interface OverviewProps {
  data: ParsedRunInsights;
  requirement?: RequirementSliceItemV1;
  buildChecks: Readonly<Record<string, string>>;
  deepChecks: Readonly<Record<string, string>>;
  repairing: boolean;
  building: boolean;
  checking: boolean;
  interrupted?: 'build' | 'deep';
  archived: boolean;
  archiveStatus?: 'failed' | 'running';
  stale: boolean;
  incomplete: boolean;
  readOnly: boolean;
  onOpen: (id: InsightsSectionId) => void;
  onRefresh: () => void;
  details: React.ReactNode;
}

type State = WorkflowStepStatus | 'missing' | 'notRun' | 'handoff' | 'lock' | 'review' | 'awaiting' | 'confirmation' | 'decisions';
type Row = { title: string; state: State };

function tone(state: State): BadgeTone {
  if (state === 'passed') return 'success';
  if (state === 'running') return 'info';
  if (state === 'failed' || state === 'blocked') return 'error';
  if (['waiting', 'handoff', 'lock', 'review', 'confirmation', 'decisions', 'stale'].includes(state)) return 'warning';
  return 'neutral';
}

function checkState(result?: string): State {
  switch (result) {
    case 'passed': case 'failed': case 'skipped': case 'blocked':
    case 'running': case 'pending': case 'waiting': case 'stale':
      return result;
    case 'not_executed': return 'notRun';
    default: return 'missing';
  }
}

function qualityState(props: OverviewProps, stage?: WorkflowStepStatus): State {
  const { data, requirement, checking, building, stale, incomplete, interrupted } = props;
  const { qualityReport: report, qualityReportSummary: summary } = data;
  if (interrupted || incomplete) return 'review';
  if (checking || building || data.workflowSteps.some((step) => step.status === 'running' && step.stage !== 'evolve' && step.stage !== 'quality-report')) return 'awaiting';
  if (stale && (report || summary)) return 'stale';
  if (stage === 'running') return 'running';
  if (!report || !summary) {
    if (stage === 'failed' || stage === 'blocked') return 'blocked';
    return report || stage === 'passed' || requirement?.deep_acceptance_passed ? 'review' : 'awaiting';
  }
  if (summary.awaiting_decision) return 'decisions';
  if (summary.closure_state === 'repair_required') return 'awaiting';
  if (report.release_recommendation === 'block' || summary.closure_state === 'blocked' ||
      !summary.mandatory_passed || stage === 'blocked' || stage === 'failed') return 'blocked';
  if (!summary.sealed || data.workflowSteps.some((step) => step.stage === 'verify' &&
    (step.status === 'failed' || step.status === 'blocked'))) return 'review';
  if (report.release_recommendation === 'conditional' && !summary.approved) return 'confirmation';
  if (!requirement?.deep_acceptance_passed || requirement.delivery_gate === 'blocked' ||
    requirement.delivery_gate === 'approval' || summary.failed_tests > 0) return 'review';
  return 'passed';
}

function useRunGroups(props: OverviewProps) {
  const { data, buildChecks, deepChecks, repairing, building, checking, requirement } = props;
  const { t } = useI18n();
  const stages = new Map([
    ['clarify', t('studio.flow.clarify')], ['ignite', t('studio.flow.ignite')],
    ['skeleton', t('studio.flow.skeleton')], ['spec', t('studio.flow.spec')],
    ['repro', t('studio.flow.reproduce')], ['pin', t('studio.flow.rules')],
    ['spec-review', t('studio.flow.audit')], ['verify', t('studio.flow.verify')],
    ['issue-analysis', t('studio.flow.analysis')],
    ['implement', repairing ? t('studio.flow.repair') : t('studio.flow.implement')],
  ]);
  const { groups, quality, ending } = groupRun(data.workflowSteps);
  const bug = requirement?.track === 'bugfix' || groups[1].some((step) => step.stage === 'repro');
  const backend = requirement?.scope === 'backend';
  const handoff = data.pendingKind === 'run_explore' && data.hasExploreBrief && !props.interrupted;
  const rows = groups.map((steps, index) => steps.flatMap((step): Row[] => {
    const { stage, status } = step;
    if ((stage === 'skeleton' && (bug || requirement?.scope === 'frontend')) || (bug && stage === 'clarify')) return [];
    const live = index < 3 ? buildChecks[stage] : deepChecks[stage];
    let state: State = live && live !== 'pending' ? checkState(live) : status;
    const title = stages.get(stage) ?? t('studio.flow.review');
    if (stage === 'implement' && repairing && !building) state = 'running';
    if ((stage === 'spec' || stage === 'repro' || stage === 'pin') && state === 'waiting') state = 'lock';
    if (stage === 'exploratory') return [];
    if (stage === 'verify' && checking && !repairing) state = handoff ? 'waiting' : 'running';
    return [{ title, state }];
  }));

  const ready = requirement?.preview_ready && requirement.fast_verify_passed && !requirement.preview_dirty &&
    !building && !Object.values(buildChecks).includes('failed');
  const quick = [
    ['fast_api', t('studio.flow.quick')], ['implementation_check', t('studio.flow.static')],
    ['service_health', t('studio.flow.service')], ['api', 'API'], ['smoke', t('studio.flow.smoke')],
  ];
  for (const [key, title] of quick) {
    if (buildChecks[key]) rows[2].push({ title, state: !building && requirement?.preview_dirty ? 'stale' : checkState(buildChecks[key]) });
  }
  if (ready) rows[2].push({ title: backend ? t('studio.flow.apiReady') : t('studio.workflow.previewReady'), state: 'passed' });
  else if (!quick.some(([key]) => buildChecks[key]) && groups[2].length) {
    rows[2].push({ title: t('studio.flow.quick'), state: requirement?.preview_dirty ? 'stale' : 'missing' });
  }
  if (repairing && !groups[2].length) rows[2].push({ title: t('studio.flow.repair'), state: 'running' });

  const summary = checking || building || props.stale || props.incomplete ? null : data.qualityReportSummary;
  const exploration = groups[3].find((step) => step.stage === 'exploratory');
  const verify = groups[3].find((step) => step.stage === 'verify');
  const formal = [
    ['static', t('studio.flow.static')], ['api', 'API'], ['e2e', t('studio.flow.pages')],
    ['baseline', t('studio.workflow.baseline')], ['fuzz', t('studio.workflow.fuzz')],
    ['performance', t('studio.workflow.performance')],
    ['exploratory', t('studio.workflow.exploratory')],
  ];
  for (const [key, title] of formal) {
    const run = summary?.test_runs.find((item) => item.family === key);
    const family = summary?.families.find((item) => item.family === key);
    const countStatus = family?.failed ? 'failed' : family?.passed ? 'passed' : family?.skipped ? 'skipped' : undefined;
    const result = run?.status === 'failed' || countStatus === 'failed' ? 'failed'
      : deepChecks[key] ?? run?.status ?? countStatus;
    if (!result && (key === 'baseline' || backend && key === 'e2e')) continue;
    let state = checkState(result);
    if (key === 'exploratory') {
      if (handoff) state = 'handoff';
      else if (!result && exploration && !checking) state = exploration.status;
    }
    if (!result && state === 'missing' && !checking && (!verify || verify.status === 'pending')) continue;
    rows[3].push({ title, state });
  }

  if (checking && !repairing && !verify && !handoff && !rows[3].some((row) => row.state === 'running')) {
    rows[3].unshift({ title: t('studio.flow.verification'), state: 'running' });
  }
  const titles = [t('studio.flow.requirements'), bug ? t('studio.flow.reproduction') : t('studio.flow.rules'),
    backend ? t('studio.flow.quick') : t('studio.flow.generation'), t('studio.flow.verification')];
  const priority = ['handoff', 'running', 'failed', 'blocked', 'lock', 'waiting', 'stale', 'pending', 'passed', 'skipped'] as const;
  const sections = rows.map((list, index) => {
    if ((index === 2 && props.interrupted === 'build') || (index === 3 && props.interrupted === 'deep')) {
      return { title: titles[index], list: [], state: 'review', current: undefined } as const;
    }
    const state = priority.find((value) => list.some((row) => row.state === value)) ?? 'missing';
    const current = state === 'passed' ? [...list].reverse().find((row) => row.state === state)
      : list.find((row) => row.state === state);
    if (index === 2 && state === 'passed' && list.some((row) => row.state === 'missing')) {
      return { title: titles[index], list, state: 'missing', current: list.find((row) => row.state === 'missing') } as const;
    }
    return { title: titles[index], list, state, current } as const;
  });
  const focus = repairing ? 2 : checking ? 3 : focusGroup(groups.flatMap((steps, index) => {
    const { state } = sections[index];
    if (!steps.length || state === 'missing') return [];
    const status: WorkflowStepStatus = state === 'lock' || state === 'handoff' || state === 'review' ? 'waiting' : state;
    return [{ ...steps[0], status }];
  }));
  return { sections, focus, quality: qualityState(props, quality[0]?.status), ending: ending[0]?.status };
}

export function RunOverviewView(props: OverviewProps): React.ReactElement {
  const { data, readOnly, onOpen, onRefresh, details, archived, archiveStatus } = props;
  const { t } = useI18n();
  const { labels } = useWorkflowLabels();
  const names = {
    ...labels, pending: t('multirun.overview.status.notStarted'), stale: t('studio.flow.outdated'), review: t('studio.flow.review'), lock: t('studio.flow.lock'),
    handoff: t('studio.flow.handoff'), missing: t('studio.flow.missing'), notRun: t('studio.flow.notRun'),
    confirmation: t('studio.flow.confirmation'), decisions: t('studio.quality.pending'), awaiting: t('studio.flow.awaiting'),
  } satisfies Record<State, string>;
  const { sections, focus, quality, ending } = useRunGroups(props);
  const [selection, setSelection] = React.useState<{ focus: number | null; open: number[] }>();
  const open = selection?.focus === focus ? selection.open : focus === null ? [] : [focus];
  const desktop = React.useContext(HostedDesktop);
  const missingIndex = sections.findIndex(section => section.state === 'missing');
  const missing = sections[missingIndex];
  const missingButton = React.useRef<HTMLButtonElement>(null);
  const log = React.useRef<HTMLDetailsElement>(null);
  const archive = archiveStatus ?? (archived ? 'passed' : ending === 'passed' ? 'review' : ending ?? 'pending');
  const recorded = data.retroRecord && data.retroRecord.slice_id === data.sliceId && data.retroRecord.summary.slice_id === data.sliceId;
  const summary = data.qualityReportSummary;
  const current = focus === null ? null : sections[focus];
  const reportAction = ['decisions', 'confirmation', 'blocked'].includes(quality) && Boolean(data.qualityReport);
  const needsReview = props.interrupted || props.incomplete || quality === 'review' || quality === 'stale';
  let headline: Row = current?.current ?? { title: t('studio.quality.report'), state: quality };
  if (reportAction) headline = { title: t('studio.quality.report'), state: quality };
  if (archive === 'failed' || archive === 'running' || archived) headline = { title: t('studio.flow.archive'), state: archive };
  if (needsReview) headline = { title: t('studio.insights.overview'), state: quality === 'stale' ? 'stale' : 'review' };
  const heroTone = tone(headline.state);
  const waiting = ['waiting', 'lock', 'handoff', 'failed', 'pending'].includes(headline.state);
  const showLog = () => {
    if (!log.current) return;
    log.current.open = true;
    log.current.querySelector('summary')?.focus();
    log.current.scrollIntoView({ block: 'start' });
  };
  const showCounts = summary && summary.collected_tests > 0 && !['review', 'stale', 'awaiting', 'running'].includes(quality);
  const tag = (state: State) => (
    <span className={cn('inline-flex items-center gap-1.5 typography-meta font-medium', statusText[tone(state)])}>
      {state === 'running' ? <Spinner className="size-3" /> : <span className="size-1.5 shrink-0 rounded-full bg-current" />}
      {names[state]}
    </span>
  );

  return (
    <div className="@container/flow min-h-0 flex-1 overflow-y-auto text-foreground [overflow-wrap:anywhere]">
      <div className="mx-auto max-w-5xl space-y-4 p-3 @[680px]/flow:p-5">
        <div data-flow-hero aria-live="polite" className={cn(
          'flex flex-wrap items-center gap-3 rounded-xl p-4', heroTone === 'neutral' ? 'oc-tile' : statusFill[heroTone],
        )}>
          <Icon name={heroTone === 'success' ? 'checkbox-circle' : heroTone === 'error' || heroTone === 'warning' ? 'error-warning' : 'time'}
            className={cn('size-6 shrink-0', statusText[heroTone])} />
          <div className="min-w-0 flex-auto">
            <h2 className="typography-ui-header font-semibold">{headline.title} · <span className={statusText[heroTone]}>{names[headline.state]}</span></h2>
            <p className="mt-1 typography-meta text-muted-foreground">
              {waiting ? t('studio.flow.chat') : current && current.title !== headline.title ? current.title : t('studio.flow.progress')}
            </p>
          </div>
          {needsReview ? <Button size="sm" onClick={onRefresh}>{t('studio.insights.refresh')}</Button>
            : reportAction ? <Button size="sm" onClick={() => onOpen('report')}>{t('studio.quality.report')}</Button>
            : headline.state === 'failed' || headline.state === 'blocked' ? <Button size="sm" onClick={showLog}>{t('studio.workflow.executionLog')}</Button>
            : <Button size="sm" variant="outline" onClick={() => onOpen('tests')}>{t('studio.insights.testCases')}</Button>}
          {desktop && missing && (
            <Button className="ds-missing-step" variant="ghost" size="sm" onClick={() => missingButton.current?.focus()}>
              {t('studio.desktop.missing', {
                step: !open.includes(missingIndex) && missing.current && missing.current.title !== missing.title
                  ? `${missing.title} · ${missing.current.title}` : missing.title,
              })}
            </Button>
          )}
        </div>
        <div className="grid items-start gap-4 @[720px]/flow:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <section className="min-w-0">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="typography-ui-header font-semibold">{t('studio.flow.progress')}</h2>
              <Button size="sm" variant="ghost" onClick={() => setSelection({ focus, open: open.length === 4 ? [] : [0, 1, 2, 3] })}>
                {open.length === 4 ? t('diffView.actions.collapseAll') : t('diffView.actions.expandAll')}
              </Button>
            </div>
            <div className="space-y-2">
              {sections.map(({ title, list, state, current }, index) => {
                const expanded = open.includes(index);
                return (
                  <div key={index} className="oc-tile rounded-xl">
                    <button type="button" className="grid min-h-11 w-full grid-cols-[auto_1fr_auto_auto] items-center gap-2 rounded-xl px-3 py-3 text-start hover:bg-interactive-hover focus-visible:bg-interactive-hover"
                      ref={index === missingIndex ? missingButton : undefined}
                      data-flow-group={index} aria-expanded={expanded}
                      onClick={() => setSelection({ focus, open: expanded ? open.filter((i) => i !== index) : [...open, index] })}>
                      <span className={cn('flex size-7 items-center justify-center rounded-full typography-ui-label font-semibold', statusText[tone(state)],
                        tone(state) === 'neutral' ? 'oc-tile-inset' : statusFill[tone(state)])}>
                        {state === 'passed' ? <Icon name="check" className="size-4" /> : index + 1}
                      </span>
                      <span className="min-w-0">
                        <span className="block typography-ui-label font-medium">{title}</span>
                        {!expanded && current && current.title !== title && <span className="mt-0.5 block typography-meta text-muted-foreground">{current.title}</span>}
                      </span>
                      {tag(state)}
                      <Icon name={expanded ? 'arrow-down-s' : 'arrow-right-s'} className="size-4 text-muted-foreground" />
                    </button>
                    {expanded && (
                      <div className="px-4 pb-3 ps-12 typography-meta">
                        {!list.length && <p className="text-muted-foreground">{state === 'review' ? t('studio.flow.chat') : t('studio.workflow.noRecord')}</p>}
                        {list.map((row, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 py-1.5">
                            <span>{row.title}</span>{tag(row.state)}
                          </div>
                        ))}
                        {index === 1 && <Button size="sm" variant="link" onClick={() => onOpen('tests')}>{t('studio.insights.testCases')}</Button>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
          <div className="min-w-0 space-y-3">
            <section data-flow-quality className="oc-tile space-y-3 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="typography-ui-header font-semibold">{t('studio.quality.report')}</h2>
                {data.qualityReport && readOnly && <span className="typography-meta text-muted-foreground">{t('studio.flow.readOnly')}</span>}
              </div>
              <div className={cn('typography-ui-header font-semibold', statusText[tone(quality)])}>{names[quality]}</div>
              {quality === 'awaiting' && <p className="typography-meta text-muted-foreground">{t('studio.flow.waiting')}</p>}
              {showCounts && (
                <div className="flex flex-wrap gap-2 typography-meta tabular-nums">
                  <span>{labels.passed} <bdi>{summary.passed_tests}/{summary.collected_tests}</bdi></span>
                  <span>{labels.failed} {summary.failed_tests}</span><span>{labels.skipped} {summary.skipped_tests}</span>
                </div>
              )}
              <div className="flex flex-wrap gap-1">
                <Button variant="outline" size="sm" onClick={() => onOpen('report')}>{t('studio.insights.report.results')}</Button>
                <Button variant="ghost" size="sm" onClick={() => onOpen('eval')}>{t('studio.insights.report.metrics')}</Button>
              </div>
            </section>
            <section data-flow-ending className="oc-tile space-y-3 rounded-xl p-4 typography-meta">
              <h2 className="typography-ui-header font-semibold">{t('studio.flow.closing')}</h2>
              <div className="flex items-center justify-between gap-2">{t('studio.flow.archive')}{tag(archive)}</div>
              <div className="flex items-center justify-between gap-2">
                {t('studio.flow.retro')}
                <span className="text-end text-muted-foreground">{recorded ? t('studio.flow.recorded') : t('studio.flow.noRetro')}</span>
              </div>
              <Button variant="outline" size="sm" onClick={() => onOpen('retro')}>{t('studio.insights.suggestions')}</Button>
            </section>
          </div>
        </div>
        <details ref={log} className="group/logs">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg typography-ui-label text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover [&::-webkit-details-marker]:hidden">
            <Icon name="arrow-right-s" className="size-4 group-open/logs:rotate-90 rtl:group-open/logs:-rotate-90" />
            {t('studio.workflow.detailsCount', { count: data.workflowSteps.length })}
          </summary>
          {details}
        </details>
      </div>
    </div>
  );
}
