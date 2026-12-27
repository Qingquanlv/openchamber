import React from 'react';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import { useScopedStudioQuery, type ScopedQueryStatus } from '@/hooks/useScopedStudioQuery';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import type { StudioBaselinesProjectionV1 } from '@/lib/app-studio/apiSchemas';
import {
  parseStudioAppUsersBody,
  type StudioAppUserItem,
  type StudioAppUsersPage,
  type StudioAuthorizationV1,
  type StudioBackendLogsResponse,
  type StudioDatabaseStatusV1,
  type StudioPreviewReadResult,
} from '@/lib/app-studio/appMgmtSchemas';
import { formatCaughtError, isAbortCause } from '@/lib/app-studio/appStudioUtils';
import { useI18n } from '@/lib/i18n';
import {
  captureRuntimeInstance,
  getRuntimeKey,
  subscribeRuntimeEndpointChanged,
} from '@/lib/runtime-switch';
import { everyDelay } from '@/lib/timing/everyDelay';
import type { PreviewAuthData } from '@/stores/appStudioStageHelpers';
import {
  buildDiagnosticsScopeKey,
  EMPTY_RECORDED_REQUESTS,
  EMPTY_RUNTIME_ERRORS,
  useAppStudioDiagnosticsStore,
} from '@/stores/useAppStudioDiagnosticsStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

type StudioTableSchema = Awaited<ReturnType<typeof appStudioApi.listTables>>['tables'][number];
type StudioTestsProjection = Awaited<ReturnType<typeof appStudioApi.getTests>>;
type PreviewActor = PreviewAuthData['actors'][number];

const EMPTY_TABLES: StudioTableSchema[] = [];
const EMPTY_ACTORS: PreviewActor[] = [];
const EMPTY_APP_USERS: StudioAppUserItem[] = [];
const BACKEND_LOGS_POLL_MS = 4000;

function normalizeTargetDir(targetDirectory: string | null): string | null {
  return targetDirectory ? normalizeStudioDirectory(targetDirectory) || targetDirectory : null;
}

function appendPaginationParams(rawPath: string, limit: number, offset: number): string {
  const candidate = rawPath.trim();
  if (!candidate || candidate.startsWith('//') || candidate.includes('://') || candidate.includes('\\')) {
    return '';
  }
  const normalized = candidate.startsWith('/') ? candidate : `/${candidate}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized, 'http://127.0.0.1');
  } catch {
    return '';
  }
  if (parsed.origin !== 'http://127.0.0.1' || !parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) {
    return '';
  }
  if (!parsed.searchParams.has('skip') && !parsed.searchParams.has('offset')) {
    parsed.searchParams.set('skip', String(offset));
  }
  if (!parsed.searchParams.has('limit')) {
    parsed.searchParams.set('limit', String(limit));
  }
  return `${parsed.pathname}${parsed.search}`;
}

function serializeHeaderKey(headers?: { [key: string]: string }): string {
  if (!headers) return '';
  return Object.entries(headers)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}:${value}`)
    .join('\0');
}

function fingerprintCredentials(appAuthorization: string | undefined, headerKey: string): string {
  if (!appAuthorization && !headerKey) return 'anon';
  let hash = 0xcbf29ce484222325n;
  const bytes = new TextEncoder().encode(`${appAuthorization ?? ''}\u0000${headerKey}`);
  for (const byte of bytes) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return `cred-${hash.toString(16)}`;
}

export function extractPreviewAuthHeader(auth: PreviewAuthData | null | undefined): string | null {
  if (!auth || !auth.authenticated) return null;
  for (const [key, value] of Object.entries(auth.headers)) {
    if (key.toLowerCase() === 'authorization' && value.trim()) {
      return value.trim();
    }
  }
  const token = auth.access_token?.trim();
  if (!token) return null;
  const tokenType = auth.token_type?.trim();
  const scheme = !tokenType || tokenType.toLowerCase() === 'bearer' ? 'Bearer' : tokenType;
  return `${scheme} ${token}`;
}

export function extractPreviewAppHeaders(
  auth: PreviewAuthData | null | undefined,
): { [key: string]: string } | undefined {
  if (!auth || !auth.authenticated) return undefined;
  const headers: { [key: string]: string } = {};
  let count = 0;
  for (const [rawKey, rawValue] of Object.entries(auth.headers)) {
    const key = rawKey.trim();
    const value = rawValue.trim();
    if (!key || !value || key.toLowerCase() === 'authorization') continue;
    headers[key] = value;
    count += 1;
  }
  return count > 0 ? headers : undefined;
}

