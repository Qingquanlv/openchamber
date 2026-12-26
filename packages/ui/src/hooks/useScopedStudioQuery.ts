import React from 'react';
import { formatCaughtError, isAbortCause } from '@/lib/app-studio/appStudioUtils';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

export type ScopedQueryStatus = 'idle' | 'loading' | 'loaded' | 'error';

export interface ScopedQueryState<T> {
  runtimeKey: string;
  scopeKey: string;
  status: ScopedQueryStatus;
  data: T | null;
  error: string | null;
}

export function useScopedStudioQuery<T>(options: {
  enabled: boolean;
  scopeKey: string;
  fetcher: (signal: AbortSignal) => Promise<T>;
  errorFallback: string;
  onBeforeFetch?: () => void;
  resetDataOnError?: boolean;
  requestKey?: string;
}) {
  const {
    enabled,
    scopeKey,
    fetcher,
    errorFallback,
    onBeforeFetch,
    resetDataOnError = false,
    requestKey = scopeKey,
  } = options;

  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<ScopedQueryState<T>>({
    runtimeKey: '',
    scopeKey: '',
    status: 'idle',
    data: null,
    error: null,
  });

  const fetcherRef = React.useRef(fetcher);
  fetcherRef.current = fetcher;
  const onBeforeFetchRef = React.useRef(onBeforeFetch);
  onBeforeFetchRef.current = onBeforeFetch;

  React.useEffect(() => {
    if (!enabled || !scopeKey) {
      setState({ runtimeKey: '', scopeKey: '', status: 'idle', data: null, error: null });
      return;
    }

    const controller = new AbortController();
    setState((prev) => ({
      runtimeKey,
      scopeKey,
      status: 'loading',
      data: prev.runtimeKey === runtimeKey && prev.scopeKey === scopeKey ? prev.data : null,
      error: null,
    }));
    onBeforeFetchRef.current?.();

    void fetcherRef
      .current(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ runtimeKey, scopeKey, status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          runtimeKey,
          scopeKey,
          status: 'error',
          data: resetDataOnError
            ? null
            : prev.runtimeKey === runtimeKey && prev.scopeKey === scopeKey
              ? prev.data
              : null,
          error: formatCaughtError(cause, errorFallback),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, errorFallback, nonce, requestKey, resetDataOnError, runtimeKey, scopeKey]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  const matchesScope = state.runtimeKey === runtimeKey && state.scopeKey === scopeKey;
  const scopedData = matchesScope ? state.data : null;
  const scopedStatus: ScopedQueryStatus =
    matchesScope ? state.status : enabled && scopeKey ? 'loading' : 'idle';
  const scopedError = matchesScope ? state.error : null;

  return {
    status: scopedStatus,
    data: scopedData,
    error: scopedError,
    refresh,
    setState,
  };
}
