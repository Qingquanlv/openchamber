import React from 'react';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import { appStudioApi, type AppStudioSseEvent } from '@/lib/app-studio/apiClient';
import {
  formatCaughtError,
  hasSseKey,
  isAbortCause,
  readSseBool,
  readSseNullableNumber,
  readSseNullableString,
  readSseNumber,
  readSseString,
  stripSourceLineSuffix,
} from '@/lib/app-studio/appStudioUtils';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
export { stripSourceLineSuffix };
import {
  formatPreviewTargetOrigin,
  resolveEffectivePreviewTarget,
  resolvePreviewWorkspaceKey,
  useAppStudioStageStore,
} from '@/stores/useAppStudioStageStore';
import { useInputStore } from '@/sync/input-store';

export type UnifiedTestsData = Awaited<ReturnType<typeof appStudioApi.getTests>>;
export type UnifiedTestItem = UnifiedTestsData['items'][number];
export type TestFamily = UnifiedTestItem['family'];
export type TestCategoryTab = 'all' | TestFamily;
export type TestOutcome = UnifiedTestItem['outcome'];
export type EffectiveTestOutcome = TestOutcome | 'running';
export type TestOutcomeFilter = 'all' | TestOutcome;

export interface ResolvedTestItem extends UnifiedTestItem {
  diagnosticRunId: string | null;
  running: boolean;
  effectiveOutcome: EffectiveTestOutcome;
  effectiveExecutionDigest: string;
  effectiveFirstDivergence: string | null;
  effectiveEvidenceSummary: string;
  effectiveRunCount: number;
}

export interface LiveCaseOverride {
  diagnosticRunId: string | null;
  running: boolean;
  outcome?: TestOutcome;
  executionDigest?: string;
  firstDivergence?: string | null;
  hasFirstDivergence?: boolean;
  evidenceSummary?: string;
  hasEvidenceSummary?: boolean;
  runCountDelta: number;
  baseExecutionDigest: string;
  baseRunCount: number;
}

export interface TestRunLogEntry {
  id: string;
  level: string;
  message: string;
  caseId?: string;
  itemId?: string;
}

export interface TestRunState {
  status: 'idle' | 'running' | 'completed' | 'stopped' | 'stop_unconfirmed' | 'incomplete' | 'failed';
  runId: string | null;
  targetItemId: string | null;
  family: TestCategoryTab | null;
  passed: number;
  failed: number;
  total: number;
  isStopping: boolean;
  error: string | null;
  logs: TestRunLogEntry[];
}

export interface TestAiFixTarget {
  id: string;
  caseId: string;
  title: string;
  family: TestFamily;
  sourcePath: string;
  outcome: EffectiveTestOutcome;
  executionDigest: string;
  firstDivergence?: string | null;
  evidenceSummary?: string;
  sliceId?: string | null;
}