export function useStudioAdminPreviewAuth(options: {
  enabled: boolean;
  targetDirectory: string | null;
  defaultAuth: PreviewAuthData | null;
  adminActorId: string | null;
}) {
  const { t } = useI18n();
  const { enabled, targetDirectory, defaultAuth, adminActorId } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const defaultHeader =
    adminActorId && defaultAuth?.selected_actor_id === adminActorId
      ? extractPreviewAuthHeader(defaultAuth)
      : null;
  const needsMint = Boolean(enabled && normalizedTargetDir && adminActorId && !defaultHeader);
  const scopeKey = needsMint ? `${normalizedTargetDir}::${adminActorId}` : '';

  const query = useScopedStudioQuery<PreviewAuthData>({
    enabled: needsMint,
    scopeKey,
    errorFallback: t('studio.appMgmt.error.identities'),
    resetDataOnError: true,
    fetcher: async () => {
      const minted = await appStudioApi.mintPreviewAuth({
        targetDir: normalizedTargetDir ?? '',
        actorId: adminActorId ?? undefined,
      });
      if (minted.selected_actor_id !== adminActorId) {
        throw new Error(t('studio.appMgmt.error.identities'));
      }
      return minted;
    },
  });

  if (defaultHeader) {
    return {
      status: 'loaded' as const,
      authorization: defaultHeader,
      error: null,
      refresh: query.refresh,
    };
  }

  return {
    status: query.status,
    authorization: extractPreviewAuthHeader(query.data),
    error: query.error,
    refresh: query.refresh,
  };
}

export function useEnsureStudioHealth(enabled: boolean): void {
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  React.useEffect(() => {
    if (!enabled) return;
    void useAppStudioDiagnosticsStore.getState().loadStudioHealth();
  }, [enabled, runtimeKey]);
}

export function useClearDiagnosticsOnProjectChange(
  projectPath: string | null,
  worktreesBucket?: string | null,
): void {
  const prevRef = React.useRef<{ projectPath: string | null; worktreesBucket: string | null }>({
    projectPath,
    worktreesBucket: worktreesBucket ?? null,
  });

  React.useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = {
      projectPath,
      worktreesBucket: worktreesBucket ?? null,
    };
    if (prev.projectPath && prev.projectPath !== projectPath) {
      const store = useAppStudioDiagnosticsStore.getState();
      store.clearProjectDiagnostics(prev.projectPath);
      if (prev.worktreesBucket) {
        store.clearProjectDiagnostics(prev.worktreesBucket);
      }
    }
  }, [projectPath, worktreesBucket]);
}

export function useEnsureStudioSettings(enabled: boolean, targetDirectory: string | null): void {
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir) return;
    void useAppStudioStageStore.getState().loadSettings(normalizedTargetDir, { force: true });
  }, [enabled, normalizedTargetDir, runtimeKey]);
}

export function useStudioReadOnly(): boolean {
  const studioHealthStatus = useAppStudioDiagnosticsStore((state) => state.studioHealthStatus);
  const studioReadOnly = useAppStudioDiagnosticsStore((state) => state.studioReadOnly);
  return studioHealthStatus !== 'loaded' || studioReadOnly !== false;
}

export function useStudioBaselines(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { t } = useI18n();
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey =
    enabled && normalizedTargetDir ? buildDiagnosticsScopeKey(normalizedTargetDir, sliceId) : '';

  const query = useScopedStudioQuery<StudioBaselinesProjectionV1>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    errorFallback: t('studio.appMgmt.error.baselines'),
    resetDataOnError: false,
    fetcher: (signal) =>
      appStudioApi.getBaselines(normalizedTargetDir ?? '', sliceId ?? undefined, signal),
  });

  return {
    status: query.status,
    data: query.data,
    error: query.error,
    refresh: query.refresh,
  };
}

export function useStudioTablesList(options: {
  enabled: boolean;
  targetDirectory: string | null;
}) {
  const { t } = useI18n();
  const { enabled, targetDirectory } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey = enabled && normalizedTargetDir ? normalizedTargetDir : '';

  const query = useScopedStudioQuery<StudioTableSchema[]>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    errorFallback: t('studio.appMgmt.error.tables'),
    resetDataOnError: false,
    fetcher: async (signal) => {
      const response = await appStudioApi.listTables(normalizedTargetDir ?? '', signal);
      return response.tables;
    },
  });

  return {
    status: query.status,
    tables: query.data ?? EMPTY_TABLES,
    error: query.error,
    refresh: query.refresh,
  };
}

