import React from 'react';
import { z } from 'zod';
import type { ProjectActionRun, ProjectActionsRunner } from '@/components/layout/useProjectActionsRunner';
import { appStudioApi, AppStudioApiError } from '@/lib/app-studio/apiClient';
import type { JsonValue } from '@/lib/app-studio/apiSchemas';
import { fetchDevServers, type DevServerDiscovery } from '@/lib/browser/devServers';
import type { OpenChamberProjectAction } from '@/lib/openchamberConfig';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

export type StudioOpenApiData = Awaited<ReturnType<typeof appStudioApi.getOpenApi>>;
export type StudioTableSchema = Awaited<ReturnType<typeof appStudioApi.listTables>>['tables'][number];
export type StudioTablePage = Awaited<ReturnType<typeof appStudioApi.queryTableRows>>;
export type StudioErdData = Awaited<ReturnType<typeof appStudioApi.getErd>>;
export type FeatureDiagramHubData = Awaited<ReturnType<typeof appStudioApi.getDiagrams>>;
export type FlatCaseFlowItem = FeatureDiagramHubData['cases'][number];

const stringCauseSchema = z.string();

function formatCaughtError(cause: unknown, fallback: string): string {
  if (cause instanceof AppStudioApiError || cause instanceof Error) {
    return cause.message || fallback;
  }
  const parsed = stringCauseSchema.safeParse(cause);
  return parsed.success && parsed.data.trim() ? parsed.data : fallback;
}

function isAbortCause(cause: unknown): boolean {
  return cause instanceof Error && cause.name === 'AbortError';
}

