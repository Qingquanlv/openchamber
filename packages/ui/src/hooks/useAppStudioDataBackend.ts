import React from 'react';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import type { ProjectActionRun, ProjectActionsRunner } from '@/components/layout/useProjectActionsRunner';
import { useScopedStudioQuery } from '@/hooks/useScopedStudioQuery';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import type { JsonValue } from '@/lib/app-studio/apiSchemas';
import { fetchDevServers, type DevServerDiscovery } from '@/lib/browser/devServers';
import type { OpenChamberProjectAction } from '@/lib/openchamberConfig';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

export type StudioOpenApiData = Awaited<ReturnType<typeof appStudioApi.getOpenApi>>;
export type StudioComponentsData = Awaited<ReturnType<typeof appStudioApi.getComponents>>;
export type StudioTableSchema = Awaited<ReturnType<typeof appStudioApi.listTables>>['tables'][number];
export type StudioTablePage = Awaited<ReturnType<typeof appStudioApi.queryTableRows>>;
export type StudioErdData = Awaited<ReturnType<typeof appStudioApi.getErd>>;
export type FeatureDiagramHubData = Awaited<ReturnType<typeof appStudioApi.getDiagrams>>;
export type FlatCaseFlowItem = FeatureDiagramHubData['cases'][number];

function normalizeTargetDir(targetDirectory: string | null): string | null {
  return targetDirectory ? normalizeStudioDirectory(targetDirectory) || targetDirectory : null;
}

export function useOpenApiDocument(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
  onlyChanged: boolean;
}) {
  const { enabled, targetDirectory, sliceId, onlyChanged } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey = enabled && normalizedTargetDir ? `${normalizedTargetDir}::${sliceId ?? ''}` : '';

  const { status, data, error, refresh } = useScopedStudioQuery<StudioOpenApiData>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    requestKey: `${scopeKey}::${onlyChanged ? '1' : '0'}`,
    errorFallback: '加载 OpenAPI 文档失败',
    onBeforeFetch: () => {
      if (!normalizedTargetDir) return;
      void useAppStudioStageStore.getState().loadPreviewTargets();
      void useAppStudioStageStore.getState().loadPreviewActors(normalizedTargetDir);
    },
    fetcher: (signal) =>
      appStudioApi.getOpenApi(normalizedTargetDir ?? '', {
        sliceId: sliceId ?? undefined,
        onlyChanged,
        signal,
      }),
  });

  return { status, data, error, refresh };
}

export function useStudioComponents(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey = enabled && normalizedTargetDir ? `${normalizedTargetDir}::${sliceId ?? ''}` : '';

  const { status, data, error, refresh } = useScopedStudioQuery<StudioComponentsData>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    errorFallback: '加载外部组件清单失败',
    fetcher: (signal) =>
      appStudioApi.getComponents(normalizedTargetDir ?? '', {
        sliceId: sliceId ?? undefined,
        signal,
      }),
  });

  return { status, data, error, refresh };
}

function samePkValues(
  row: { [key: string]: JsonValue },
  pkValues: { [key: string]: JsonValue },
): boolean {
  const keys = Object.keys(pkValues);
  if (keys.length === 0) return false;
  return keys.every((pk) => row[pk] === pkValues[pk]);
}

const EMPTY_TABLES: StudioTableSchema[] = [];