export function useStudioDatabaseStatus(options: {
  enabled: boolean;
  targetDirectory: string | null;
}) {
  const { t } = useI18n();
  const { enabled, targetDirectory } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey = enabled && normalizedTargetDir ? normalizedTargetDir : '';

  const query = useScopedStudioQuery<StudioDatabaseStatusV1>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    errorFallback: t('studio.appMgmt.error.databaseStatus'),
    resetDataOnError: false,
    fetcher: (signal) => appStudioApi.getDatabaseStatus(normalizedTargetDir ?? '', signal),
  });

  return {
    status: query.status,
    data: query.data,
    error: query.error,
    refresh: query.refresh,
  };
}

export function useStudioAuthorization(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { t } = useI18n();
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey =
    enabled && normalizedTargetDir ? buildDiagnosticsScopeKey(normalizedTargetDir, sliceId) : '';

  const query = useScopedStudioQuery<StudioAuthorizationV1>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    errorFallback: t('studio.appMgmt.error.authorization'),
    resetDataOnError: false,
    onBeforeFetch: () => {
      if (!normalizedTargetDir) return;
      void useAppStudioStageStore.getState().loadPreviewActors(normalizedTargetDir);
    },
    fetcher: (signal) =>
      appStudioApi.getAuthorization(normalizedTargetDir ?? '', sliceId ?? undefined, signal),
  });

  return {
    status: query.status,
    data: query.data,
    error: query.error,
    refresh: query.refresh,
  };
}

function useStudioRecentVerification(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { t } = useI18n();
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey =
    enabled && normalizedTargetDir ? buildDiagnosticsScopeKey(normalizedTargetDir, sliceId) : '';

  const query = useScopedStudioQuery<StudioTestsProjection>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    errorFallback: t('studio.appMgmt.error.verification'),
    resetDataOnError: false,
    fetcher: (signal) =>
      appStudioApi.getTests(normalizedTargetDir ?? '', sliceId ?? undefined, signal),
  });

  return {
    status: query.status,
    data: query.data,
    error: query.error,
    refresh: query.refresh,
  };
}

export function useStudioOverviewSummary(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey =
    enabled && normalizedTargetDir ? buildDiagnosticsScopeKey(normalizedTargetDir, sliceId) : '';
  const readOnly = useStudioReadOnly();
  const databaseStatus = useStudioDatabaseStatus({ enabled, targetDirectory });
  const tablesList = useStudioTablesList({ enabled, targetDirectory });
  const baselines = useStudioBaselines({ enabled, targetDirectory, sliceId });
  const authorization = useStudioAuthorization({ enabled, targetDirectory, sliceId });
  const verification = useStudioRecentVerification({ enabled, targetDirectory, sliceId });
  const runtimeErrors = useAppStudioDiagnosticsStore((state) =>
    scopeKey ? (state.runtimeErrorsByScope[scopeKey] ?? EMPTY_RUNTIME_ERRORS) : EMPTY_RUNTIME_ERRORS,
  );
  const recordedRequests = useAppStudioDiagnosticsStore((state) =>
    scopeKey
      ? (state.recordedRequestsByScope[scopeKey] ?? EMPTY_RECORDED_REQUESTS)
      : EMPTY_RECORDED_REQUESTS,
  );

  const refreshDbStatus = databaseStatus.refresh;
  const refreshTables = tablesList.refresh;
  const refreshBaselines = baselines.refresh;
  const refreshAuthorization = authorization.refresh;
  const refreshVerification = verification.refresh;

  const refreshAll = React.useCallback(() => {
    refreshDbStatus();
    refreshTables();
    refreshBaselines();
    refreshAuthorization();
    refreshVerification();
  }, [
    refreshAuthorization,
    refreshBaselines,
    refreshDbStatus,
    refreshTables,
    refreshVerification,
  ]);

  return {
    scopeKey,
    readOnly,
    databaseStatus,
    tablesList,
    baselines,
    authorization,
    verification,
    runtimeErrorCount: runtimeErrors.length,
    recordedRequestCount: recordedRequests.length,
    refreshAll,
  };
}

export interface StudioTestIdentitiesResult {
  status: ScopedQueryStatus;
  auth: PreviewAuthData | null;
  actors: PreviewActor[];
  selectedActorId: string | null;
  error: string | null;
  refresh: () => void;
}

