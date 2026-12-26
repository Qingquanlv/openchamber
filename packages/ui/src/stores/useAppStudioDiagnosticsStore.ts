import { create } from 'zustand';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import type { StudioHealthWithCapabilities } from '@/lib/app-studio/appMgmtSchemas';
import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

export type StudioHealthStatus = 'idle' | 'loading' | 'loaded' | 'error';

export interface RecordedRuntimeError {
  id: string;
  kind: string;
  message: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  stack?: string;
  status?: number;
  url?: string;
  route?: string;
  previewPath: string;
  occurredAt: number;
}

export interface RecordedHttpRequest {
  id: string;
  method: string;
  url: string;
  pathname: string;
  sameOrigin: boolean;
  status: number;
  ok: boolean;
  durationMs: number;
  timestamp: number;
  route: string;
  error?: string;
}

export const EMPTY_RUNTIME_ERRORS: readonly RecordedRuntimeError[] = Object.freeze([]);
export const EMPTY_RECORDED_REQUESTS: readonly RecordedHttpRequest[] = Object.freeze([]);

const MAX_RUNTIME_ERRORS_PER_SCOPE = 100;
const MAX_RECORDED_REQUESTS_PER_SCOPE = 200;

let inFlightHealthLoad: Promise<StudioHealthWithCapabilities | null> | null = null;
let lastLoadedHealth: StudioHealthWithCapabilities | null = null;
let healthLoadGeneration = 0;
let diagnosticSequence = 0;

function nextDiagnosticSequence(): number {
  diagnosticSequence += 1;
  return diagnosticSequence;
}

export function buildDiagnosticsScopeKey(
  targetDirectory: string | null | undefined,
  sliceId?: string | null,
): string {
  const normalizedDir = normalizeStudioDirectory(targetDirectory) || (targetDirectory?.trim() ?? '');
  if (!normalizedDir) return '';
  return `${normalizedDir}::${sliceId ?? ''}`;
}

function isScopeUnderProject(scopeKey: string, normalizedPrefix: string): boolean {
  const separatorIndex = scopeKey.indexOf('::');
  const dirPart = separatorIndex >= 0 ? scopeKey.slice(0, separatorIndex) : scopeKey;
  const normalizedDir = normalizeStudioDirectory(dirPart) || dirPart;
  return normalizedDir === normalizedPrefix || normalizedDir.startsWith(`${normalizedPrefix}/`);
}

function omitMatchingScopes<T>(
  map: Record<string, T>,
  predicate: (scopeKey: string) => boolean,
): Record<string, T> {
  let changed = false;
  const next: Record<string, T> = {};
  for (const [key, value] of Object.entries(map)) {
    if (predicate(key)) {
      changed = true;
    } else {
      next[key] = value;
    }
  }
  return changed ? next : map;
}

interface AppStudioDiagnosticsState {
  studioHealthStatus: StudioHealthStatus;
  studioReadOnly: boolean | null;
  runtimeErrorsByScope: Record<string, readonly RecordedRuntimeError[]>;
  recordedRequestsByScope: Record<string, readonly RecordedHttpRequest[]>;

  loadStudioHealth: (options?: { force?: boolean }) => Promise<StudioHealthWithCapabilities | null>;
  recordRuntimeError: (
    scopeKey: string,
    err: Omit<RecordedRuntimeError, 'id'> & { id?: string },
  ) => void;
  clearRuntimeErrors: (scopeKey?: string) => void;
  recordHttpRequest: (
    scopeKey: string,
    req: Omit<RecordedHttpRequest, 'id'> & { id?: string },
  ) => void;
  clearRecordedRequests: (scopeKey?: string) => void;
  clearProjectDiagnostics: (projectPrefix: string) => void;
  resetDiagnosticsForTests: () => void;
}

