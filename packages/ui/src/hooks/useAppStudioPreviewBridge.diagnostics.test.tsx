import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'https://studio.test/' });
const globals = [
  'window',
  'document',
  'navigator',
  'location',
  'localStorage',
  'HTMLElement',
  'MessageEvent',
  'CustomEvent',
  'Event',
] as const;
const previous = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
for (const key of globals) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: browser[key] });
}
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  writable: true,
  value: true,
});

const { usePreviewPostMessageBridge } = await import('@/hooks/useAppStudioPreviewBridge');
const {
  EMPTY_RECORDED_REQUESTS,
  EMPTY_RUNTIME_ERRORS,
  buildDiagnosticsScopeKey,
  useAppStudioDiagnosticsStore,
} = await import('@/stores/useAppStudioDiagnosticsStore');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');

afterAll(() => {
  for (const key of globals) {
    const descriptor = previous.get(key);
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  void browser.happyDOM.close();
});

interface BridgeProbeProps {
  targetDirectory: string | null;
  sliceId?: string | null;
  previewOrigin?: string | null;
  previewPath?: string;
}

function mountBridge(props: BridgeProbeProps) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const iframe = document.createElement('iframe');
  const frameDom = new Window({ url: 'https://studio.test/' });
  Object.defineProperty(iframe, 'contentWindow', {
    configurable: true,
    value: frameDom.window,
  });
  document.body.appendChild(iframe);
  const iframeRef = { current: iframe };
  const root: Root = createRoot(container);

  const Probe = (nextProps: BridgeProbeProps) => {
    usePreviewPostMessageBridge({
      enabled: true,
      iframeRef,
      targetDirectory: nextProps.targetDirectory,
      sliceId: nextProps.sliceId,
      sessionId: 'ses-1',
      previewPath: nextProps.previewPath ?? '/orders',
      previewOrigin: nextProps.previewOrigin,
    });
    return null;
  };

  act(() => {
    root.render(React.createElement(Probe, props));
  });

  const dispatch = (
    origin: string,
    type: string,
    payload: Record<string, string | number | boolean | undefined>,
    source?: Window['window'] | null,
  ) => {
    const resolvedSource = source === undefined ? frameDom.window : source;
    const event = new browser.MessageEvent('message', {
      origin,
      source: resolvedSource,
      data: { source: 'oc-app-preview', type, payload },
    });
    act(() => {
      browser.window.dispatchEvent(event);
    });
  };

  return {
    dispatch,
    rerender: (nextProps: BridgeProbeProps) => {
      act(() => {
        root.render(React.createElement(Probe, nextProps));
      });
    },
    unmount: () => {
      act(() => {
        root.unmount();
      });
      iframe.remove();
      container.remove();
      void frameDom.happyDOM.close();
    },
  };
}

