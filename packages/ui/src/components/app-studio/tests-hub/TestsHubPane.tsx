import { HostedDesktop } from '../host/HostedDesktop';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  filterUnifiedTestItems,
  useUnifiedTestsHub,
  type TestCategoryTab,
  type TestOutcomeFilter,
} from '@/hooks/useAppStudioTestsHub';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { TestsHubDetailPanel } from './TestsHubDetailPanel';
import {
  getFamilyBadgeStyle,
  getOutcomeBadgeStyle,
  TEST_CATEGORY_TABS,
} from './testsHubBadges';

interface TestsHubPaneProps {
  onOpenReport?: () => void;
  targetDirectory: string;
  sliceId: string | null;
}

export const TestsHubPane: React.FC<TestsHubPaneProps> = ({
  targetDirectory,
  sliceId,
  onOpenReport,
}) => {
  const { t } = useI18n();
  const desktop = React.useContext(HostedDesktop);
  const scopeDescriptionId = React.useId();
  const [activeFamily, setActiveFamily] = React.useState<TestCategoryTab>('all');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [outcomeFilter, setOutcomeFilter] = React.useState<TestOutcomeFilter>('all');
  const [selectedItemId, setSelectedItemId] = React.useState<string | null>(null);

  const {
    loadStatus,
    loadError,
    data,
    items,
    runState,
    refresh,
    startBatchRun,
    startSingleRun,
    stopActiveRun,
  } = useUnifiedTestsHub({
    enabled: true,
    targetDirectory,
    sliceId,
  });

  const error = runState.error ?? loadError;
  const filteredItems = React.useMemo(
    () =>
      filterUnifiedTestItems(items, {
        family: activeFamily,
        outcome: outcomeFilter,
        query: searchQuery,
      }),
    [activeFamily, items, outcomeFilter, searchQuery],
  );

  const selectedItem = React.useMemo(
    () => (selectedItemId ? items.find((item) => item.id === selectedItemId) ?? null : null),
    [items, selectedItemId],
  );

  const countForCategory = (tabId: TestCategoryTab) => {
    if (!data) return '—';
    if (tabId === 'all') return data.total_count;
    return data.counts_by_family[tabId] ?? 0;
  };

  const isRunActive = runState.status === 'running';
  const statusLabels = {
    idle: '',
    running: runState.isStopping ? t('studio.diagnostics.stopping') : t('studio.quality.running'),
    stopped: t('studio.diagnostics.stopped'),
    stop_unconfirmed: t('studio.diagnostics.stopUnconfirmed'),
    completed: t('studio.diagnostics.completed'),
    failed: t('studio.quality.failed'),
    incomplete: t('studio.flow.missing'),
  };
  const batchTargetCount =
    activeFamily === 'all'
      ? items.length
      : items.filter((item) => item.family === activeFamily).length;
  const count = countForCategory(activeFamily);
  const batchLabel = t(activeFamily === 'all' ? 'studio.desktop.all' : 'studio.desktop.category')
    + (data ? ` (${count})` : '');
  const canRunBatch = batchTargetCount > 0 && loadStatus !== 'loading';
  const detailOpen = selectedItem !== null;

  return (
    <div
      data-tests-hub-pane="true"
      className="@container/tests flex h-full min-h-0 min-w-0 w-full flex-col overflow-hidden bg-background"
    >
      <div className="shrink-0 overflow-x-auto border-b border-edge-muted bg-background px-3 py-1.5">
        <div
          role="tablist"
          aria-label="测试分类切换"
          data-tests-category-tabs="true"
          className="inline-flex flex-nowrap items-center gap-0.5 oc-recessed rounded-lg p-0.5"
        >
          {TEST_CATEGORY_TABS.map((tab) => {
            const active = activeFamily === tab.id;
            const count = countForCategory(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-tests-family-tab={tab.id}
                onClick={() => setActiveFamily(tab.id)}
                className={cn(
                  'inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors',
                  active
                    ? 'oc-raised text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span>{tab.label}</span>
                {' '}
                <span
                  className={cn(
                    'rounded px-1 py-0.5 font-mono typography-micro tabular-nums',
                    active
                      ? 'bg-muted/70 text-foreground'
                      : 'text-muted-foreground',
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
        {desktop && (
          <div className="ds-inventory">
            <strong>{data ? `${t('studio.desktop.inventory', { count: data.total_count })} · ${t('studio.desktop.exploratory', { count: data.counts_by_family.exploratory ?? 0 })}` : t('studio.insights.testCases')}</strong>
            <span>{t('studio.desktop.scope')}</span>
            {onOpenReport && <Button variant="ghost" size="sm" onClick={onOpenReport}>{t('studio.quality.report')}</Button>}
          </div>
        )}
      </div>

      <div className="shrink-0 px-3 pt-2 text-xs text-muted-foreground">
        <span className="text-foreground">{t('studio.diagnostics.notice')}</span>{' '}
        <span id={scopeDescriptionId}>{t('studio.diagnostics.scope')}</span>
      </div>

      <div
        data-tests-toolbar="true"
        className="flex shrink-0 flex-wrap items-center gap-2 border-b border-edge-muted bg-background px-3 py-2"
      >
        <div className="relative flex min-w-0 flex-[1_1_9rem] items-center">
          <Icon
            name="search"
            className="pointer-events-none absolute inset-s-2.5 size-3.5 text-muted-foreground"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="搜索测试"
            aria-label="搜索测试"
            data-tests-search="true"
            className="h-7 w-full min-w-0 rounded-md border border-border/80 bg-background ps-8 pe-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <select
          aria-label="结果筛选"
          data-tests-outcome-filter="true"
          value={outcomeFilter}
          onChange={(event) => {
            const val = event.target.value;
            if (val === 'all' || val === 'passed' || val === 'failed' || val === 'unrecorded') {
              setOutcomeFilter(val);
            }
          }}
          className="h-7 shrink-0 rounded-md border border-border/80 bg-background px-2 text-xs text-foreground"
        >
          <option value="all">全部结果</option>
          <option value="passed">通过</option>
          <option value="failed">失败</option>
          <option value="unrecorded">未执行</option>
        </select>

        {isRunActive ? (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            data-tests-stop-batch="true"
            aria-label={t('studio.diagnostics.stop')}
            disabled={runState.isStopping}
            onClick={() => void stopActiveRun()}
            className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
          >
            <Icon name="stop" className="size-3.5 shrink-0" />
            <span>停止</span>
          </Button>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-tests-run-batch="true"
            aria-label={desktop ? batchLabel : '运行当前分类测试'}
            aria-describedby={scopeDescriptionId}
            disabled={!canRunBatch}
            onClick={() => void startBatchRun(activeFamily)}
            className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
          >
            <Icon name="play" className="size-3.5 shrink-0 text-muted-foreground" />
            <span>{desktop ? batchLabel : '运行'}</span>
          </Button>
        )}

        <Button
          type="button"
          size="icon"
          variant="ghost"
          data-tests-refresh="true"
          aria-label="刷新测试列表"
          disabled={isRunActive}
          onClick={refresh}
          className="h-7 w-7 shrink-0"
        >
          <Icon
            name={loadStatus === 'loading' ? 'loader-4' : 'refresh'}
            className={cn('size-3.5', loadStatus === 'loading' && 'animate-spin')}
          />
        </Button>
      </div>

      {runState.status !== 'idle' ? (
        <div
          role="status"
          data-tests-run-banner="true"
          className={cn(
            'flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 text-xs',
            runState.status === 'stop_unconfirmed'
              ? 'bg-[var(--status-warning-background)] text-[var(--status-warning-text)]'
              : 'bg-muted/30 text-foreground',
          )}
        >
          <span>{statusLabels[runState.status]}</span>
          {runState.runId ? <bdi dir="ltr" className="break-all font-mono">{runState.runId}</bdi> : null}
          {isRunActive ? (
            <span dir="ltr" className="ms-auto font-mono tabular-nums">
              {runState.passed + runState.failed} / {runState.total}
            </span>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          data-tests-error-banner="true"
          className="m-3 mb-0 flex shrink-0 items-center gap-2 rounded-lg bg-[color-mix(in_srgb,var(--status-error)_9%,transparent)] p-2.5 text-xs text-[var(--status-error-text)]"
        >
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span>{error.kind === 'runnerExit'
            ? t('studio.diagnostics.runnerExit', { exitCode: error.exitCode })
            : t(`studio.diagnostics.${error.kind}`)}</span>
        </div>
      ) : null}

      <div
        data-tests-split={detailOpen ? 'open' : 'closed'}
        className={cn(
          'grid min-h-0 min-w-0 flex-1 overflow-hidden',
          detailOpen ? 'grid-cols-1 @[580px]/tests:grid-cols-2' : 'grid-cols-1',
        )}
      >
        <div
          data-tests-list-pane="true"
          className={cn(
            '@container/test-list min-h-0 min-w-0 overflow-y-auto p-2',
            detailOpen && 'hidden @[580px]/tests:block @[580px]/tests:border-e @[580px]/tests:border-edge-muted',
          )}
        >
          {loadStatus === 'loading' && items.length === 0 ? (
            <div className="flex h-full items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>正在加载测试清单...</span>
            </div>
          ) : loadError && items.length === 0 ? null : filteredItems.length === 0 ? (
            <div
              data-tests-empty="true"
              className="flex h-full flex-col items-center justify-center gap-1.5 py-10 text-center text-xs text-muted-foreground"
            >
              <Icon name="flask" className="size-6 text-muted-foreground/60" />
              <span>{items.length === 0 ? '当前工作区暂无可执行测试。' : '没有符合筛选条件的测试。'}</span>
            </div>
          ) : (
            <div role="list" aria-label="测试列表" className="flex flex-col gap-0.5">
              {filteredItems.map((item) => {
                const selected = selectedItem?.id === item.id;
                const outcomeBadge = getOutcomeBadgeStyle(item.effectiveOutcome);
                const familyBadge = getFamilyBadgeStyle(item.family);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="listitem"
                    title={item.title}
                    data-test-row={item.id}
                    data-test-family={item.family}
                    data-test-outcome={item.effectiveOutcome}
                    aria-pressed={selected}
                    onClick={() => setSelectedItemId(item.id)}
                    className={cn(
                      'flex w-full flex-col items-start gap-1.5 rounded-lg px-3 py-2.5 text-start transition-colors @[460px]/test-list:flex-row @[460px]/test-list:items-center @[460px]/test-list:gap-3',
                      selected
                        ? 'bg-interactive-selection text-foreground'
                        : 'hover:bg-interactive-hover',
                    )}
                  >
                    <div className="w-full min-w-0 @[460px]/test-list:flex-1">
                      <div className="truncate typography-ui-label font-medium text-foreground">
                        {item.title}
                      </div>
                      <div className="mt-0.5 truncate font-mono typography-micro text-muted-foreground">
                        {`${item.id} · ${item.source_path}`}
                      </div>
                    </div>

                    <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">
                      {item.promoted ? (
                        <span className="shrink-0 whitespace-nowrap rounded-md bg-muted/60 px-2 py-0.5 typography-micro font-medium text-muted-foreground">
                          已晋升
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 typography-micro font-medium',
                          familyBadge.className,
                        )}
                      >
                        {familyBadge.label}
                      </span>
                      <span
                        data-test-outcome-badge={item.effectiveOutcome}
                        className={cn(
                          'inline-flex min-w-[4.25rem] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 typography-micro font-medium',
                          outcomeBadge.className,
                        )}
                      >
                        {item.effectiveOutcome === 'running' ? (
                          <Icon name="loader-4" className="size-2.5 animate-spin" />
                        ) : (
                          <span className={cn('size-1.5 rounded-full', outcomeBadge.dotClassName)} />
                        )}
                        <span>{outcomeBadge.label}</span>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {selectedItem ? (
          <TestsHubDetailPanel
            item={selectedItem}
            onOpenReport={onOpenReport}
            outsideFilter={!filteredItems.includes(selectedItem)}
            targetDirectory={targetDirectory}
            sliceId={sliceId}
            runState={runState}
            onStartSingleRun={(targetItem) => void startSingleRun(targetItem)}
            onStopActiveRun={() => void stopActiveRun()}
            onClose={() => setSelectedItemId(null)}
          />
        ) : null}
      </div>
    </div>
  );
};
