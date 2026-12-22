import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  filterUnifiedTestItems,
  useUnifiedTestsHub,
  type TestCategoryTab,
  type TestOutcomeFilter,
} from '@/hooks/useAppStudioTestsHub';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { TestsHubDetailPanel } from './TestsHubDetailPanel';
import {
  getFamilyBadgeStyle,
  getOutcomeBadgeStyle,
  TEST_CATEGORY_TABS,
} from './testsHubBadges';

interface TestsHubContentProps {
  targetDirectory: string;
  sliceId: string | null;
}

const TestsHubContent: React.FC<TestsHubContentProps> = ({
  targetDirectory,
  sliceId,
}) => {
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

  const countForCategory = (tabId: TestCategoryTab): number => {
    if (!data) return 0;
    if (tabId === 'all') return data.total_count;
    return data.counts_by_family[tabId] ?? 0;
  };

  const isRunActive = runState.status === 'running';
  const batchTargetCount =
    activeFamily === 'all'
      ? items.length
      : items.filter((item) => item.family === activeFamily).length;
  const canRunBatch = batchTargetCount > 0 && loadStatus !== 'loading';
  const detailOpen = selectedItem !== null;

  return (
    <div
      data-tests-hub-pane="true"
      className="@container/tests flex h-full min-h-0 min-w-0 w-full flex-col overflow-hidden bg-background"
    >
      <div className="shrink-0 overflow-x-auto border-b border-border/60 bg-background px-3 py-1.5">
        <div
          role="tablist"
          aria-label="测试分类切换"
          data-tests-category-tabs="true"
          className="inline-flex flex-nowrap items-center gap-0.5 rounded-lg bg-muted/50 p-0.5"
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
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span>{tab.label}</span>
                {' '}
                <span
                  className={cn(
                    'rounded px-1 py-0.5 font-mono text-[0.625rem] tabular-nums',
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
      </div>

      <div
        data-tests-toolbar="true"
        className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 bg-background px-3 py-2"
      >
        <div className="relative flex min-w-[12rem] flex-1 items-center">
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
            aria-label="停止测试运行"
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
            aria-label="运行当前分类测试"
            disabled={!canRunBatch}
            onClick={() => void startBatchRun(activeFamily)}
            className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
          >
            <Icon name="play" className="size-3.5 shrink-0 text-muted-foreground" />
            <span>运行</span>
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

      {isRunActive ? (
        <div
          data-tests-run-banner="true"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-1.5 text-xs text-foreground"
        >
          <div className="flex items-center gap-2">
            <Icon name="loader-4" className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
            <span>
              {runState.isStopping ? '正在停止测试运行...' : '正在执行测试...'}
            </span>
          </div>
          <span className="font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
            {runState.passed + runState.failed} / {runState.total}
          </span>
        </div>
      ) : null}

      {loadError || runState.error ? (
        <div
          role="alert"
          data-tests-error-banner="true"
          className="m-3 mb-0 flex shrink-0 items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive"
        >
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span>{runState.error ?? loadError}</span>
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
            'min-h-0 min-w-0 overflow-y-auto p-3',
            detailOpen && 'hidden @[580px]/tests:block @[580px]/tests:border-e @[580px]/tests:border-border/80',
          )}
        >
          {loadStatus === 'loading' && items.length === 0 ? (
            <div className="flex h-full items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>正在加载测试清单...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div
              data-tests-empty="true"
              className="flex h-full flex-col items-center justify-center gap-1.5 py-10 text-center text-xs text-muted-foreground"
            >
              <Icon name="flask" className="size-6 text-muted-foreground/60" />
              <span>{items.length === 0 ? '当前工作区暂无可执行测试。' : '没有符合筛选条件的测试。'}</span>
            </div>
          ) : (
            <div role="list" aria-label="测试列表" className="flex flex-col gap-1.5">
              {filteredItems.map((item) => {
                const selected = selectedItem?.id === item.id;
                const outcomeBadge = getOutcomeBadgeStyle(item.effectiveOutcome);
                const familyBadge = getFamilyBadgeStyle(item.family);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="listitem"
                    data-test-row={item.id}
                    data-test-family={item.family}
                    data-test-outcome={item.effectiveOutcome}
                    aria-pressed={selected}
                    onClick={() => setSelectedItemId(item.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-start transition-colors',
                      selected
                        ? 'border-border bg-interactive-selection text-foreground'
                        : 'border-border/60 bg-background hover:bg-interactive-hover/60',
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-medium text-foreground">
                        {item.title}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[0.6875rem] text-muted-foreground">
                        {`${item.id} · ${item.source_path}`}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.promoted ? (
                        <span className="shrink-0 whitespace-nowrap rounded-md bg-muted/60 px-2 py-0.5 text-[0.625rem] font-medium text-muted-foreground">
                          已晋升
                        </span>
                      ) : null}
                      <span
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[0.625rem] font-medium',
                          familyBadge.className,
                        )}
                      >
                        {familyBadge.label}
                      </span>
                      <span
                        data-test-outcome-badge={item.effectiveOutcome}
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-[0.625rem] font-medium',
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

export const TestsHubPane: React.FC = () => {
  const activeTargetDirectory = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const normalizedTargetDirectory = activeTargetDirectory
    ? normalizeStudioDirectory(activeTargetDirectory) || activeTargetDirectory
    : null;

  if (!normalizedTargetDirectory) {
    return (
      <div
        data-tests-hub-pane="true"
        className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground"
      >
        <Icon name="flask" className="size-7 text-muted-foreground/50" />
        <p className="text-xs">请先在左侧选择项目或需求工作区以加载接口与验证视图。</p>
      </div>
    );
  }

  const scopeKey = `${normalizedTargetDirectory}::${activeSliceId ?? ''}`;
  return (
    <TestsHubContent
      key={scopeKey}
      targetDirectory={normalizedTargetDirectory}
      sliceId={activeSliceId}
    />
  );
};
