import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import {
  formatCaughtError,
  isAbortCause,
  normalizeStudioRoutePath,
  readSseBool,
  readSseString,
  stripSourceLineSuffix,
} from './appStudioUtils';
import { deriveStudioPrimaryCta, isStudioPreviewVerified } from './studioPrimaryCta';
import type { RequirementRowNode } from '@/components/app-studio/sidebar/projectRequirementModel';

const dom = new Window({ url: 'http://localhost:3000/' });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
};
const previous = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries(globals)) {
  previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { createRoot } = await import('react-dom/client');
const { appStudioApi } = await import('./apiClient');
const { runInsightsSchema } = await import('./apiSchemas');
const { useAppStudioRunInsights } = await import('@/hooks/useAppStudioRunInsights');

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = null;
  container?.remove();
  container = null;
});

afterAll(() => {
  for (const [key, desc] of previous.entries()) {
    if (desc) {
      Object.defineProperty(globalThis, key, desc);
    } else {
      delete (globalThis as Record<string, unknown>)[key];
    }
  }
  dom.happyDOM.close();
});

function makeReq(overrides: Partial<RequirementRowNode> = {}): RequirementRowNode {
  return {
    kind: 'requirement',
    sliceId: 'slice-1',
    title: 'Cart Coupon',
    requirement: 'Add coupon',
    track: 'feature',
    scope: 'fullstack',
    status: 'clarifying',
    lifecycle: 'clarifying',
    projectId: 'proj-1',
    projectDirectory: '/workspace/app',
    worktreeDir: '/workspace/.worktrees/app/slice-1',
    branch: 'fda/slice-1',
    sessionId: 'ses-1',
    prototypeReady: false,
    previewReady: false,
    previewDirty: false,
    fastVerifyPassed: false,
    deliveryGate: null,
    primaryCta: null,
    deepAcceptancePassed: false,
    startedAt: null,
    terminalAt: null,
    archived: false,
    ...overrides,
  };
}

