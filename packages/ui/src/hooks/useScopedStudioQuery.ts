import React from 'react';
import { formatCaughtError, isAbortCause } from '@/lib/app-studio/appStudioUtils';

export type ScopedQueryStatus = 'idle' | 'loading' | 'loaded' | 'error';

export interface ScopedQueryState<T> {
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

  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<ScopedQueryState<T>>({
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
    onBeforeFetchRef.current?.();

    void fetcherRef
      .current(controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ scopeKey, status: 'loaded', data, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || isAbortCause(cause)) return;
        setState((prev) => ({
          scopeKey,
          status: 'error',
          data: resetDataOnError ? null : prev.scopeKey === scopeKey ? prev.data : null,
          error: formatCaughtError(cause, errorFallback),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [enabled, errorFallback, nonce, requestKey, resetDataOnError, scopeKey]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  const scopedData = state.scopeKey === scopeKey ? state.data : null;
  const scopedStatus: ScopedQueryStatus =
    state.scopeKey === scopeKey ? state.status : enabled && scopeKey ? 'loading' : 'idle';
  const scopedError = state.scopeKey === scopeKey ? state.error : null;

  return {
    status: scopedStatus,
    data: scopedData,
    error: scopedError,
    refresh,
    setState,
  };
}