export function useOpenApiDocument(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
  onlyChanged: boolean;
}) {
  const { enabled, targetDirectory, sliceId, onlyChanged } = options;
  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<{
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: StudioOpenApiData | null;
    error: string | null;
  }>({ status: 'idle', data: null, error: null });

  React.useEffect(() => {
    if (!enabled || !targetDirectory) {
      setState({ status: 'idle', data: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({ status: 'loading', data: prev.data, error: null }));
    void useAppStudioStageStore.getState().loadPreviewTargets();
    void useAppStudioStageStore.getState().loadPreviewActors(targetDirectory);

    void appStudioApi
      .getOpenApi(targetDirectory, {
        sliceId: sliceId ?? undefined,
        onlyChanged,
        signal: controller.signal,
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          status: 'error',
          data: prev.data,
          error: formatCaughtError(cause, '加载 OpenAPI 文档失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, nonce, onlyChanged, sliceId, targetDirectory]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  return { ...state, refresh };
}

function samePkValues(
  row: { [key: string]: JsonValue },
  pkValues: { [key: string]: JsonValue },
): boolean {
  const keys = Object.keys(pkValues);
  if (keys.length === 0) return false;
  return keys.every((pk) => row[pk] === pkValues[pk]);
}

export function useStudioTablesAndRows(options: {
  enabled: boolean;
  targetDirectory: string | null;
  selectedTable: string | null;
  limit: number;
  offset: number;
}) {
  const { enabled, targetDirectory, selectedTable, limit, offset } = options;
  const [tablesNonce, setTablesNonce] = React.useState(0);
  const [rowsNonce, setRowsNonce] = React.useState(0);

  const [tablesState, setTablesState] = React.useState<{
    status: 'idle' | 'loading' | 'loaded' | 'error';
    tables: StudioTableSchema[];
    error: string | null;
  }>({ status: 'idle', tables: [], error: null });

  const [rowsState, setRowsState] = React.useState<{
    key: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    page: StudioTablePage | null;
    error: string | null;
  }>({ key: '', status: 'idle', page: null, error: null });

  React.useEffect(() => {
    if (!enabled || !targetDirectory) {
      setTablesState({ status: 'idle', tables: [], error: null });
      return;
    }
    const controller = new AbortController();
    setTablesState((prev) => ({ status: 'loading', tables: prev.tables, error: null }));

    void appStudioApi
      .listTables(targetDirectory, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setTablesState({ status: 'loaded', tables: res.tables, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setTablesState({
          status: 'error',
          tables: [],
          error: formatCaughtError(cause, '读取数据表清单失败'),
        });
      });

    return () => {
      controller.abort();
    };
  }, [enabled, tablesNonce, targetDirectory]);

  const effectiveTable = React.useMemo(() => {
    if (tablesState.tables.length === 0) return null;
    if (selectedTable && tablesState.tables.some((tbl) => tbl.table_name === selectedTable)) {
      return selectedTable;
    }
    return tablesState.tables[0]?.table_name ?? null;
  }, [selectedTable, tablesState.tables]);

  const currentQueryKey =
    enabled && targetDirectory && effectiveTable
      ? `${targetDirectory}::${effectiveTable}::${limit}::${offset}`
      : '';

  React.useEffect(() => {
    if (!enabled || !targetDirectory || !effectiveTable) {
      setRowsState({ key: '', status: 'idle', page: null, error: null });
      return;
    }
    const queryKey = `${targetDirectory}::${effectiveTable}::${limit}::${offset}`;
    const controller = new AbortController();
    setRowsState((prev) => ({
      key: queryKey,
      status: 'loading',
      page: prev.key === queryKey ? prev.page : null,
      error: null,
    }));

    void appStudioApi
      .queryTableRows(targetDirectory, effectiveTable, {
        limit,
        offset,
        signal: controller.signal,
      })
      .then((page) => {
        if (controller.signal.aborted) return;
        setRowsState({ key: queryKey, status: 'loaded', page, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setRowsState((prev) => ({
          key: queryKey,
          status: 'error',
          page: prev.key === queryKey ? prev.page : null,
          error: formatCaughtError(cause, '查询表数据失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [effectiveTable, enabled, limit, offset, rowsNonce, targetDirectory]);

  const applyUpdatedRow = React.useCallback(
    (pkValues: { [key: string]: JsonValue }, updatedRow: { [key: string]: JsonValue }) => {
      setRowsState((prev) => {
        if (prev.key !== currentQueryKey || !prev.page) return prev;
        return {
          ...prev,
          page: {
            ...prev.page,
            rows: prev.page.rows.map((row) =>
              samePkValues(row, pkValues) ? updatedRow : row,
            ),
          },
        };
      });
    },
    [currentQueryKey],
  );

  const reloadTables = React.useCallback(() => {
    setTablesNonce((prev) => prev + 1);
  }, []);

  const reloadRows = React.useCallback(() => {
    setRowsNonce((prev) => prev + 1);
  }, []);

  const activePage = rowsState.key === currentQueryKey ? rowsState.page : null;

  return {
    tablesStatus: tablesState.status,
    tables: tablesState.tables,
    tablesError: tablesState.error,
    effectiveTable,
    rowsStatus: rowsState.status,
    page: activePage,
    rowsError: rowsState.error,
    applyUpdatedRow,
    reloadTables,
    reloadRows,
  };
}

export function useStudioErd(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { enabled, targetDirectory, sliceId } = options;
  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<{
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: StudioErdData | null;
    error: string | null;
  }>({ status: 'idle', data: null, error: null });

  React.useEffect(() => {
    if (!enabled || !targetDirectory) {
      setState({ status: 'idle', data: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({ status: 'loading', data: prev.data, error: null }));

    void appStudioApi
      .getErd(targetDirectory, sliceId ?? undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          status: 'error',
          data: prev.data,
          error: formatCaughtError(cause, '加载字段级 ER 图失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, nonce, sliceId, targetDirectory]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  return { ...state, refresh };
}

export function useFeatureDiagramHub(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
  selectedFeatureId: string | null;
}) {
  const { enabled, targetDirectory, sliceId, selectedFeatureId } = options;
  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<{
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: FeatureDiagramHubData | null;
    error: string | null;
  }>({ status: 'idle', data: null, error: null });

  React.useEffect(() => {
    if (!enabled || !targetDirectory) {
      setState({ status: 'idle', data: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({ status: 'loading', data: prev.data, error: null }));

    void appStudioApi
      .getDiagrams(targetDirectory, {
        sliceId: sliceId ?? undefined,
        featureId: selectedFeatureId ?? undefined,
        signal: controller.signal,
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          status: 'error',
          data: prev.data,
          error: formatCaughtError(cause, '加载组件图与流程图失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, nonce, selectedFeatureId, sliceId, targetDirectory]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  return { ...state, refresh };
}

export function useAppSettingsRuntime(options: {
  enabled: boolean;
  targetDirectory: string | null;
}) {
  const { enabled, targetDirectory } = options;
  const [devServerNonce, setDevServerNonce] = React.useState(0);
  const [discovery, setDiscovery] = React.useState<DevServerDiscovery>({ kind: 'loading' });

  React.useEffect(() => {
    if (!enabled || !targetDirectory) return;
    void useAppStudioStageStore.getState().loadSettings(targetDirectory, { force: true });
    void useAppStudioStageStore.getState().loadPreviewTargets();
  }, [enabled, targetDirectory]);

  React.useEffect(() => {
    if (!enabled || !targetDirectory) {
      setDiscovery({ kind: 'unavailable' });
      return;
    }
    const controller = new AbortController();
    setDiscovery({ kind: 'loading' });
    void fetchDevServers(controller.signal, targetDirectory).then((result) => {
      if (!controller.signal.aborted) {
        setDiscovery(result);
      }
    });
    return () => {
      controller.abort();
    };
  }, [devServerNonce, enabled, targetDirectory]);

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