export function useStudioTestIdentities(options: {
  enabled: boolean;
  targetDirectory: string | null;
  actorId?: string | null;
}): StudioTestIdentitiesResult {
  const { t } = useI18n();
  const { enabled, targetDirectory, actorId } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const normalizedActorId = actorId?.trim() || null;
  const scopeKey = enabled && normalizedTargetDir ? normalizedTargetDir : '';
  const requestKey = scopeKey ? `${scopeKey}::${normalizedActorId ?? ''}` : '';

  const query = useScopedStudioQuery<PreviewAuthData>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    requestKey,
    errorFallback: t('studio.appMgmt.error.identities'),
    resetDataOnError: false,
    fetcher: () =>
      appStudioApi.mintPreviewAuth({
        targetDir: normalizedTargetDir ?? '',
        actorId: normalizedActorId ?? undefined,
      }),
  });

  return {
    status: query.status,
    auth: query.data,
    actors: query.data?.actors ?? EMPTY_ACTORS,
    selectedActorId: query.data?.selected_actor_id ?? null,
    error: query.error,
    refresh: query.refresh,
  };
}

export function useStudioBackendLogs(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
  limit?: number;
  level?: 'all' | 'error' | 'warn' | 'info' | 'debug';
  search?: string;
  polling?: boolean;
}) {
  const { t } = useI18n();
  const {
    enabled,
    targetDirectory,
    sliceId,
    limit = 200,
    level = 'all',
    search = '',
    polling = true,
  } = options;
  const normalizedTargetDir = normalizeTargetDir(targetDirectory);
  const scopeKey =
    enabled && normalizedTargetDir ? buildDiagnosticsScopeKey(normalizedTargetDir, sliceId) : '';
  const requestKey = scopeKey ? `${scopeKey}::${level}::${limit}::${search}` : '';

  const query = useScopedStudioQuery<StudioBackendLogsResponse>({
    enabled: Boolean(enabled && normalizedTargetDir),
    scopeKey,
    requestKey,
    errorFallback: t('studio.appMgmt.error.backendLogs'),
    resetDataOnError: false,
    fetcher: (signal) =>
      appStudioApi.getBackendLogs({
        limit,
        level,
        search: search.trim() || undefined,
        signal,
      }),
  });

  const refresh = query.refresh;
  React.useEffect(() => {
    if (!enabled || !scopeKey || !polling) return;
    return everyDelay(BACKEND_LOGS_POLL_MS, () => {
      if (!globalThis.document?.hidden) {
        refresh();
      }
    });
  }, [enabled, polling, refresh, scopeKey]);

  return {
    scopeKey,
    status: query.status,
    data: query.data,
    error: query.error,
    refresh,
  };
}

export function useStudioAppUsers(options: {
  enabled: boolean;
  workspaceKey: string | null;
  path: string | null;
  limit?: number;
  offset?: number;
  appAuthorization?: string;
  appHeaders?: { [key: string]: string };
  onNotFound?: () => void;
}) {
  const { t } = useI18n();
  const {
    enabled,
    workspaceKey,
    path,
    limit = 20,
    offset = 0,
    appAuthorization,
    appHeaders,
    onNotFound,
  } = options;
  const trimmedKey = workspaceKey?.trim() ?? '';
  const trimmedPath = path?.trim() ?? '';
  const requestPath = trimmedPath ? appendPaginationParams(trimmedPath, limit, offset) : '';
  const headerKey = serializeHeaderKey(appHeaders);
  const credentialFingerprint = fingerprintCredentials(appAuthorization, headerKey);
  const scopeKey =
    enabled && trimmedKey && requestPath
      ? `${trimmedKey}::${requestPath}::${credentialFingerprint}`
      : '';
  const onNotFoundRef = React.useRef(onNotFound);
  onNotFoundRef.current = onNotFound;
  const [httpError, setHttpError] = React.useState<{ scopeKey: string; status: number } | null>(null);

  const redirectBlockedText = t('studio.appMgmt.users.redirectBlocked');
  const invalidPayloadText = t('studio.appMgmt.users.invalidPayload');
  const errorFallback = t('studio.appMgmt.error.users');

  const query = useScopedStudioQuery<StudioAppUsersPage>({
    enabled: Boolean(scopeKey),
    scopeKey,
    requestKey: scopeKey,
    errorFallback,
    resetDataOnError: true,
    fetcher: async (signal) => {
      if (!signal.aborted) {
        setHttpError(null);
      }
      const result = await appStudioApi.previewRead(
        {
          workspaceKey: trimmedKey,
          method: 'GET',
          path: requestPath,
          appAuthorization,
          appHeaders,
        },
        signal,
      );
      if (result.redirected) {
        if (!signal.aborted) {
          setHttpError(null);
        }
        throw new Error(
          result.redirectLocation
            ? t('studio.appMgmt.users.redirectBlockedWithLocation', {
                location: result.redirectLocation,
              })
            : redirectBlockedText,
        );
      }
      if (!result.ok) {
        if (!signal.aborted) {
          setHttpError({ scopeKey, status: result.status });
          if (result.status === 404) {
            onNotFoundRef.current?.();
          }
        }
        throw new Error(
          t('studio.appMgmt.users.requestFailed', {
            status: result.status,
          }),
        );
      }
      const parsed = parseStudioAppUsersBody(result.bodyText, limit, offset, requestPath);
      if (!parsed) {
        if (!signal.aborted) {
          setHttpError(null);
        }
        throw new Error(invalidPayloadText);
      }
      if (!signal.aborted) {
        setHttpError(null);
      }
      return parsed;
    },
  });

  const httpStatus = query.status === 'error' && httpError?.scopeKey === scopeKey ? httpError.status : null;

  return {
    status: query.status,
    page: query.data,
    users: query.data?.items ?? EMPTY_APP_USERS,
    error: query.error,
    httpStatus,
    notFound: httpStatus === 404,
    refresh: query.refresh,
  };
}

