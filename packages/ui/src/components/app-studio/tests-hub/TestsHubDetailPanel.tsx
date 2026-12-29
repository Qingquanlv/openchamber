import { HostedDesktop } from '../host/HostedDesktop';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  dispatchTestAiFix,
  stripSourceLineSuffix,
  type ResolvedTestItem,
  type TestRunState,
} from '@/hooks/useAppStudioTestsHub';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { getFamilyBadgeStyle, getOutcomeBadgeStyle } from './testsHubBadges';

interface TestsHubDetailPanelProps {
  outsideFilter?: boolean;
  onOpenReport?: () => void;
  item: ResolvedTestItem;
  targetDirectory: string;
  sliceId: string | null;
  runState: TestRunState;
  onStartSingleRun: (item: ResolvedTestItem) => void;
  onStopActiveRun: () => void;
  onClose: () => void;
}

export const TestsHubDetailPanel: React.FC<TestsHubDetailPanelProps> = ({
  item,
  targetDirectory,
  sliceId,
  runState,
  onStartSingleRun,
  onStopActiveRun,
  onClose,
  onOpenReport,
  outsideFilter,
}) => {
  const { t } = useI18n();
  const desktop = React.useContext(HostedDesktop);
  const mismatch = desktop && item.effectiveOutcome === 'failed'
    && /^qa\/results\/exploratory\/probes\/exp-\d+\.case\.yaml$/.test(item.source_path?.trim() ?? '')
    && item.effectiveFirstDivergence?.trim().startsWith('Probe failed semantic assertion without Track A objective signal:');
  const [aiFixDispatchedId, setAiFixDispatchedId] = React.useState<string | null>(null);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  const outcomeBadge = getOutcomeBadgeStyle(item.effectiveOutcome);
  const familyBadge = getFamilyBadgeStyle(item.family);
  const cleanSourcePath = stripSourceLineSuffix(item.source_path);
  const isRunActive = runState.status === 'running';
  const isThisItemRunning =
    item.running || (isRunActive && runState.targetItemId === item.id);
  const relevantLogs = runState.logs.filter((entry) =>
    entry.itemId
      ? entry.itemId === item.id
      : entry.caseId
        ? entry.caseId === item.case_id
        : true,
  );

  const handleOpenSource = () => {
    if (!cleanSourcePath) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleanSourcePath,
      targetDirectory,
    });
  };

  const handleAiFix = () => {
    dispatchTestAiFix({
      id: item.id,
      caseId: item.case_id,
      title: item.title,
      family: item.family,
      sourcePath: item.source_path,
      outcome: item.effectiveOutcome,
      executionDigest: item.effectiveExecutionDigest,
      firstDivergence: item.effectiveFirstDivergence,
      evidenceSummary: item.effectiveEvidenceSummary,
      sliceId,
    });
    setAiFixDispatchedId(item.id);
  };

  return (
    <article
      data-tests-detail-panel="true"
      aria-label={item.title}
      className="flex h-full min-h-0 flex-col overflow-y-auto bg-background p-4"
    >
      {desktop && outsideFilter && <div className="ds-test-scope" role="status">{t('studio.desktop.filtered')}</div>}
      <div className="flex items-start justify-between gap-2 border-b border-edge-muted pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3
              data-tests-detail-title="true"
              title={item.title}
              className="min-w-0 break-words text-sm font-semibold text-foreground"
            >
              {item.title}
            </h3>
            <span
              className={cn(
                'shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 typography-micro font-medium',
                familyBadge.className,
              )}
            >
              {familyBadge.label}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono typography-micro text-muted-foreground">
            <span>{item.case_id}</span>
            {item.module ? (
              <>
                <span>·</span>
                <span>{item.module}</span>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isThisItemRunning ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              data-tests-detail-stop="true"
              aria-label={t('studio.diagnostics.stop')}
              disabled={runState.isStopping}
              onClick={onStopActiveRun}
              className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs"
            >
              <Icon name="stop" className="size-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-tests-detail-run="true"
              aria-label={t('studio.diagnostics.runOne')}
              disabled={isRunActive}
              onClick={() => onStartSingleRun(item)}
              className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs"
            >
              <Icon name="play" className="size-3.5 text-muted-foreground" />
            </Button>
          )}
          <Button
            type="button"
            size="icon"
            variant="ghost"
            data-tests-detail-close="true"
            aria-label="关闭详情"
            onClick={onClose}
            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
          >
            <Icon name="close" className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 border-b border-edge-muted pb-3">
        <div
          data-tests-detail-source-path="true"
          className="break-all font-mono typography-micro text-muted-foreground"
        >
          {item.source_path || '未记录源文件路径'}
        </div>
        {mismatch && (
          <aside className="ds-probe-review">
            <span>{t('studio.desktop.probe')}</span>
            {onOpenReport && <Button variant="ghost" size="sm" onClick={onOpenReport}>{t('studio.quality.report')}</Button>}
          </aside>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-tests-open-source="true"
            disabled={!cleanSourcePath}
            onClick={handleOpenSource}
            className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
          >
            <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
            <span>查看源文件</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-tests-ai-fix="true"
            onClick={handleAiFix}
            className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
          >
            <Icon name="sparkling-2" className="size-3.5 shrink-0 text-muted-foreground" />
            <span>AI 修复</span>
          </Button>
        </div>
        {aiFixDispatchedId === item.id ? (
          <p
            role="status"
            data-tests-ai-fix-status="true"
            className="typography-micro text-[var(--status-success-text)]"
          >
            修复上下文已填入对话输入框，请检查后发送。
          </p>
        ) : null}
      </div>

      <div className="mt-3 flex flex-col gap-4">
        <section className="flex flex-col gap-1">
          <div
            data-tests-detail-run-count="true"
            className="typography-ui-label font-semibold text-foreground tabular-nums"
          >
            {item.effectiveRunCount} 次执行
          </div>
        </section>

        <section className="flex flex-col gap-1.5 border-t border-edge-muted pt-3">
          <h4 className="typography-ui-label font-semibold text-foreground">执行标识</h4>
          <div className="flex items-center gap-2">
            <span
              data-tests-detail-outcome={item.effectiveOutcome}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 typography-micro font-medium',
                outcomeBadge.className,
              )}
            >
              {item.effectiveOutcome === 'running' ? (
                <Icon name="loader-4" className="size-3 animate-spin" />
              ) : (
                <span className={cn('size-1.5 rounded-full', outcomeBadge.dotClassName)} />
              )}
              <span>{outcomeBadge.label}</span>
            </span>
          </div>
          {item.diagnosticRunId ? (
            <bdi dir="ltr" className="break-all font-mono typography-micro text-muted-foreground">
              {item.diagnosticRunId}
            </bdi>
          ) : null}
          <code
            data-tests-detail-digest="true"
            className="block break-all oc-tile-inset rounded-md [overflow-wrap:anywhere] p-2 font-mono typography-micro text-muted-foreground"
          >
            {item.effectiveExecutionDigest || '无数据'}
          </code>
        </section>

        <section className="flex flex-col gap-1.5 border-t border-edge-muted pt-3">
          <h4 className="typography-ui-label font-semibold text-foreground">失败信息</h4>
          <pre
            data-tests-detail-failure="true"
            className="whitespace-pre-wrap break-words oc-tile-inset rounded-md [overflow-wrap:anywhere] p-2.5 font-mono text-xs text-foreground"
          >
            {item.effectiveFirstDivergence?.trim() || '无数据'}
          </pre>
        </section>

        <section className="flex flex-col gap-1.5 border-t border-edge-muted pt-3">
          <h4 className="typography-ui-label font-semibold text-foreground">证据</h4>
          <pre
            data-tests-detail-evidence="true"
            className="whitespace-pre-wrap break-words oc-tile-inset rounded-md [overflow-wrap:anywhere] p-2.5 font-mono text-xs text-foreground"
          >
            {item.effectiveEvidenceSummary?.trim() || '无数据'}
          </pre>
        </section>

        {relevantLogs.length > 0 ? (
          <section className="flex flex-col gap-1.5 border-t border-edge-muted pt-3">
            <h4 className="typography-ui-label font-semibold text-foreground">实时运行输出</h4>
            <pre
              data-tests-live-logs="true"
              className="max-h-40 overflow-auto whitespace-pre-wrap break-words oc-tile-inset rounded-md [overflow-wrap:anywhere] p-2.5 font-mono typography-micro text-foreground"
            >
              {relevantLogs.map((entry) => entry.message).join('\n')}
            </pre>
          </section>
        ) : null}
      </div>
    </article>
  );
};