export function useStudioTablesAndRows(options: {
  enabled: boolean;
  targetDirectory: string | null;
  selectedTable: string | null;
  limit: number;
  offset: number;
}) {
  const { enabled, targetDirectory, selectedTable, limit, offset } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const tablesScopeKey = enabled && normalizedTargetDir ? normalizedTargetDir : '';

  const tablesQuery = useScopedStudioQuery<StudioTableSchema[]>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey: tablesScopeKey,
    errorFallback: '读取数据表清单失败',
    resetDataOnError: true,
    fetcher: async (signal) => {
      const res = await appStudioApi.listTables(normalizedTargetDir ?? '', signal);
      return res.tables;
    },
  });

  const scopedTables = tablesQuery.data ?? EMPTY_TABLES;

  const effectiveTable = React.useMemo(() => {
    if (scopedTables.length === 0) return null;
    if (selectedTable && scopedTables.some((tbl) => tbl.table_name === selectedTable)) {
      return selectedTable;
    }
    return scopedTables[0]?.table_name ?? null;
  }, [scopedTables, selectedTable]);

  const currentQueryKey =
    enabled && normalizedTargetDir && effectiveTable
      ? `${normalizedTargetDir}::${effectiveTable}::${limit}::${offset}`
      : '';

  const rowsQuery = useScopedStudioQuery<StudioTablePage>({
    enabled: Boolean(enabled && normalizedTargetDir && effectiveTable),
    scopeKey: currentQueryKey,
    errorFallback: '查询表数据失败',
    fetcher: (signal) =>
      appStudioApi.queryTableRows(normalizedTargetDir ?? '', effectiveTable ?? '', {
        limit,
        offset,
        signal,
      }),
  });

  const setRowsState = rowsQuery.setState;
  const applyUpdatedRow = React.useCallback(
    (pkValues: { [key: string]: JsonValue }, updatedRow: { [key: string]: JsonValue }) => {
      setRowsState((prev) => {
        if (prev.scopeKey !== currentQueryKey || !prev.data) return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            rows: prev.data.rows.map((row) =>
              samePkValues(row, pkValues) ? updatedRow : row,
            ),
          },
        };
      });
    },
    [currentQueryKey, setRowsState],
  );

  return {
    tablesStatus: tablesQuery.status,
    tables: scopedTables,
    tablesError: tablesQuery.error,
    effectiveTable,
    rowsStatus: rowsQuery.status,
    page: rowsQuery.data,
    rowsError: rowsQuery.error,
    applyUpdatedRow,
    reloadTables: tablesQuery.refresh,
    reloadRows: rowsQuery.refresh,
  };
}

export function useStudioErd(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey = enabled && normalizedTargetDir ? `${normalizedTargetDir}::${sliceId ?? ''}` : '';

  const { status, data, error, refresh } = useScopedStudioQuery<StudioErdData>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    errorFallback: '加载字段级 ER 图失败',
    fetcher: (signal) =>
      appStudioApi.getErd(normalizedTargetDir ?? '', sliceId ?? undefined, signal),
  });

  return { status, data, error, refresh };
}

export function useFeatureDiagramHub(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
  selectedFeatureId: string | null;
  featureIds?: string;
}) {
  const { enabled, targetDirectory, sliceId, selectedFeatureId, featureIds } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey = enabled && normalizedTargetDir ? `${normalizedTargetDir}::${sliceId ?? ''}` : '';

  const { status, data, error, refresh } = useScopedStudioQuery<FeatureDiagramHubData>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    requestKey: `${scopeKey}::${selectedFeatureId ?? ''}::${featureIds ?? ''}`,
    errorFallback: '加载组件图与流程图失败',
    fetcher: (signal) =>
      appStudioApi.getDiagrams(normalizedTargetDir ?? '', {
        sliceId: sliceId ?? undefined,
        featureId: selectedFeatureId ?? undefined,
        featureIds,
        signal,
      }),
  });

  return { status, data, error, refresh };
}

export function useAppSettingsRuntime(options: {
  enabled: boolean;
  targetDirectory: string | null;
}) {
  const { enabled, targetDirectory } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const [devServerNonce, setDevServerNonce] = React.useState(0);
  const [discovery, setDiscovery] = React.useState<DevServerDiscovery>({ kind: 'loading' });

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir) return;
    void useAppStudioStageStore.getState().loadSettings(normalizedTargetDir, { force: true });
    void useAppStudioStageStore.getState().loadPreviewTargets();
  }, [enabled, normalizedTargetDir]);

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir) {
      setDiscovery({ kind: 'unavailable' });
      return;
    }
    const controller = new AbortController();
    setDiscovery({ kind: 'loading' });
    void fetchDevServers(controller.signal, normalizedTargetDir).then((result) => {
      if (!controller.signal.aborted) {
        setDiscovery(result);
      }
    });
    return () => {
      controller.abort();
    };
  }, [devServerNonce, enabled, normalizedTargetDir]);

  const refreshDevServers = React.useCallback(() => {
    setDevServerNonce((prev) => prev + 1);
    void useAppStudioStageStore.getState().loadPreviewTargets();
  }, []);

  return {
    discovery,
    refreshDevServers,
  };
}

export function useDeferredActionRestart(options: {
  pendingActionId: string | null;
  action: OpenChamberProjectAction | null;
  activeRun: ProjectActionRun | null;
  runner: ProjectActionsRunner | null;
  clearPending: () => void;
}): void {
  const { pendingActionId, action, activeRun, runner, clearPending } = options;

  React.useEffect(() => {
    if (!pendingActionId || !action || !runner || action.id !== pendingActionId) return;
    if (activeRun) return;
    clearPending();
    runner.run(action);
  }, [activeRun, action, clearPending, pendingActionId, runner]);
}
