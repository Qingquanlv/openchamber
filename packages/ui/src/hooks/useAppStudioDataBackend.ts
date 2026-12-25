import React from 'react';
import { z } from 'zod';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import type { ProjectActionRun, ProjectActionsRunner } from '@/components/layout/useProjectActionsRunner';
import { appStudioApi, AppStudioApiError } from '@/lib/app-studio/apiClient';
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
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
  const scopeKey = enabled && normalizedTargetDir ? `${normalizedTargetDir}::${sliceId ?? ''}` : '';
  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<{
    scopeKey: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: StudioOpenApiData | null;
    error: string | null;
  }>({ scopeKey: '', status: 'idle', data: null, error: null });

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir || !scopeKey) {
      setState({ scopeKey: '', status: 'idle', data: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({
      scopeKey,
      status: 'loading',
      data: prev.scopeKey === scopeKey ? prev.data : null,
      error: null,
    }));
    void useAppStudioStageStore.getState().loadPreviewTargets();
    void useAppStudioStageStore.getState().loadPreviewActors(normalizedTargetDir);

    void appStudioApi
      .getOpenApi(normalizedTargetDir, {
        sliceId: sliceId ?? undefined,
        onlyChanged,
        signal: controller.signal,
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ scopeKey, status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          scopeKey,
          status: 'error',
          data: prev.scopeKey === scopeKey ? prev.data : null,
          error: formatCaughtError(cause, '加载 OpenAPI 文档失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, nonce, normalizedTargetDir, onlyChanged, scopeKey, sliceId]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  const scopedData = state.scopeKey === scopeKey ? state.data : null;
  const scopedStatus = state.scopeKey === scopeKey ? state.status : enabled && normalizedTargetDir ? 'loading' : 'idle';
  const scopedError = state.scopeKey === scopeKey ? state.error : null;

  return { status: scopedStatus, data: scopedData, error: scopedError, refresh };
}

export function useStudioComponents(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
  const scopeKey = enabled && normalizedTargetDir ? `${normalizedTargetDir}::${sliceId ?? ''}` : '';
  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<{
    scopeKey: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: StudioComponentsData | null;
    error: string | null;
  }>({ scopeKey: '', status: 'idle', data: null, error: null });

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir || !scopeKey) {
      setState({ scopeKey: '', status: 'idle', data: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({
      scopeKey,
      status: 'loading',
      data: prev.scopeKey === scopeKey ? prev.data : null,
      error: null,
    }));

    void appStudioApi
      .getComponents(normalizedTargetDir, {
        sliceId: sliceId ?? undefined,
        signal: controller.signal,
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ scopeKey, status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          scopeKey,
          status: 'error',
          data: prev.scopeKey === scopeKey ? prev.data : null,
          error: formatCaughtError(cause, '加载外部组件清单失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, nonce, normalizedTargetDir, scopeKey, sliceId]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  const scopedData = state.scopeKey === scopeKey ? state.data : null;
  const scopedStatus =
    state.scopeKey === scopeKey
      ? state.status
      : enabled && normalizedTargetDir
        ? 'loading'
        : 'idle';
  const scopedError = state.scopeKey === scopeKey ? state.error : null;

  return { status: scopedStatus, data: scopedData, error: scopedError, refresh };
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
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
  const tablesScopeKey = enabled && normalizedTargetDir ? normalizedTargetDir : '';
  const [tablesNonce, setTablesNonce] = React.useState(0);
  const [rowsNonce, setRowsNonce] = React.useState(0);

  const [tablesState, setTablesState] = React.useState<{
    key: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    tables: StudioTableSchema[];
    error: string | null;
  }>({ key: '', status: 'idle', tables: [], error: null });

  const [rowsState, setRowsState] = React.useState<{
    key: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    page: StudioTablePage | null;
    error: string | null;
  }>({ key: '', status: 'idle', page: null, error: null });

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir || !tablesScopeKey) {
      setTablesState({ key: '', status: 'idle', tables: [], error: null });
      return;
    }
    const controller = new AbortController();
    setTablesState((prev) => ({
      key: tablesScopeKey,
      status: 'loading',
      tables: prev.key === tablesScopeKey ? prev.tables : [],
      error: null,
    }));

    void appStudioApi
      .listTables(normalizedTargetDir, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setTablesState({ key: tablesScopeKey, status: 'loaded', tables: res.tables, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setTablesState({
          key: tablesScopeKey,
          status: 'error',
          tables: [],
          error: formatCaughtError(cause, '读取数据表清单失败'),
        });
      });

    return () => {
      controller.abort();
    };
  }, [enabled, normalizedTargetDir, tablesNonce, tablesScopeKey]);

  const scopedTables = React.useMemo(
    () => (tablesState.key === tablesScopeKey ? tablesState.tables : []),
    [tablesScopeKey, tablesState.key, tablesState.tables],
  );
  const scopedTablesStatus =
    tablesState.key === tablesScopeKey ? tablesState.status : enabled && normalizedTargetDir ? 'loading' : 'idle';
  const scopedTablesError = tablesState.key === tablesScopeKey ? tablesState.error : null;

  const effectiveTable = React.useMemo(() => {
    if (scopedTables.length === 0) return null;
    if (selectedTable) {
      return scopedTables.some((tbl) => tbl.table_name === selectedTable) ? selectedTable : null;
    }
    return scopedTables[0]?.table_name ?? null;
  }, [scopedTables, selectedTable]);

  const currentQueryKey =
    enabled && normalizedTargetDir && effectiveTable
      ? `${normalizedTargetDir}::${effectiveTable}::${limit}::${offset}`
      : '';

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir || !effectiveTable) {
      setRowsState({ key: '', status: 'idle', page: null, error: null });
      return;
    }
    const queryKey = `${normalizedTargetDir}::${effectiveTable}::${limit}::${offset}`;
    const controller = new AbortController();
    setRowsState((prev) => ({
      key: queryKey,
      status: 'loading',
      page: prev.key === queryKey ? prev.page : null,
      error: null,
    }));

    void appStudioApi
      .queryTableRows(normalizedTargetDir, effectiveTable, {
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
  }, [effectiveTable, enabled, limit, normalizedTargetDir, offset, rowsNonce]);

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
  const activeRowsStatus =
    rowsState.key === currentQueryKey
      ? rowsState.status
      : enabled && normalizedTargetDir && effectiveTable
        ? 'loading'
        : 'idle';
  const activeRowsError = rowsState.key === currentQueryKey ? rowsState.error : null;

  return {
    tablesStatus: scopedTablesStatus,
    tables: scopedTables,
    tablesError: scopedTablesError,
    effectiveTable,
    rowsStatus: activeRowsStatus,
    page: activePage,
    rowsError: activeRowsError,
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
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
  const scopeKey = enabled && normalizedTargetDir ? `${normalizedTargetDir}::${sliceId ?? ''}` : '';
  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<{
    scopeKey: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: StudioErdData | null;
    error: string | null;
  }>({ scopeKey: '', status: 'idle', data: null, error: null });

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir || !scopeKey) {
      setState({ scopeKey: '', status: 'idle', data: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({
      scopeKey,
      status: 'loading',
      data: prev.scopeKey === scopeKey ? prev.data : null,
      error: null,
    }));

    void appStudioApi
      .getErd(normalizedTargetDir, sliceId ?? undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ scopeKey, status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          scopeKey,
          status: 'error',
          data: prev.scopeKey === scopeKey ? prev.data : null,
          error: formatCaughtError(cause, '加载字段级 ER 图失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, nonce, normalizedTargetDir, scopeKey, sliceId]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  return {
    status: state.scopeKey === scopeKey ? state.status : enabled && normalizedTargetDir ? 'loading' : 'idle',
    data: state.scopeKey === scopeKey ? state.data : null,
    error: state.scopeKey === scopeKey ? state.error : null,
    refresh,
  };
}

export function useFeatureDiagramHub(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
  selectedFeatureId: string | null;
  featureIds?: string;
}) {
  const { enabled, targetDirectory, sliceId, selectedFeatureId, featureIds } = options;
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
  const scopeKey = enabled && normalizedTargetDir ? `${normalizedTargetDir}::${sliceId ?? ''}` : '';
  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<{
    scopeKey: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: FeatureDiagramHubData | null;
    error: string | null;
  }>({ scopeKey: '', status: 'idle', data: null, error: null });

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir || !scopeKey) {
      setState({ scopeKey: '', status: 'idle', data: null, error: null });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({
      scopeKey,
      status: 'loading',
      data: prev.scopeKey === scopeKey ? prev.data : null,
      error: null,
    }));

    void appStudioApi
      .getDiagrams(normalizedTargetDir, {
        sliceId: sliceId ?? undefined,
        featureId: selectedFeatureId ?? undefined,
        featureIds,
        signal: controller.signal,
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ scopeKey, status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          scopeKey,
          status: 'error',
          data: prev.scopeKey === scopeKey ? prev.data : null,
          error: formatCaughtError(cause, '加载组件图与流程图失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, featureIds, nonce, normalizedTargetDir, scopeKey, selectedFeatureId, sliceId]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  return {
    status: state.scopeKey === scopeKey ? state.status : enabled && normalizedTargetDir ? 'loading' : 'idle',
    data: state.scopeKey === scopeKey ? state.data : null,
    error: state.scopeKey === scopeKey ? state.error : null,
    refresh,
  };
}

export function useAppSettingsRuntime(options: {
  enabled: boolean;
  targetDirectory: string | null;
}) {
  const { enabled, targetDirectory } = options;
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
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