export interface SafePreviewReplayState {
  runtimeKey: string;
  scopeKey: string;
  requestId: string;
  status: 'loading' | 'loaded' | 'error';
  result: StudioPreviewReadResult | null;
  error: string | null;
}

export function useSafePreviewReplay(scopeKey: string) {
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  const abortRef = React.useRef<AbortController | null>(null);
  const scopeRef = React.useRef(scopeKey);
  scopeRef.current = scopeKey;
  const runtimeKeyRef = React.useRef(runtimeKey);
  runtimeKeyRef.current = runtimeKey;
  const [replayState, setReplayState] = React.useState<SafePreviewReplayState | null>(null);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [scopeKey, runtimeKey]);

  const cancelReplay = React.useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setReplayState(null);
  }, []);

  const startReplay = React.useCallback(
    (input: {
      requestId: string;
      workspaceKey: string;
      method: 'GET' | 'HEAD';
      path: string;
      appAuthorization?: string;
      appHeaders?: { [key: string]: string };
      errorFallback: string;
    }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const capturedScope = scopeRef.current;
      const capturedRuntimeKey = runtimeKeyRef.current;
      const isCurrentRuntime = captureRuntimeInstance();

      setReplayState({
        runtimeKey: capturedRuntimeKey,
        scopeKey: capturedScope,
        requestId: input.requestId,
        status: 'loading',
        result: null,
        error: null,
      });

      void appStudioApi
        .previewRead(
          {
            workspaceKey: input.workspaceKey,
            method: input.method,
            path: input.path,
            appAuthorization: input.appAuthorization,
            appHeaders: input.appHeaders,
          },
          controller.signal,
        )
        .then((result) => {
          if (
            controller.signal.aborted ||
            abortRef.current !== controller ||
            scopeRef.current !== capturedScope ||
            runtimeKeyRef.current !== capturedRuntimeKey ||
            !isCurrentRuntime()
          ) {
            return;
          }
          abortRef.current = null;
          setReplayState({
            runtimeKey: capturedRuntimeKey,
            scopeKey: capturedScope,
            requestId: input.requestId,
            status: 'loaded',
            result,
            error: null,
          });
        })
        .catch((cause) => {
          if (
            controller.signal.aborted ||
            isAbortCause(cause) ||
            abortRef.current !== controller ||
            scopeRef.current !== capturedScope ||
            runtimeKeyRef.current !== capturedRuntimeKey ||
            !isCurrentRuntime()
          ) {
            return;
          }
          abortRef.current = null;
          setReplayState({
            runtimeKey: capturedRuntimeKey,
            scopeKey: capturedScope,
            requestId: input.requestId,
            status: 'error',
            result: null,
            error: formatCaughtError(cause, input.errorFallback),
          });
        });
    },
    [],
  );

  return {
    activeReplay:
      replayState && replayState.scopeKey === scopeKey && replayState.runtimeKey === runtimeKey
        ? replayState
        : null,
    startReplay,
    cancelReplay,
  };
}