describe('usePreviewPostMessageBridge diagnostics recording', () => {
  beforeEach(() => {
    useAppStudioDiagnosticsStore.getState().resetDiagnosticsForTests();
    useAppStudioStore.setState({
      activeTargetDirectory: '/repo/app',
      activeSliceId: 'slice-active',
    });
  });

  test('normalizes runtime-error, sanitizes http-request with hosted previewOrigin, and skips internal requests', () => {
    const hostedOrigin = 'https://preview.hosted.example';
    const bridge = mountBridge({
      targetDirectory: '/repo/app',
      sliceId: 's1',
      previewOrigin: hostedOrigin,
      previewPath: '/checkout',
    });
    const scopeKey = buildDiagnosticsScopeKey('/repo/app', 's1');
    try {
      bridge.dispatch('https://evil.example', 'runtime-error', {
        kind: 'error',
        message: 'Should be ignored',
      });
      bridge.dispatch(
        hostedOrigin,
        'runtime-error',
        {
          kind: 'error',
          message: 'Wrong source should be ignored',
        },
        null,
      );
      bridge.dispatch(hostedOrigin, 'runtime-error', {
        kind: 'http-error',
        message: 'HTTP 500 from /api/orders',
        filename: 'http://127.0.0.1:5173/__app_preview/ws1/src/Checkout.tsx?t=123',
        lineno: 42,
        status: 500,
        url: `${hostedOrigin}/api/orders?apiKey=secret&page=2#hash`,
        route: '/checkout',
        timestamp: 1000,
      });
      bridge.dispatch(hostedOrigin, 'http-request', {
        method: 'get',
        url: `${hostedOrigin}/api/orders?token=abc&sessionId=xyz&page=2`,
        pathname: '/api/orders',
        sameOrigin: false,
        status: 200,
        ok: true,
        durationMs: 18,
        timestamp: 1001,
        route: '/checkout',
      });
      bridge.dispatch(hostedOrigin, 'http-request', {
        method: 'GET',
        url: 'https://thirdparty.example/webhook?sig=secret',
        pathname: '/webhook',
        sameOrigin: true,
        status: 201,
        ok: true,
        durationMs: 32,
        timestamp: 1002,
        route: '/checkout',
      });
      bridge.dispatch(hostedOrigin, 'http-request', {
        method: 'GET',
        url: `${hostedOrigin}/__vite_ping`,
        pathname: '/__vite_ping',
        sameOrigin: true,
        status: 200,
        ok: true,
        durationMs: 2,
        timestamp: 1003,
        route: '/checkout',
      });

      const state = useAppStudioDiagnosticsStore.getState();
      const errors = state.runtimeErrorsByScope[scopeKey] ?? EMPTY_RUNTIME_ERRORS;
      const requests = state.recordedRequestsByScope[scopeKey] ?? EMPTY_RECORDED_REQUESTS;

      expect(errors).toHaveLength(1);
      expect(errors[0]?.filename).toBe('src/Checkout.tsx');
      expect(errors[0]?.url).toBe('/api/orders?apiKey=[redacted]&page=2');
      expect(errors[0]?.route).toBe('/checkout');
      expect(errors[0]?.occurredAt).toBe(1000);

      expect(requests).toHaveLength(2);
      expect(requests[0]?.method).toBe('GET');
      expect(requests[0]?.sameOrigin).toBe(true);
      expect(requests[0]?.url).toBe('/api/orders?token=[redacted]&sessionId=[redacted]&page=2');
      expect(requests[1]?.sameOrigin).toBe(false);
      expect(requests[1]?.url).toBe('https://thirdparty.example/webhook?sig=[redacted]');
    } finally {
      bridge.unmount();
    }
  });

  test('normalizes /@fs/workspace worktree paths against targetDirectory', () => {
    const worktreeDir = '/workspace/.worktrees/shop-app/s1';
    const bridge = mountBridge({
      targetDirectory: worktreeDir,
      sliceId: 's1',
      previewOrigin: null,
      previewPath: '/orders',
    });
    const scopeKey = buildDiagnosticsScopeKey(worktreeDir, 's1');
    try {
      bridge.dispatch('https://studio.test', 'runtime-error', {
        kind: 'error',
        message: 'Worktree fs path error',
        filename: '/@fs/workspace/.worktrees/shop-app/s1/frontend/src/Orders.tsx?t=456',
        lineno: 12,
        route: '/orders',
        timestamp: 1500,
      });
      const errors =
        useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope[scopeKey] ??
        EMPTY_RUNTIME_ERRORS;
      expect(errors).toHaveLength(1);
      expect(errors[0]?.filename).toBe('frontend/src/Orders.tsx');
    } finally {
      bridge.unmount();
    }
  });

  test('respects explicit sliceId null and falls back to activeSliceId only when targetDirectory matches', () => {
    const bridge = mountBridge({
      targetDirectory: '/repo/app',
      sliceId: null,
      previewOrigin: null,
    });
    try {
      bridge.dispatch('https://studio.test', 'http-request', {
        method: 'GET',
        url: '/api/explicit-null',
        pathname: '/api/explicit-null',
        sameOrigin: true,
        status: 200,
        ok: true,
        durationMs: 5,
        timestamp: 2000,
        route: '/',
      });

      bridge.rerender({
        targetDirectory: '/repo/app',
        sliceId: undefined,
        previewOrigin: null,
      });
      bridge.dispatch('https://studio.test', 'http-request', {
        method: 'GET',
        url: '/api/matching-active',
        pathname: '/api/matching-active',
        sameOrigin: true,
        status: 200,
        ok: true,
        durationMs: 6,
        timestamp: 2001,
        route: '/',
      });

      bridge.rerender({
        targetDirectory: '/repo/other',
        sliceId: undefined,
        previewOrigin: null,
      });
      bridge.dispatch('https://studio.test', 'http-request', {
        method: 'GET',
        url: '/api/other-dir',
        pathname: '/api/other-dir',
        sameOrigin: true,
        status: 200,
        ok: true,
        durationMs: 7,
        timestamp: 2002,
        route: '/',
      });

      const recorded = useAppStudioDiagnosticsStore.getState().recordedRequestsByScope;
      expect(recorded['/repo/app::']?.map((entry) => entry.pathname)).toEqual(['/api/explicit-null']);
      expect(recorded['/repo/app::slice-active']?.map((entry) => entry.pathname)).toEqual([
        '/api/matching-active',
      ]);
      expect(recorded['/repo/other::']?.map((entry) => entry.pathname)).toEqual(['/api/other-dir']);
      expect(recorded['/repo/other::slice-active']).toBeUndefined();
    } finally {
      bridge.unmount();
    }
  });
});