describe('Task C2 decoupling utilities, CTA derivation, and deduplicated insights polling', () => {
  test('appStudioUtils normalizes routes, strips file:line suffixes, formats errors, and reads SSE fields', () => {
    expect(normalizeStudioRoutePath('https://example.com/orders/')).toBe('/orders');
    expect(normalizeStudioRoutePath('orders/')).toBe('/orders');
    expect(normalizeStudioRoutePath('')).toBe('/');
    expect(stripSourceLineSuffix('backend/app/routes.py:42:10')).toBe('backend/app/routes.py');
    expect(formatCaughtError(new Error('boom'), 'fallback')).toBe('boom');
    expect(formatCaughtError('', 'fallback')).toBe('fallback');
    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    expect(isAbortCause(abortErr)).toBe(true);
    expect(readSseString({ stage: 'verify' }, 'stage')).toBe('verify');
    expect(readSseBool({ passed: true }, 'passed')).toBe(true);
  });

  test('deriveStudioPrimaryCta blocks generate-code before S0 is confirmed and honors server primary_cta', () => {
    // Pre-S0 clarifying slice on spec tab must NOT show generate-code
    expect(
      deriveStudioPrimaryCta({
        activeChatScopeKind: 'requirement',
        activeSliceId: 'slice-1',
        activeTargetDir: '/workspace/.worktrees/app/slice-1',
        activeRequirementStatus: 'clarifying',
        activeReq: makeReq({ status: 'clarifying', lifecycle: 'clarifying' }),
        activeStageTab: 'spec',
        buildStatus: 'idle',
        isDeepAcceptanceRunning: false,
      }),
    ).toEqual({ kind: 'none' });

    // Once S0 is confirmed/sealed (lifecycle beyond clarifying), spec tab shows generate-code
    expect(
      deriveStudioPrimaryCta({
        activeChatScopeKind: 'requirement',
        activeSliceId: 'slice-1',
        activeTargetDir: '/workspace/.worktrees/app/slice-1',
        activeRequirementStatus: 'building',
        activeReq: makeReq({ status: 'building', lifecycle: 's2_sealed' }),
        activeStageTab: 'spec',
        buildStatus: 'idle',
        isDeepAcceptanceRunning: false,
      }),
    ).toEqual({ kind: 'generate-code' });

    // Server primary_cta override is honored
    expect(
      deriveStudioPrimaryCta({
        activeChatScopeKind: 'requirement',
        activeSliceId: 'slice-1',
        activeTargetDir: '/workspace/.worktrees/app/slice-1',
        activeRequirementStatus: 'building',
        activeReq: makeReq({ status: 'building', lifecycle: 's2_sealed', primaryCta: 'generate-architecture' }),
        activeStageTab: 'spec',
        buildStatus: 'idle',
        isDeepAcceptanceRunning: false,
      }),
    ).toEqual({ kind: 'generate-architecture' });

    // Gate 2: server primary_cta='generate-code' after S0 confirmation & spec-review pass
    // even while FDA lifecycle is still 'clarifying' (status promoted to 'building').
    expect(
      deriveStudioPrimaryCta({
        activeChatScopeKind: 'requirement',
        activeSliceId: 'slice-1',
        activeTargetDir: '/workspace/.worktrees/app/slice-1',
        activeRequirementStatus: 'building',
        activeReq: makeReq({ status: 'building', lifecycle: 'clarifying', primaryCta: 'generate-code' }),
        activeStageTab: 'spec',
        buildStatus: 'idle',
        isDeepAcceptanceRunning: false,
      }),
    ).toEqual({ kind: 'generate-code' });

    // Server primary_cta='running' shows running CTA on preview/spec tabs while agent works
    expect(
      deriveStudioPrimaryCta({
        activeChatScopeKind: 'requirement',
        activeSliceId: 'slice-1',
        activeTargetDir: '/workspace/.worktrees/app/slice-1',
        activeRequirementStatus: 'building',
        activeReq: makeReq({ status: 'building', lifecycle: 'clarifying', primaryCta: 'running' }),
        activeStageTab: 'preview',
        buildStatus: 'idle',
        isDeepAcceptanceRunning: false,
      }),
    ).toEqual({ kind: 'running' });

    // Pre-S0 clarifying slice with stale/invalid server primary_cta='generate-code' stays blocked
    expect(
      deriveStudioPrimaryCta({
        activeChatScopeKind: 'requirement',
        activeSliceId: 'slice-1',
        activeTargetDir: '/workspace/.worktrees/app/slice-1',
        activeRequirementStatus: 'clarifying',
        activeReq: makeReq({ status: 'clarifying', lifecycle: 'clarifying', primaryCta: 'generate-code' }),
        activeStageTab: 'spec',
        buildStatus: 'idle',
        isDeepAcceptanceRunning: false,
      }),
    ).toEqual({ kind: 'none' });

    // Once agent completes fast_api preview after an awaiting_agent_stage handoff, preview is verified
    // and primary CTA switches from generate-architecture to deep-acceptance.
    const previewReadyReq = makeReq({
      status: 'preview_ready',
      lifecycle: 'spec_sealed',
      previewReady: true,
      previewDirty: false,
      prototypeReady: true,
    });
    expect(isStudioPreviewVerified(previewReadyReq, 'awaiting_agent_stage')).toBe(true);
    expect(isStudioPreviewVerified(previewReadyReq, 'building')).toBe(false);
    expect(
      deriveStudioPrimaryCta({
        activeChatScopeKind: 'requirement',
        activeSliceId: 'slice-1',
        activeTargetDir: '/workspace/.worktrees/app/slice-1',
        activeRequirementStatus: 'preview_ready',
        activeReq: previewReadyReq,
        activeStageTab: 'preview',
        buildStatus: 'awaiting_agent_stage',
        isDeepAcceptanceRunning: false,
      }),
    ).toEqual({ kind: 'deep-acceptance' });
  });

  test('useAppStudioRunInsights deduplicates concurrent subscribers for the same (targetDir, sliceId)', async () => {
    const getInsightsSpy = spyOn(appStudioApi, 'getInsights').mockImplementation(async () =>
      runInsightsSchema.parse({
        schema_version: '1',
        slice_id: 'slice-dedup',
        lifecycle: 'verified',
        workflow_steps: [],
        attempts: [],
        eval_summary: null,
        quality_report: null,
        quality_report_summary: null,
        retro_ledger: {},
        retro_items: [],
        retro_counts_by_layer: {},
      }),
    );

    const Consumer: React.FC<{ id: string }> = ({ id }) => {
      const { status, data } = useAppStudioRunInsights({
        enabled: true,
        targetDirectory: '/workspace/.worktrees/app/slice-dedup',
        sliceId: 'slice-dedup',
      });
      return <div data-consumer={id}>{`${status}:${data?.sliceId ?? ''}`}</div>;
    };

    try {
      await act(async () => {
        root?.render(
          <>
            <Consumer id="card" />
            <Consumer id="pane" />
          </>,
        );
      });
      await act(async () => {
        for (let i = 0; i < 15; i += 1) {
          await Promise.resolve();
        }
      });

      expect(getInsightsSpy).toHaveBeenCalledTimes(1);
      expect(container?.querySelector('[data-consumer="card"]')?.textContent).toBe(
        'loaded:slice-dedup',
      );
      expect(container?.querySelector('[data-consumer="pane"]')?.textContent).toBe(
        'loaded:slice-dedup',
      );
    } finally {
      getInsightsSpy.mockRestore();
    }
  });

  test('useAppStudioRunInsights refetches immediately when followWorkflow finishes from busy to idle', async () => {
    let callCount = 0;
    const getInsightsSpy = spyOn(appStudioApi, 'getInsights').mockImplementation(async () => {
      callCount += 1;
      return runInsightsSchema.parse({
        schema_version: '1',
        slice_id: 'slice-turn-end',
        lifecycle: 'spec_sealed',
        preview_port: callCount >= 2 ? 42659 : null,
        workflow_steps: [],
        attempts: [],
        eval_summary: null,
        quality_report: null,
        quality_report_summary: null,
        retro_ledger: {},
        retro_items: [],
        retro_counts_by_layer: {},
      });
    });

    const Consumer: React.FC<{ followWorkflow: 'busy' | 'idle' }> = ({ followWorkflow }) => {
      const { status, data } = useAppStudioRunInsights({
        enabled: true,
        targetDirectory: '/workspace/.worktrees/app/slice-turn-end',
        sliceId: 'slice-turn-end',
        followWorkflow,
      });
      return <div data-port-view="true">{`${status}:${data?.previewPort ?? 'none'}`}</div>;
    };

    try {
      await act(async () => {
        root?.render(<Consumer followWorkflow="busy" />);
      });
      await act(async () => {
        for (let i = 0; i < 15; i += 1) {
          await Promise.resolve();
        }
      });
      expect(getInsightsSpy).toHaveBeenCalledTimes(1);
      expect(container?.querySelector('[data-port-view="true"]')?.textContent).toBe('loaded:none');

      await act(async () => {
        root?.render(<Consumer followWorkflow="idle" />);
      });
      await act(async () => {
        for (let i = 0; i < 15; i += 1) {
          await Promise.resolve();
        }
      });
      expect(getInsightsSpy).toHaveBeenCalledTimes(2);
      expect(container?.querySelector('[data-port-view="true"]')?.textContent).toBe('loaded:42659');
    } finally {
      getInsightsSpy.mockRestore();
    }
  });
});