function buildTestAiFixPrompt(target: TestAiFixTarget): string {
  const failureText = target.firstDivergence?.trim() || '无数据';
  const evidenceText = target.evidenceSummary?.trim() || '无数据';
  return [
    '请帮我修复以下测试失败项，请先检查引用文件及相关证据后再提出修改方案：',
    `- 测试用例：${target.title} (${target.caseId})`,
    `- 测试类型：${target.family}`,
    target.sourcePath ? `- 源文件：${target.sourcePath}` : null,
    target.sliceId ? `- Slice：${target.sliceId}` : null,
    `- 当前结果：${target.outcome}`,
    target.executionDigest ? `- 执行标识（SHA-256）：${target.executionDigest}` : null,
    `- 失败信息：${failureText}`,
    `- 证据：${evidenceText}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function dispatchTestAiFix(target: TestAiFixTarget): string {
  const prompt = buildTestAiFixPrompt(target);
  const failureText = target.firstDivergence?.trim() || '无数据';
  const evidenceText = target.evidenceSummary?.trim() || '无数据';
  const contextLines = [
    `Test failure context (${target.caseId}):`,
    `Title: ${target.title}`,
    `Family: ${target.family}`,
    target.sourcePath ? `Source: ${target.sourcePath}` : null,
    target.executionDigest ? `Digest: ${target.executionDigest}` : null,
    `First Divergence: ${failureText}`,
    `Evidence: ${evidenceText}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  useInputStore.getState().setPendingInputText(prompt, 'replace');
  useInputStore.getState().setPendingSyntheticParts([{ text: contextLines, synthetic: true }]);
  useAppStudioStageStore.setState({ lastAiFixPrompt: prompt });
  return prompt;
}

function resolveEffectiveTestItem(
  item: UnifiedTestItem,
  override: LiveCaseOverride | undefined,
): ResolvedTestItem {
  if (!override) {
    return {
      ...item,
      diagnosticRunId: null,
      running: false,
      effectiveOutcome: item.outcome,
      effectiveExecutionDigest: item.execution_digest,
      effectiveFirstDivergence: item.first_divergence ?? null,
      effectiveEvidenceSummary: item.evidence_summary,
      effectiveRunCount: item.run_count,
    };
  }

  const backendAdvanced =
    item.execution_digest !== override.baseExecutionDigest || item.run_count > override.baseRunCount;
  const effectiveOutcome: EffectiveTestOutcome = override.running
    ? 'running'
    : !backendAdvanced && override.outcome
      ? override.outcome
      : item.outcome;
  const effectiveExecutionDigest =
    !backendAdvanced && override.executionDigest
      ? override.executionDigest
      : item.execution_digest;
  const effectiveFirstDivergence =
    !backendAdvanced && override.hasFirstDivergence
      ? (override.firstDivergence ?? null)
      : (item.first_divergence ?? null);
  const effectiveEvidenceSummary =
    !backendAdvanced && override.hasEvidenceSummary
      ? (override.evidenceSummary ?? '')
      : item.evidence_summary;
  const effectiveRunCount = backendAdvanced
    ? item.run_count
    : item.run_count + override.runCountDelta;

  return {
    ...item,
    diagnosticRunId: override.running || backendAdvanced ? null : override.diagnosticRunId,
    running: override.running,
    effectiveOutcome,
    effectiveExecutionDigest,
    effectiveFirstDivergence,
    effectiveEvidenceSummary,
    effectiveRunCount,
  };
}

export function filterUnifiedTestItems(
  items: readonly ResolvedTestItem[],
  options: {
    family: TestCategoryTab;
    outcome: TestOutcomeFilter;
    query: string;
  },
): ResolvedTestItem[] {
  const needle = options.query.trim().toLowerCase();
  return items.filter((item) => {
    if (options.family !== 'all' && item.family !== options.family) {
      return false;
    }
    if (options.outcome !== 'all' && item.effectiveOutcome !== options.outcome) {
      return false;
    }
    if (!needle) {
      return true;
    }
    return [item.title, item.case_id, item.id, item.module, item.source_path].some((value) =>
      value.toLowerCase().includes(needle),
    );
  });
}

function findMatchingItemIds(
  items: readonly UnifiedTestItem[],
  data: AppStudioSseEvent['data'],
): string[] {
  const eventId = readSseString(data, 'id');
  if (eventId && items.some((item) => item.id === eventId)) {
    return [eventId];
  }
  const caseId = readSseString(data, 'case_id');
  if (!caseId) return [];
  const sourcePath = readSseString(data, 'source_path');
  if (sourcePath) {
    const exactMatches = items
      .filter((item) => item.case_id === caseId && item.source_path === sourcePath)
      .map((item) => item.id);
    if (exactMatches.length > 0) return exactMatches;
  }
  return items.filter((item) => item.case_id === caseId).map((item) => item.id);
}

function clearRunningFlags(
  prev: Map<string, LiveCaseOverride>,
): Map<string, LiveCaseOverride> {
  const next = new Map<string, LiveCaseOverride>();
  for (const [id, entry] of prev.entries()) {
    next.set(id, entry.running ? { ...entry, running: false } : entry);
  }
  return next;
}

interface ActiveRunToken {
  controller: AbortController;
  runId: string | null;
  stopState: 'pending' | 'already_finished' | null;
  streamEnded: boolean;
}

async function requestStop(runId: string | null): Promise<'stopped' | 'stop_unconfirmed' | 'already_finished'> {
  if (!runId) return 'stop_unconfirmed';
  try {
    const result = await appStudioApi.stopTestRun(runId);
    if (!result.ok || !result.lock_released || result.run_id !== runId) return 'stop_unconfirmed';
    if (result.already_finished) return 'already_finished';
    if (result.status === 'stopped') return 'stopped';
  } catch {
    // A disconnected stream alone cannot confirm that the runner stopped.
  }
  return 'stop_unconfirmed';
}

const INITIAL_RUN_STATE: TestRunState = {
  status: 'idle',
  runId: null,
  targetItemId: null,
  family: null,
  passed: 0,
  failed: 0,
  total: 0,
  isStopping: false,
  error: null,
  logs: [],
};

export function useUnifiedTestsHub(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  const scopeKey =
    enabled && normalizedTargetDir ? `${runtimeKey}::${normalizedTargetDir}::${sliceId ?? ''}` : '';

  const [nonce, setNonce] = React.useState(0);
  const [testsState, setTestsState] = React.useState<{
    scopeKey: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: UnifiedTestsData | null;
    error: string | null;
  }>({ scopeKey: '', status: 'idle', data: null, error: null });

  const [liveOverrides, setLiveOverrides] = React.useState<Map<string, LiveCaseOverride>>(
    () => new Map(),
  );
  const [runState, setRunState] = React.useState<TestRunState>(INITIAL_RUN_STATE);

  const activeScopeKeyRef = React.useRef(scopeKey);
  activeScopeKeyRef.current = scopeKey;
  const unmountedRef = React.useRef(false);
  const activeRunRef = React.useRef<ActiveRunToken | null>(null);
  const itemsSnapshotRef = React.useRef<readonly UnifiedTestItem[]>([]);
  const logSeqRef = React.useRef(0);

  const scopedData = testsState.scopeKey === scopeKey ? testsState.data : null;
  itemsSnapshotRef.current = scopedData?.items ?? [];

  React.useEffect(() => {
    unmountedRef.current = false;
    setLiveOverrides(new Map());
    setRunState(INITIAL_RUN_STATE);
    return () => {
      unmountedRef.current = true;
      activeRunRef.current?.controller.abort();
      activeRunRef.current = null;
    };
  }, [scopeKey]);

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir || !scopeKey) {
      setTestsState({ scopeKey: '', status: 'idle', data: null, error: null });
      return;
    }

    const controller = new AbortController();
    setTestsState((prev) => ({
      scopeKey,
      status: 'loading',
      data: prev.scopeKey === scopeKey ? prev.data : null,
      error: null,
    }));

    void useAppStudioStageStore.getState().loadPreviewTargets();

    void appStudioApi
      .getTests(normalizedTargetDir, sliceId ?? undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || activeScopeKeyRef.current !== scopeKey) return;
        setTestsState({ scopeKey, status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause) || activeScopeKeyRef.current !== scopeKey) {
          return;
        }
        setTestsState((prev) => ({
          scopeKey,
          status: 'error',
          data: prev.scopeKey === scopeKey ? prev.data : null,
          error: formatCaughtError(cause, '加载统一测试列表失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, nonce, normalizedTargetDir, scopeKey, sliceId]);

  const manualRefresh = React.useCallback(() => {
    setLiveOverrides(new Map());
    setNonce((prev) => prev + 1);
  }, []);

  const triggerPostRunRefresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  const resolvedItems = React.useMemo(() => {
    const baseItems = scopedData?.items ?? [];
    return baseItems.map((item) => resolveEffectiveTestItem(item, liveOverrides.get(item.id)));
  }, [liveOverrides, scopedData]);

  const startRunInternal = React.useCallback(
    async (request: {
      family?: TestCategoryTab;
      singleItem?: ResolvedTestItem;
    }) => {
      if (!normalizedTargetDir || !scopeKey || activeRunRef.current) return;

      const controller = new AbortController();
      const token: ActiveRunToken = {
        controller,
        runId: null,
        stopState: null,
        streamEnded: false,
      };
      activeRunRef.current = token;

      const capturedScopeKey = scopeKey;
      const singleItem = request.singleItem ?? null;
      const runFamily = singleItem ? null : (request.family ?? 'all');
      const expectedItems = singleItem
        ? [singleItem]
        : itemsSnapshotRef.current.filter((item) => runFamily === 'all' || item.family === runFamily);
      const baseItemById = new Map(itemsSnapshotRef.current.map((item) => [item.id, item]));

      setRunState({
        status: 'running',
        runId: null,
        targetItemId: singleItem?.id ?? null,
        family: runFamily,
        passed: 0,
        failed: 0,
        total: expectedItems.length,
        isStopping: false,
        error: null,
        logs: [],
      });

      const workspaceKey = resolvePreviewWorkspaceKey(sliceId, normalizedTargetDir);
      const stageState = useAppStudioStageStore.getState();
      const matchedTarget = resolveEffectivePreviewTarget(
        stageState.previewTargets,
        stageState.defaultPreviewTarget,
        workspaceKey,
      );
      const frontendBaseUrl = matchedTarget
        ? formatPreviewTargetOrigin(matchedTarget)
        : undefined;

      let sawRunFinished = false;

      try {
        await appStudioApi.runTestsStream(
          {
            targetDir: normalizedTargetDir,
            sliceId: sliceId ?? undefined,
            caseId: singleItem ? singleItem.case_id : undefined,
            sourcePath: singleItem ? singleItem.source_path : undefined,
            family: singleItem ? undefined : (runFamily ?? 'all'),
            frontendBaseUrl,
          },
          (event) => {
            if (
              controller.signal.aborted ||
              unmountedRef.current ||
              activeScopeKeyRef.current !== capturedScopeKey
            ) {
              return;
            }

            const runId = readSseString(event.data, 'run_id').trim();
            if (sawRunFinished || (token.runId && runId && token.runId !== runId)) return;
            if (event.event === 'run_started') {
              const total = readSseNumber(event.data, 'total');
              if (runId) {
                token.runId = runId;
              }
              setRunState((prev) => ({
                ...prev,
                status: 'running',
                runId: runId || prev.runId,
                total: total > 0 ? total : prev.total,
              }));
              return;
            }

            if (event.event === 'case_started') {
              const matchedIds = findMatchingItemIds(itemsSnapshotRef.current, event.data);
              if (matchedIds.length === 0) return;
              setLiveOverrides((prev) => {
                const next = new Map(prev);
                for (const id of matchedIds) {
                  const base = baseItemById.get(id);
                  const existing = next.get(id);
                  next.set(id, {
                    ...(existing ?? {
                      diagnosticRunId: null,
                      runCountDelta: 0,
                      baseExecutionDigest: base?.execution_digest ?? '',
                      baseRunCount: base?.run_count ?? 0,
                    }),
                    running: true,
                  });
                }
                return next;
              });
              return;
            }

            if (event.event === 'case_log') {
              const message = readSseString(event.data, 'message');
              if (!message) return;
              const level = readSseString(event.data, 'level') || 'info';
              const caseId = readSseString(event.data, 'case_id') || undefined;
              const itemId = readSseString(event.data, 'id') || undefined;
              setRunState((prev) => {
                const nextLogs = [
                  ...prev.logs,
                  {
                    id: `${++logSeqRef.current}-${caseId ?? 'log'}`,
                    level,
                    message,
                    caseId,
                    itemId,
                  },
                ];
                return {
                  ...prev,
                  logs: nextLogs.length > 100 ? nextLogs.slice(-100) : nextLogs,
                };
              });
              return;
            }

            if (event.event === 'case_finished') {
              const matchedIds = findMatchingItemIds(itemsSnapshotRef.current, event.data);
              const outcome = readSseString(event.data, 'outcome');
              if (outcome !== 'passed' && outcome !== 'failed') return;
              const digest = readSseString(event.data, 'execution_digest');
              const firstDiv = readSseNullableString(event.data, 'first_divergence');
              const evidence = readSseNullableString(event.data, 'evidence_summary');

              setRunState((prev) => ({
                ...prev,
                passed: outcome === 'passed' ? prev.passed + 1 : prev.passed,
                failed: outcome === 'failed' ? prev.failed + 1 : prev.failed,
              }));

              if (matchedIds.length === 0) return;
              setLiveOverrides((prev) => {
                const next = new Map(prev);
                for (const id of matchedIds) {
                  const base = baseItemById.get(id);
                  next.set(id, {
                    diagnosticRunId: token.runId,
                    running: false,
                    outcome,
                    executionDigest: digest,
                    firstDivergence: firstDiv.value,
                    hasFirstDivergence: firstDiv.present,
                    evidenceSummary: evidence.value ?? '',
                    hasEvidenceSummary: evidence.present,
                    runCountDelta: 1,
                    baseExecutionDigest: base?.execution_digest ?? '',
                    baseRunCount: base?.run_count ?? 0,
                  });
                }
                return next;
              });
              return;
            }

            if (event.event === 'run_finished') {
              if (!runId || runId !== token.runId) return;
              sawRunFinished = true;
              const stopped = readSseBool(event.data, 'stopped');
              const finishStatus = readSseString(event.data, 'status');
              const returncode = readSseNullableNumber(event.data, 'returncode');
              const passed = readSseNumber(event.data, 'passed');
              const failed = readSseNumber(event.data, 'failed');
              const total = readSseNumber(event.data, 'total');
              const eventError =
                readSseString(event.data, 'error') || readSseString(event.data, 'message');
              const isStopped = stopped || finishStatus === 'stopped';
              const isFailed =
                !isStopped &&
                (finishStatus === 'failed' || (returncode !== null && returncode !== 0));

              setLiveOverrides(clearRunningFlags);
              setRunState((prev) => {
                let nextError = prev.error;
                if (isFailed) {
                  const lastErrorLog = [...prev.logs]
                    .reverse()
                    .find((entry) => entry.level === 'error')?.message;
                  const fallbackError =
                    returncode !== null && returncode !== 0
                      ? `测试运行器异常退出（退出码 ${returncode}）`
                      : '测试运行器执行失败';
                  nextError = eventError || lastErrorLog || prev.error || fallbackError;
                }
                return {
                  ...prev,
                  status: isStopped ? 'stopped' : isFailed ? 'failed' : finishStatus === 'completed' ? 'completed' : 'incomplete',
                  targetItemId: null,
                  isStopping: false,
                  passed: hasSseKey(event.data, 'passed') ? passed : prev.passed,
                  failed: hasSseKey(event.data, 'failed') ? failed : prev.failed,
                  total: hasSseKey(event.data, 'total') && total > 0 ? total : prev.total,
                  error: nextError,
                };
              });
            }
          },
          controller.signal,
        );
      } catch (cause) {
        if (
          sawRunFinished ||
          token.stopState !== null ||
          controller.signal.aborted ||
          isAbortCause(cause) ||
          unmountedRef.current ||
          activeScopeKeyRef.current !== capturedScopeKey
        ) {
          return;
        }
        const message = formatCaughtError(cause, '测试执行流中断');
        setLiveOverrides(clearRunningFlags);
        setRunState((prev) => ({
          ...prev,
          status: 'failed',
          targetItemId: null,
          isStopping: false,
          error: message,
        }));
      } finally {
        token.streamEnded = true;
        if (
          (sawRunFinished || token.stopState !== 'pending') &&
          activeRunRef.current === token &&
          !controller.signal.aborted &&
          !unmountedRef.current &&
          activeScopeKeyRef.current === capturedScopeKey
        ) {
          activeRunRef.current = null;
          if (!sawRunFinished) {
            setLiveOverrides(clearRunningFlags);
            setRunState((prev) => ({
              ...prev,
              status: prev.status === 'running' ? 'incomplete' : prev.status,
              targetItemId: null,
              isStopping: false,
            }));
          }
          triggerPostRunRefresh();
        }
      }
    },
    [normalizedTargetDir, scopeKey, sliceId, triggerPostRunRefresh],
  );

  const startBatchRun = React.useCallback(
    (family: TestCategoryTab) => startRunInternal({ family }),
    [startRunInternal],
  );

  const startSingleRun = React.useCallback(
    (item: ResolvedTestItem) => startRunInternal({ singleItem: item }),
    [startRunInternal],
  );

  const stopActiveRun = React.useCallback(async () => {
    const token = activeRunRef.current;
    if (!token || token.stopState) return;

    token.stopState = 'pending';
    setRunState((prev) => ({ ...prev, isStopping: true }));
    const status = await requestStop(token.runId);
    if (activeRunRef.current !== token || activeScopeKeyRef.current !== scopeKey) return;

    // Only the stream carries diagnostic results. The list refresh reads formal evidence.
    if (status === 'already_finished' && !token.streamEnded) {
      token.stopState = 'already_finished';
      return;
    }

    token.controller.abort();
    activeRunRef.current = null;
    setLiveOverrides(clearRunningFlags);
    setRunState((prev) => ({
      ...prev,
      status: status === 'already_finished' ? 'incomplete' : status,
      targetItemId: null,
      isStopping: false,
    }));
    triggerPostRunRefresh();
  }, [scopeKey, triggerPostRunRefresh]);

  const loadStatus =
    testsState.scopeKey === scopeKey
      ? testsState.status
      : enabled && normalizedTargetDir
        ? 'loading'
        : 'idle';
  const loadError = testsState.scopeKey === scopeKey ? testsState.error : null;

  return {
    normalizedTargetDir,
    loadStatus,
    loadError,
    data: scopedData,
    items: resolvedItems,
    runState,
    refresh: manualRefresh,
    startBatchRun,
    startSingleRun,
    stopActiveRun,
  };
}