export const useAppStudioDiagnosticsStore = create<AppStudioDiagnosticsState>()((set, get) => ({
  studioHealthStatus: 'idle',
  studioReadOnly: null,
  runtimeErrorsByScope: {},
  recordedRequestsByScope: {},

  loadStudioHealth: async (options) => {
    if (!options?.force) {
      if (get().studioHealthStatus === 'loaded' && lastLoadedHealth) {
        return lastLoadedHealth;
      }
      if (inFlightHealthLoad) {
        return inFlightHealthLoad;
      }
    }

    healthLoadGeneration += 1;
    const requestGeneration = healthLoadGeneration;
    const isCurrentRuntime = captureRuntimeInstance();
    set({ studioHealthStatus: 'loading' });

    const taskPromise = (async (): Promise<StudioHealthWithCapabilities | null> => {
      try {
        const health = await appStudioApi.health();
        if (requestGeneration !== healthLoadGeneration || !isCurrentRuntime()) {
          return null;
        }
        if (!health.ok) {
          lastLoadedHealth = null;
          set({
            studioHealthStatus: 'error',
            studioReadOnly: health.read_only ?? null,
          });
          return null;
        }
        lastLoadedHealth = health;
        set({
          studioHealthStatus: 'loaded',
          studioReadOnly: health.read_only ?? null,
        });
        return health;
      } catch {
        if (requestGeneration !== healthLoadGeneration || !isCurrentRuntime()) {
          return null;
        }
        lastLoadedHealth = null;
        set({
          studioHealthStatus: 'error',
          studioReadOnly: null,
        });
        return null;
      }
    })();

    const tracked = taskPromise.finally(() => {
      if (inFlightHealthLoad === tracked) {
        inFlightHealthLoad = null;
      }
    });
    inFlightHealthLoad = tracked;
    return tracked;
  },

  recordRuntimeError: (scopeKey, err) => {
    if (!scopeKey) return;
    const entry: RecordedRuntimeError = {
      ...err,
      id: err.id ?? `err-${err.occurredAt}-${nextDiagnosticSequence()}`,
    };
    set((state) => {
      const existing = state.runtimeErrorsByScope[scopeKey] ?? EMPTY_RUNTIME_ERRORS;
      const next = [...existing, entry].slice(-MAX_RUNTIME_ERRORS_PER_SCOPE);
      return {
        runtimeErrorsByScope: {
          ...state.runtimeErrorsByScope,
          [scopeKey]: next,
        },
      };
    });
  },

  clearRuntimeErrors: (scopeKey) => {
    if (!scopeKey) {
      set({ runtimeErrorsByScope: {} });
      return;
    }
    set((state) => {
      const next = omitMatchingScopes(state.runtimeErrorsByScope, (key) => key === scopeKey);
      return next === state.runtimeErrorsByScope ? state : { runtimeErrorsByScope: next };
    });
  },

  recordHttpRequest: (scopeKey, req) => {
    if (!scopeKey) return;
    const entry: RecordedHttpRequest = {
      ...req,
      id: req.id ?? `req-${req.timestamp}-${nextDiagnosticSequence()}`,
    };
    set((state) => {
      const existing = state.recordedRequestsByScope[scopeKey] ?? EMPTY_RECORDED_REQUESTS;
      const next = [...existing, entry].slice(-MAX_RECORDED_REQUESTS_PER_SCOPE);
      return {
        recordedRequestsByScope: {
          ...state.recordedRequestsByScope,
          [scopeKey]: next,
        },
      };
    });
  },

  clearRecordedRequests: (scopeKey) => {
    if (!scopeKey) {
      set({ recordedRequestsByScope: {} });
      return;
    }
    set((state) => {
      const next = omitMatchingScopes(state.recordedRequestsByScope, (key) => key === scopeKey);
      return next === state.recordedRequestsByScope ? state : { recordedRequestsByScope: next };
    });
  },

  clearProjectDiagnostics: (projectPrefix) => {
    const normalizedPrefix = normalizeStudioDirectory(projectPrefix) || projectPrefix.trim();
    if (!normalizedPrefix) return;
    set((state) => {
      const nextErrors = omitMatchingScopes(state.runtimeErrorsByScope, (key) =>
        isScopeUnderProject(key, normalizedPrefix),
      );
      const nextRequests = omitMatchingScopes(state.recordedRequestsByScope, (key) =>
        isScopeUnderProject(key, normalizedPrefix),
      );
      if (
        nextErrors === state.runtimeErrorsByScope &&
        nextRequests === state.recordedRequestsByScope
      ) {
        return state;
      }
      return {
        runtimeErrorsByScope: nextErrors,
        recordedRequestsByScope: nextRequests,
      };
    });
  },

  resetDiagnosticsForTests: () => {
    healthLoadGeneration += 1;
    inFlightHealthLoad = null;
    lastLoadedHealth = null;
    diagnosticSequence = 0;
    set({
      studioHealthStatus: 'idle',
      studioReadOnly: null,
      runtimeErrorsByScope: {},
      recordedRequestsByScope: {},
    });
  },
}));

subscribeRuntimeEndpointChanged(() => {
  healthLoadGeneration += 1;
  inFlightHealthLoad = null;
  lastLoadedHealth = null;
  useAppStudioDiagnosticsStore.setState({
    studioHealthStatus: 'idle',
    studioReadOnly: null,
    runtimeErrorsByScope: {},
    recordedRequestsByScope: {},
  });
});
