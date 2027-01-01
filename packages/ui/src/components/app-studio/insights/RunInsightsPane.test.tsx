import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { z } from 'zod';
import type { qualitySummary, runInsightsSchema, QualityReport } from '@/lib/app-studio/apiSchemas';
import type { Message, Session } from '@/lib/opencode/model';

const dom = new Window({ url: 'https://local.test/' });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  history: dom.history,
  localStorage: dom.localStorage,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLSelectElement: dom.HTMLSelectElement,
  HTMLButtonElement: dom.HTMLButtonElement,
  SVGElement: dom.SVGElement,
  Node: dom.Node,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
};

const previous = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries(globals)) {
  previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

for (const prop of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth'] as const) {
  Object.defineProperty(dom.HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  });
}

const DUMMY_SHA = 'a'.repeat(64);
const DUMMY_SHA_B = 'b'.repeat(64);
const DUMMY_SHA_C = 'c'.repeat(64);
const OUT_IGNITE_DIGEST = '1'.repeat(64);
const OUT_VERIFY_DIGEST = '2'.repeat(64);

const retroDecideBodySchema = z.object({
  target_dir: z.string(),
  action: z.enum(['apply', 'reject']),
  slice_id: z.string().optional(),
  note: z.string().optional(),
  yes: z.boolean().optional(),
});

interface MockRetroCandidate {
  id: string;
  layer: 'sut_knowledge' | 'agent_skill' | 'platform_engine';
  state:
    | 'proposed'
    | 'applied_observing'
    | 'verified_keep'
    | 'ineffective'
    | 'rolled_back'
    | 'rejected'
    | 'superseded'
    | 'reported';
  event: {
    layer: 'sut_knowledge' | 'agent_skill' | 'platform_engine';
    key: string;
    stage: string;
    module: string;
  };
  fingerprint: string;
  proposed_at_run_id: string;
  applied_at_run_id: string | null;
  applied_at: string | null;
  watch_fingerprints: string[];
  baseline_regressions: string[];
  observed_slice_ids: string[];
  observe_runs: number;
  artifact: { path: string; sha256: string; previous_sha256: null } | null;
  note: string;
  expected_delta?: { [key: string]: number };
}

interface MockInsightsMetric {
  key: string;
  group: 'readiness' | 'spec_quality' | 'implementation' | 'verification' | 'orchestration';
  kind: 'rate' | 'count' | 'duration';
  status: 'measured' | 'not_applicable' | 'unavailable';
  value: number | null;
  numerator: number | null;
  denominator: number | null;
  unit: 'ratio' | 'operations' | 'seconds';
  lower_is_better: boolean;
  reason: string | null;
  source_refs: string[];
}

function buildTwentyFiveEvalMetrics(): MockInsightsMetric[] {
  return [
    {
      key: 'ignition_ready_rate',
      group: 'readiness',
      kind: 'rate',
      status: 'measured',
      value: 1,
      numerator: 4,
      denominator: 4,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['.fda/runtime/ignition-receipt.json'],
    },
    {
      key: 'ignition_first_pass_rate',
      group: 'readiness',
      kind: 'rate',
      status: 'measured',
      value: 1,
      numerator: 1,
      denominator: 1,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'product_diff_hygiene_pass_rate',
      group: 'readiness',
      kind: 'rate',
      status: 'measured',
      value: 1,
      numerator: 1,
      denominator: 1,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'env_interruption_count',
      group: 'readiness',
      kind: 'count',
      status: 'measured',
      value: 0,
      numerator: 0,
      denominator: 1,
      unit: 'operations',
      lower_is_better: true,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'spec_review_first_pass_rate',
      group: 'spec_quality',
      kind: 'rate',
      status: 'measured',
      value: 1,
      numerator: 1,
      denominator: 1,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['.fda/reviews/cart-coupon/spec-review-round-1.json'],
    },
    {
      key: 'spec_review_rounds',
      group: 'spec_quality',
      kind: 'count',
      status: 'measured',
      value: 1,
      numerator: 1,
      denominator: 1,
      unit: 'operations',
      lower_is_better: true,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'spec_blocking_findings_caught',
      group: 'spec_quality',
      kind: 'count',
      status: 'measured',
      value: 2,
      numerator: 2,
      denominator: 1,
      unit: 'operations',
      lower_is_better: false,
      reason: null,
      source_refs: ['.fda/reviews/cart-coupon/spec-review-round-1.json'],
    },
    {
      key: 'post_seal_reconfirm_count',
      group: 'spec_quality',
      kind: 'count',
      status: 'measured',
      value: 0,
      numerator: 0,
      denominator: 1,
      unit: 'operations',
      lower_is_better: true,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'ut_pass_rate',
      group: 'implementation',
      kind: 'rate',
      status: 'measured',
      value: 0.9,
      numerator: 9,
      denominator: 10,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['.fda/ut-report.json'],
    },
    {
      key: 'ut_added_count',
      group: 'implementation',
      kind: 'count',
      status: 'measured',
      value: 4,
      numerator: 4,
      denominator: 1,
      unit: 'operations',
      lower_is_better: false,
      reason: null,
      source_refs: ['.fda/ut-report.json'],
    },
    {
      key: 'defs_lock_compliance_rate',
      group: 'implementation',
      kind: 'rate',
      status: 'measured',
      value: 1,
      numerator: 1,
      denominator: 1,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'impl_rounds',
      group: 'implementation',
      kind: 'count',
      status: 'measured',
      value: 2,
      numerator: 2,
      denominator: 1,
      unit: 'operations',
      lower_is_better: true,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'end_to_end_pass_rate',
      group: 'verification',
      kind: 'rate',
      status: 'measured',
      value: 0,
      numerator: 0,
      denominator: 1,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/verify-report.json'],
    },
    {
      key: 'backend_scenario_pass_rate',
      group: 'verification',
      kind: 'rate',
      status: 'measured',
      value: 0.666667,
      numerator: 2,
      denominator: 3,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/verify-report.json'],
    },
    {
      key: 'fullstack_scenario_pass_rate',
      group: 'verification',
      kind: 'rate',
      status: 'not_applicable',
      value: null,
      numerator: null,
      denominator: null,
      unit: 'ratio',
      lower_is_better: false,
      reason: 'This slice uses backend verification only.',
      source_refs: ['qa/.fda-run/verify-report.json'],
    },
    {
      key: 'scenario_executable_rate',
      group: 'verification',
      kind: 'rate',
      status: 'measured',
      value: 1,
      numerator: 3,
      denominator: 3,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/verify-report.json'],
    },
    {
      key: 'strict_span_match_rate',
      group: 'verification',
      kind: 'rate',
      status: 'unavailable',
      value: null,
      numerator: null,
      denominator: null,
      unit: 'ratio',
      lower_is_better: false,
      reason: 'No complete strict comparison for all executed mode traces.',
      source_refs: ['qa/.fda-run/verify-report.json'],
    },
    {
      key: 'full_run_completed_rate',
      group: 'orchestration',
      kind: 'rate',
      status: 'measured',
      value: 0,
      numerator: 0,
      denominator: 1,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'required_stages_sealed_rate',
      group: 'orchestration',
      kind: 'rate',
      status: 'measured',
      value: 0.75,
      numerator: 6,
      denominator: 8,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'stage_first_pass_rate',
      group: 'orchestration',
      kind: 'rate',
      status: 'measured',
      value: 0.5,
      numerator: 1,
      denominator: 2,
      unit: 'ratio',
      lower_is_better: false,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'total_delegations',
      group: 'orchestration',
      kind: 'count',
      status: 'measured',
      value: 3,
      numerator: 3,
      denominator: 1,
      unit: 'operations',
      lower_is_better: true,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'ui_heal_rounds',
      group: 'orchestration',
      kind: 'count',
      status: 'not_applicable',
      value: null,
      numerator: null,
      denominator: null,
      unit: 'operations',
      lower_is_better: true,
      reason: 'This slice uses backend verification only.',
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'budget_utilization_max',
      group: 'orchestration',
      kind: 'rate',
      status: 'measured',
      value: 0.4,
      numerator: 2,
      denominator: 5,
      unit: 'ratio',
      lower_is_better: true,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'active_execution_seconds',
      group: 'orchestration',
      kind: 'duration',
      status: 'measured',
      value: 125,
      numerator: 125,
      denominator: 1,
      unit: 'seconds',
      lower_is_better: true,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
    {
      key: 'wall_time_seconds',
      group: 'orchestration',
      kind: 'duration',
      status: 'measured',
      value: 310,
      numerator: 310,
      denominator: 1,
      unit: 'seconds',
      lower_is_better: true,
      reason: null,
      source_refs: ['qa/.fda-run/state.json'],
    },
  ];
}

function defaultRetroCandidates(): MockRetroCandidate[] {
  return [
    {
      id: `improvement-${'a'.repeat(24)}`,
      layer: 'sut_knowledge',
      state: 'proposed',
      event: {
        layer: 'sut_knowledge',
        key: 'coupons.missing_min_spend_invariant',
        stage: 'verify',
        module: 'coupons',
      },
      fingerprint: DUMMY_SHA,
      proposed_at_run_id: 'cart-coupon@run1',
      applied_at_run_id: null,
      applied_at: null,
      watch_fingerprints: [DUMMY_SHA],
      baseline_regressions: [],
      observed_slice_ids: [],
      observe_runs: 2,
      artifact: null,
      note: 'Record coupon minimum spend invariant in domain KB.',
      expected_delta: { strict_span_match_rate: 0.15, env_interruption_count: -0.15 },
    },
    {
      id: `improvement-${'b'.repeat(24)}`,
      layer: 'agent_skill',
      state: 'proposed',
      event: {
        layer: 'agent_skill',
        key: 'spec_author.empty_coupon_code',
        stage: 'spec',
        module: 'coupons',
      },
      fingerprint: DUMMY_SHA_B,
      proposed_at_run_id: 'cart-coupon@run1',
      applied_at_run_id: null,
      applied_at: null,
      watch_fingerprints: [DUMMY_SHA_B],
      baseline_regressions: [],
      observed_slice_ids: [],
      observe_runs: 2,
      artifact: null,
      note: 'Warn spec author to check blank coupon strings.',
    },
    {
      id: `improvement-${'c'.repeat(24)}`,
      layer: 'platform_engine',
      state: 'reported',
      event: {
        layer: 'platform_engine',
        key: 'verify_runner.otlp_flush_delay',
        stage: 'verify',
        module: 'engine',
      },
      fingerprint: DUMMY_SHA_C,
      proposed_at_run_id: 'cart-coupon@run1',
      applied_at_run_id: 'cart-coupon@run1',
      applied_at: '2026-12-14T10:15:00Z',
      watch_fingerprints: [DUMMY_SHA_C],
      baseline_regressions: [],
      observed_slice_ids: ['cart-coupon'],
      observe_runs: 2,
      artifact: {
        path: `qa/improvements/issues/improvement-${'c'.repeat(24)}.json`,
        sha256: DUMMY_SHA_C,
        previous_sha256: null,
      },
      note: 'Platform issue logged for OTLP span flush.',
    },
  ];
}

interface MockWorkflowStep {
  step_number: number;
  stage: string;
  label_zh: string;
  label_en: string;
  execution_kind: 'command' | 'agent' | 'gate';
  status: string;
  attempt_count: number;
  summary: string;
  error_summary?: string;
  route_decision?: string;
  output_refs: never[];
}

interface MockQualityIssue {
  issue_id: string;
  origin: string;
  category: string;
  status: 'resolved' | 'open' | 'dismissed';
  title: string;
  first_seen_cycle: number;
  first_seen_anchor: string;
  route?: string | null;
  resolved_in_cycle?: number | null;
  open_reason?: string | null;
  dismissal_reason?: string | null;
}

interface MockQualityReport {
  schema_version: string;
  slice_id: string;
  track: string;
  verified_commit_sha?: string | null;
  release_recommendation: 'ready' | 'conditional' | 'block';
  verdict_summary: string;
  verify_fix_cycles_used: number;
  max_verify_fix_cycles: number;
  exploration_executed: boolean;
  exploration_stop_reason: string;
  promoted_cases: string[];
  coverage_promoted_cases: string[];
  review_candidates: string[];
  issues: MockQualityIssue[];
  resolved_issue_count: number;
  open_issue_count: number;
  dismissed_issue_count: number;
  eval_metrics_path: string;
  recorded_at: string;
}

interface MockRetroFrictionEvent {
  layer: 'sut_knowledge' | 'agent_skill' | 'platform_engine';
  key: string;
  stage: string;
  module: string;
}

interface MockRetroPattern {
  fingerprint: string;
  event: MockRetroFrictionEvent;
  occurrences: number;
  distinct_slices: string[];
  promotion_suggested: boolean;
}

interface MockRetroHotspot {
  module: string;
  distinct_slices: string[];
  issue_classes: string[];
}

interface MockRetroRecord {
  schema_version: string;
  slice_id: string;
  summary: {
    schema_version: string;
    slice_id: string;
    verified_commit_sha: string;
    verified_at: string;
    stage_attempts: { [stage: string]: number };
    stage_seconds: { [stage: string]: number };
    friction_events: MockRetroFrictionEvent[];
  };
  episodic?: {
    run_id: string;
    ingested: boolean;
    ingested_runs: number;
    hotspots: MockRetroHotspot[];
    patterns: MockRetroPattern[];
    promotion_suggested_fingerprints: string[];
  };
  knowledge_paths: string[];
  baseline_paths: string[];
  improvements: MockRetroCandidate[];
}

type MockInsightFields = Partial<Omit<z.input<typeof runInsightsSchema>, 'quality_report_summary' | 'next_role_brief'>> & {
  quality_report_summary?: Partial<z.input<typeof qualitySummary>>;
  next_role_brief?: { instruction: string };
};

interface MockInsightsState {
  keepRequirement?: boolean;
  getCalls: Array<{ targetDir: string | null; sliceId: string | null }>;
  decideCalls: Array<{ candidateId: string; body: z.infer<typeof retroDecideBodySchema> }>;
  candidates: MockRetroCandidate[];
  qualityReport: MockQualityReport | null;
  testRuns?: unknown[];
  insightFields?: MockInsightFields;
  qualityBaselineProgress: Record<string, string>;
  retroRecord: MockRetroRecord | null;
  retroPatterns: MockRetroPattern[];
  retroHotspots: MockRetroHotspot[];
  customSteps: MockWorkflowStep[] | null;
  holdInsightsUntilRelease: boolean;
  releaseInsights: (() => void) | null;
  abortedSignalsCount: number;
  holdDecideUntilRelease: boolean;
  releaseDecide: (() => void) | null;
  decideErrorMessage: string | null;
  decideErrorStatus?: number;
  getErrorMessage: string | null;
}

const mockState: MockInsightsState = {
  getCalls: [],
  decideCalls: [],
  candidates: defaultRetroCandidates(),
  qualityReport: null,
  qualityBaselineProgress: {},
  retroRecord: null,
  retroPatterns: [],
  retroHotspots: [],
  customSteps: null,
  holdInsightsUntilRelease: false,
  releaseInsights: null,
  abortedSignalsCount: 0,
  holdDecideUntilRelease: false,
  releaseDecide: null,
  decideErrorMessage: null,
  getErrorMessage: null,
};

function resetMockState(): void {
  mockState.keepRequirement = false;
  mockState.getCalls = [];
  mockState.decideCalls = [];
  mockState.candidates = defaultRetroCandidates();
  mockState.qualityReport = null;
  mockState.testRuns = undefined;
  mockState.insightFields = undefined;
  mockState.qualityBaselineProgress = {};
  mockState.retroRecord = null;
  mockState.retroPatterns = [];
  mockState.retroHotspots = [];
  mockState.customSteps = null;
  mockState.holdInsightsUntilRelease = false;
  mockState.releaseInsights = null;
  mockState.abortedSignalsCount = 0;
  mockState.holdDecideUntilRelease = false;
  mockState.releaseDecide = null;
  mockState.decideErrorMessage = null;
  mockState.decideErrorStatus = undefined;
  mockState.getErrorMessage = null;
}

const stateWaiters = new Set<() => void>();
function notifyWaiters(): void {
  for (const waiter of stateWaiters) {
    waiter();
  }
}

function buildInsightsResponse(sliceId: string | null, targetDir: string | null) {
  const isBilling = Boolean(targetDir?.includes('billing-ws') || sliceId === 'billing-ws');
  if (isBilling) {
    return {
      schema_version: '1',
      slice_id: 'billing-ws',
      lifecycle: 'finalized',
      workflow_steps: mockState.customSteps ?? [
        {
          step_number: 1,
          stage: 'ignite',
          label_zh: '环境点火',
          label_en: 'Environment ignition',
          execution_kind: 'command',
          status: 'passed',
          attempt_count: 1,
          summary: 'Billing env ready',
          output_refs: [],
        },
        {
          step_number: 2,
          stage: 'evolve',
          label_zh: '演进与交付',
          label_en: 'Delivery',
          execution_kind: 'gate',
          status: 'passed',
          attempt_count: 1,
          summary: 'Billing slice finalized',
          output_refs: [],
        },
      ],
      attempts: [
        {
          order: 1,
          role: 'billing-agent',
          stage: 'implement',
          session_id: 'ses-billing-1',
          state: 'completed',
          started_at: '2026-12-14T11:00:00Z',
          finished_at: '2026-12-14T11:01:30Z',
          error_summary: null,
        },
      ],
      eval_summary: null,
      retro_ledger: {
        schema_version: '1',
        candidates: [],
        rejected_cooldowns: [],
        verified_slice_ids: ['billing-ws'],
        latest_run_id: 'billing-ws@run1',
      },
      retro_items: [],
      retro_counts_by_layer: { sut_knowledge: 0, agent_skill: 0, platform_engine: 0 },
    };
  }

  const counts = { sut_knowledge: 0, agent_skill: 0, platform_engine: 0 };
  for (const c of mockState.candidates) {
    counts[c.layer] += 1;
  }

  return {
    schema_version: '1',
    slice_id: sliceId ?? 'cart-coupon',
    lifecycle: 'paused',
    quality_baseline_progress: mockState.qualityBaselineProgress,
    workflow_steps: mockState.customSteps ?? [
      {
        step_number: 1,
        stage: 'ignite',
        label_zh: '环境点火',
        label_en: 'Environment ignition',
        execution_kind: 'command',
        status: 'passed',
        attempt_count: 1,
        max_rounds: null,
        started_at: '2026-12-14T09:50:00Z',
        ended_at: '2026-12-14T09:50:12Z',
        summary: 'PG baseline ready',
        output_refs: [
          {
            output_id: OUT_IGNITE_DIGEST,
            kind: 'ignition',
            logical_path: '.fda/runtime/ignition-receipt.json',
            digest: OUT_IGNITE_DIGEST,
            step_number: 1,
          },
        ],
      },
      {
        step_number: 2,
        stage: 'clarify',
        label_zh: '需求澄清',
        label_en: 'Clarify',
        execution_kind: 'agent',
        status: 'passed',
        attempt_count: 1,
        started_at: '2026-12-14T09:50:12Z',
        ended_at: '2026-12-14T09:50:42Z',
        summary: 'Clarify confirmed',
        output_refs: [],
      },
      {
        step_number: 3,
        stage: 'skeleton',
        label_zh: '立骨架',
        label_en: 'Skeleton',
        execution_kind: 'agent',
        status: 'passed',
        attempt_count: 1,
        started_at: '2026-12-14T09:50:42Z',
        ended_at: '2026-12-14T09:51:12Z',
        summary: 'Skeleton locked',
        output_refs: [],
      },
      {
        step_number: 4,
        stage: 'spec',
        label_zh: '生成流程图',
        label_en: 'Specification',
        execution_kind: 'agent',
        status: 'passed',
        attempt_count: 1,
        started_at: '2026-12-14T09:51:12Z',
        ended_at: '2026-12-14T09:51:50Z',
        summary: '3 vertical scenarios sealed',
        output_refs: [],
      },
      {
        step_number: 5,
        stage: 'implement',
        label_zh: '写代码',
        label_en: 'Implement',
        execution_kind: 'agent',
        status: 'passed',
        attempt_count: 2,
        max_rounds: 3,
        latest_session_id: 'ses-impl-2',
        started_at: '2026-12-14T09:52:00Z',
        ended_at: '2026-12-14T09:54:00Z',
        summary: 'UT 9/10 passed',
        output_refs: [],
      },
      {
        step_number: 6,
        stage: 'verify',
        label_zh: '跑封存用例',
        label_en: 'Independent verification',
        execution_kind: 'command',
        status: 'failed',
        command_runs: [
          { started_at: '2026-12-14T09:53:00Z', ended_at: '2026-12-14T09:53:04Z', passed: false },
          { started_at: '2026-12-14T09:54:00Z', ended_at: '2026-12-14T09:54:25Z', passed: false },
        ],
        attempt_count: 1,
        started_at: '2026-12-14T09:54:00Z',
        ended_at: '2026-12-14T09:54:25Z',
        summary: '1/3 scenarios failed in verify',
        error_summary: 'Assertion failed at step s2 in coupons.case.yaml',
        route_decision: 'fix_code',
        output_refs: [
          {
            output_id: OUT_VERIFY_DIGEST,
            kind: 'verify',
            logical_path: 'qa/.fda-run/verify-report.json',
            digest: OUT_VERIFY_DIGEST,
            step_number: 6,
          },
        ],
      },
      {
        step_number: 7,
        stage: 'evolve',
        label_zh: '演进与交付',
        label_en: 'Delivery',
        execution_kind: 'gate',
        status: 'waiting',
        attempt_count: 0,
        summary: 'Awaiting verify pass before finalize',
        error_summary: 'Gate paused: pending fix_code round',
        output_refs: [],
      },
    ],
    attempts: [
      {
        order: 1,
        role: 'backend-implementer',
        stage: 'implement',
        session_id: 'ses-impl-1',
        state: 'failed',
        started_at: '2026-12-14T09:52:00Z',
        finished_at: '2026-12-14T09:52:45Z',
        error_summary: 'Missing alembic revision for coupons table /private/worktree/key Bearer sensitive-value',
      },
      {
        order: 2,
        role: 'backend-implementer',
        stage: 'implement',
        session_id: 'ses-impl-2',
        state: 'completed',
        started_at: '2026-12-14T09:53:00Z',
        finished_at: '2026-12-14T09:54:00Z',
        error_summary: null,
      },
    ],
    eval_summary: {
      schema_version: '1',
      eval_version: 'fda-eval-tier1-v1',
      slice_id: sliceId ?? 'cart-coupon',
      track: 'feature',
      verify_mode: 'backend',
      verify_mode_known: true,
      lifecycle: 'paused',
      computed_at: '2026-12-14T09:54:30Z',
      state_digest: DUMMY_SHA,
      evidence_digest: DUMMY_SHA_B,
      source_path: 'qa/.fda-run/eval-metrics.json',
      overall: {
        measured: 22,
        not_applicable: 2,
        unavailable: 1,
        passed_scenarios: 2,
        failed_scenarios: 1,
        not_reached_scenarios: 0,
        total_scenarios: 3,
        unknown_scenarios: 0,
        issue_breakdown: {
          l0_env: 0,
          l1_adapter: 0,
          l2_spec: 0,
          l3_code: 1,
          unknown: 0,
        },
      },
      metrics: buildTwentyFiveEvalMetrics(),
    },
    retro_ledger: {
      schema_version: '1',
      candidates: mockState.candidates,
      rejected_cooldowns: [
        {
          fingerprint: DUMMY_SHA_C,
          candidate_id: `improvement-${'d'.repeat(24)}`,
          resume_after_slice_count: 5,
          reason: 'Deferred until coupon refactor lands',
        },
      ],
      verified_slice_ids: ['cart-coupon'],
      latest_run_id: 'cart-coupon@run1',
    },
    retro_items: mockState.candidates,
    retro_counts_by_layer: counts,
    quality_report: mockState.qualityReport,
    quality_report_summary: mockState.testRuns ? { test_runs: mockState.testRuns } : null,
    retro_record: mockState.retroRecord,
    retro_patterns: mockState.retroPatterns,
    retro_hotspots: mockState.retroHotspots,
    ...mockState.insightFields,
  };
}

const testProjectId = 'proj-shop';

let qualityFixture: {
  diagnosis?: 'repair_adapter' | 'fix_code' | 'failed' | 'stale' | 'retry_analysis';
  analyzed?: boolean;
  round?: number;
  missing?: boolean;
  conditional?: boolean;
  approved?: boolean;
  stale?: boolean;
  refused?: boolean;
  afterDecision?: 'changed' | 'sealed' | 'environment_pause';
  lostApproval?: boolean;
  waiting?: boolean;
  dispatched?: boolean;
  implemented?: boolean;
  saved: boolean;
  submissions: unknown[];
} | null = null;
async function handleMockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, 'https://local.test/');

  if (url.pathname === '/api/session-warming') {
    return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
  }
  if (url.pathname === '/api/config/settings') {
    return Response.json({
      projects: [{ id: testProjectId, path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: testProjectId,
      homeDirectory: '/workspace',
      lastDirectory: '/workspace/shop-app',
    });
  }
  if (url.pathname.endsWith('/location') || url.pathname === '/api/opencode/path') {
    return Response.json({ directory: '/workspace/shop-app', project: { directory: '/workspace/shop-app' } });
  }
  if (url.pathname.endsWith('/home')) {
    return Response.json({ home: '/workspace', chatsRoot: '/workspace/chats' });
  }
  if (url.pathname === '/api/opencode/session' || url.pathname.endsWith('/session')) {
    return Response.json({ data: [] });
  }
  if (url.pathname === '/api/fs/list') {
    return Response.json({ entries: [{ name: 'package.json', isFile: true }] });
  }
  if (qualityFixture && url.pathname.endsWith('/issue-decisions')) {
    qualityFixture.submissions.push(JSON.parse(String(init?.body)));
    if (qualityFixture.diagnosis && !qualityFixture.analyzed) return Response.json({
      ok: true, slice_id: 'cart-coupon', report_sha256: 'a'.repeat(64),
      dispatch_id: null, fix_now: [], action: 'diagnose', diagnosis_round: 1, diagnosis_id: 'e'.repeat(64), diagnosis_ids: ['fix-3'],
    });
    if (qualityFixture.refused) return Response.json({
      code: 'validation_error', error: 'Selected issues require diagnosed repair targets',
    }, { status: 422 });
    if (qualityFixture.stale) return Response.json({ error: 'Stale quality report' }, { status: 422 });
    if (qualityFixture.conditional) {
      qualityFixture.saved = true;
      return Response.json({
        ok: true,
        slice_id: 'cart-coupon',
        report_sha256: 'a'.repeat(64),
        dispatch_id: null,
        fix_now: [],
      });
    }
    qualityFixture.waiting = true;
    return Response.json({
      ok: true,
      slice_id: 'cart-coupon',
      report_sha256: 'a'.repeat(64),
      dispatch_id: 'c'.repeat(64),
      action: qualityFixture.diagnosis === 'repair_adapter' ? 'repair_adapter' : undefined,
      fix_now: ['fix-3'],
    });
  }
  if (qualityFixture && url.pathname.endsWith('/report-approve')) {
    qualityFixture.submissions.push(JSON.parse(String(init?.body)));
    qualityFixture.approved = true;
    if (qualityFixture.lostApproval) throw new Error('lost response');
    return Response.json({ ok: true, report_sha256: 'b'.repeat(64) });
  }
  if (url.pathname === '/api/fda/projects/requirements') {
    if (qualityFixture || mockState.keepRequirement)
      return Response.json(useAppStudioStore.getState().requirementsByProject['/workspace/shop-app']);
    return Response.json({
      schema_version: '1',
      project_dir: '/workspace/shop-app',
      project_name: 'shop-app',
      worktrees_bucket: '/workspace/.worktrees/shop-app',
      active: [],
      archived: [],
    });
  }
  if (url.pathname === '/api/app-studio/preview/targets') {
    return Response.json({ targets: [] });
  }

  if (url.pathname === '/api/fda/studio/insights') {
    const targetDir = url.searchParams.get('targetDir');
    const sliceId = url.searchParams.get('sliceId');
    mockState.getCalls.push({ targetDir, sliceId });

    const signal = init?.signal;
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          mockState.abortedSignalsCount += 1;
          notifyWaiters();
        },
        { once: true },
      );
    }

    if (mockState.holdInsightsUntilRelease) {
      await new Promise<void>((resolve) => {
        if (signal?.aborted) {
          resolve();
          return;
        }
        const onAbort = () => resolve();
        signal?.addEventListener('abort', onAbort, { once: true });
        mockState.releaseInsights = () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        };
      });
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
    }

    if (mockState.getErrorMessage) {
      return Response.json({ error: mockState.getErrorMessage }, { status: 500 });
    }
    if (qualityFixture) {
      const { saved, waiting, conditional, approved, afterDecision } = qualityFixture;
      const sealed = saved || (waiting && afterDecision === 'sealed');
      const round_number = qualityFixture.round ?? (saved ? 2 : 1);
      return Response.json({
        ...buildInsightsResponse(sliceId, targetDir),
        lifecycle: qualityFixture.diagnosis ? 'active' : 'paused',
        diagnosis_round: qualityFixture.analyzed ? 1 : null,
        diagnosis_route: qualityFixture.analyzed ? qualityFixture.diagnosis : undefined,
        pending_action: waiting && qualityFixture.diagnosis === 'repair_adapter'
          ? {kind: 'awaiting_agent_stage', target_role:'troubleshooter'}
          : waiting && afterDecision !== 'environment_pause'
          ? { kind: 'repair_selected_issues', target_role: 'implement' } : null,
        implementation_round: qualityFixture.dispatched ? 2 : 1,
        attempts: qualityFixture.analyzed ? [
          {order: 2, role: 'troubleshooter', stage: 'issue-analysis', session_id:'diag',
            state: qualityFixture.diagnosis === 'failed' ? 'failed' : 'completed', started_at: '2026-12-14T09:52:00Z'},
          ...(qualityFixture.implemented ? [{order:3,role:'troubleshooter',stage:'verify',session_id:'ui',
            state:'completed',started_at:'2026-12-14T09:57:00Z'}] : []),
        ] : (qualityFixture.implemented ? [1, 2] : [1]).map((order) => ({
          order, role: 'implement', stage: 'implement', session_id: 'impl-' + order,
          state: 'completed', started_at: '2026-12-14T09:52:00Z',
        })),
        quality_report: qualityFixture.missing ? null : {
          slice_id: sliceId,
          round_number,
          verdict_summary: conditional ? 'Open issues require human release review.' : saved ? 'Retested' : 'Early block',
          release_recommendation: conditional ? 'conditional' : saved ? 'ready' : 'block',
          issues: ['known-1', 'dismiss-2', 'fix-3'].map((issue_id) => ({
            issue_id,
            title: 'Example',
            origin: 'openapi_fuzz',
            status: saved ? 'resolved' : 'open',
            first_seen_anchor: 'GET /orders',
            retest: saved ? 'passed' : null,
          })),
        },
        quality_report_summary: qualityFixture.missing ? null : {
          round_number,
          collected_tests: 5, passed_tests: 3, failed_tests: 1, skipped_tests: 1,
          quality_metrics: { new_count: 0, existing_count: 2 },
          test_runs: [{ family: 'baseline', status: 'failed', duration_ms: 231 }],
          approved,
          mandatory_passed: Boolean(conditional || saved),
          history: [
            {
              role: 'implement',
              model: 'model-a',
              lifetime: { fixed_rate: { samples: 30, value: 0.8 } },
              recent: { fixed_rate: { samples: 0, value: null } },
            },
          ],
          recommendations: conditional ? [{
            horizon: 'before_release', action: '请人工确认覆盖边界与停机原因后再批准发布。',
          }] : [],
          report_sha256: (saved || (waiting && afterDecision === 'changed') ? 'b' : 'a').repeat(64),
          closure_state: sealed ? 'sealed' : waiting ? 'repair_required' : 'awaiting_decision',
          awaiting_decision: !saved && !waiting,
          sealed,
          families: [{ family: 'fuzz', collected: 25, passed: 24, failed: 1, skipped: 0, warnings: 1 }],
        },
      });
    }
    return Response.json(buildInsightsResponse(sliceId, targetDir));
  }

  const decideMatch = /^\/api\/fda\/studio\/retro\/([^/]+)\/decide$/.exec(url.pathname);
  if (decideMatch) {
    const candidateId = decodeURIComponent(decideMatch[1] ?? '');
    const parsed = retroDecideBodySchema.parse(JSON.parse(String(init?.body ?? '{}')));
    mockState.decideCalls.push({ candidateId, body: parsed });

    if (mockState.holdDecideUntilRelease) {
      await new Promise<void>((resolve) => {
        mockState.releaseDecide = resolve;
      });
    }

    if (mockState.decideErrorMessage) {
      return Response.json({ ok: false, error: mockState.decideErrorMessage }, { status: mockState.decideErrorStatus ?? 422 });
    }

    const nextState = parsed.action === 'apply' ? 'applied_observing' : 'rejected';
    mockState.candidates = mockState.candidates.map((cand) =>
      cand.id === candidateId
        ? {
            ...cand,
            state: cand.layer === 'platform_engine' && parsed.action === 'apply' ? 'reported' : nextState,
            applied_at_run_id: parsed.action === 'apply' ? 'cart-coupon@run1' : cand.applied_at_run_id,
            applied_at: parsed.action === 'apply' ? '2026-12-14T10:30:00Z' : cand.applied_at,
            artifact:
              parsed.action === 'apply'
                ? {
                    path:
                      cand.layer === 'sut_knowledge'
                        ? `knowledge/adr/${cand.id}.md`
                        : `qa/improvements/drafts/${cand.id}.patch`,
                    sha256: DUMMY_SHA,
                    previous_sha256: null,
                  }
                : cand.artifact,
            note: parsed.note ?? cand.note,
          }
        : cand,
    );
    return Response.json({
      ok: true,
      candidate_id: candidateId,
      status: nextState,
      ledger: { schema_version: '1', candidates: mockState.candidates },
    });
  }

  return Response.json({ ok: true });
}

const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  try {
    return await handleMockFetch(input, init);
  } finally {
    queueMicrotask(notifyWaiters);
  }
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { HostedDesktop } = await import('../host/HostedDesktop');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const { useAppStudioStageStore, resolvePreviewWorkspaceKey } = await import('@/stores/useAppStudioStageStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { OpenCode } = await import('@opencode/client');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { createProjectIdFromPath } = await import('@/lib/projectId');
const resolvedProjectId = createProjectIdFromPath('/workspace/shop-app') ?? 'proj-shop';
const { AppStudioStage } = await import('../AppStudioStage');
const { RunInsightsPane } = await import('./RunInsightsPane');
const { RequirementWorkflowCard } = await import('../chat-cards/RequirementWorkflowCard');

let mountedRoot: Root | null = null;
let container: HTMLDivElement | null = null;

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 40; i += 1) {
      await Promise.resolve();
    }
  });
}

async function waitForCondition(predicate: () => boolean): Promise<void> {
  for (let pass = 0; pass < 40; pass += 1) {
    if (predicate()) return;
    await act(async () => {
      await Promise.resolve();
    });
  }
  while (!predicate()) {
    await new Promise<void>((resolve) => {
      let settled = false;
      let observer: MutationObserver | null = null;
      let unsubApp: (() => void) | null = null;
      let unsubStage: (() => void) | null = null;
      const cleanup = () => {
        stateWaiters.delete(wake);
        unsubApp?.();
        unsubStage?.();
        observer?.disconnect();
      };
      const wake = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      unsubApp = useAppStudioStore.subscribe(wake);
      unsubStage = useAppStudioStageStore.subscribe(wake);
      if (container) {
        const mutationObserver = new MutationObserver(wake);
        observer = mutationObserver;
        mutationObserver.observe(container, { childList: true, subtree: true, attributes: true });
      }
      stateWaiters.add(wake);
    });
    await act(async () => {
      for (let i = 0; i < 10; i += 1) {
        await Promise.resolve();
      }
    });
  }
}

function mount(element: React.ReactElement): void {
  act(() => {
    mountedRoot?.render(
      <I18nProvider>
        <TooltipProvider>{element}</TooltipProvider>
      </I18nProvider>,
    );
  });
}

function setupStudioContext(overrides?: {
  targetDirectory?: string;
  sliceId?: string;
  mainSessionId?: string | null;
  backend?: boolean;
  verified?: boolean;
  fastPassed?: boolean;
  dirty?: boolean;
}): void {
  const targetDir = overrides?.targetDirectory ?? '/workspace/.worktrees/shop-app/cart-coupon';
  const sliceId = overrides?.sliceId ?? 'cart-coupon';
  const mainSessionId = overrides?.mainSessionId ?? 'ses-cart-main';

  useProjectsStore.setState({
    projects: [{ id: resolvedProjectId, path: '/workspace/shop-app', label: 'shop-app' }],
    activeProjectId: resolvedProjectId,
  });
  useAppStudioStore.setState({
    activeStageTab: 'insights',
    activeProjectId: resolvedProjectId,
    activeTargetDirectory: targetDir,
    activeSliceId: sliceId,
    activeRequirementTitle: '购物车优惠券',
    activeRequirementStatus: 'needs_attention',
    activeChatScopeKind: 'requirement',
    requirementsByProject: {
      '/workspace/shop-app': {
        schema_version: '1',
        project_dir: '/workspace/shop-app',
        project_name: 'shop-app',
        worktrees_bucket: '/workspace/.worktrees/shop-app',
        active: [
          {
            slice_id: sliceId,
            title: '购物车优惠券',
            requirement: '增加优惠券满减与状态同步',
            track: 'feature',
            scope: overrides?.backend ? 'backend' : 'fullstack',
            status: 'needs_attention',
            lifecycle: 'paused',
            worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
            branch: `slice/${sliceId}`,
            main_session_id: mainSessionId,
            prototype_ready: false,
            preview_ready: false,
            preview_dirty: Boolean(overrides?.dirty),
            fast_verify_passed: Boolean(overrides?.fastPassed),
            deep_acceptance_passed: Boolean(overrides?.verified),
            archived: false,
          },
        ],
        archived: [],
      },
    },
  });
}

function makeMockSession(input: {
  id: string;
  parentID?: string;
  directory: string;
  cost: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  cacheRead: number;
  cacheWrite: number;
}): Session {
  return {
    id: input.id,
    parentID: input.parentID,
    projectID: resolvedProjectId,
    directory: input.directory,
    title: input.id,
    cost: input.cost,
    tokens: {
      input: input.inputTokens,
      output: input.outputTokens,
      reasoning: input.reasoningTokens,
      cache: { read: input.cacheRead, write: input.cacheWrite },
    },
    time: { created: 1000, updated: 2000 },
  };
}

describe('RunInsightsPane', () => {
  beforeEach(() => {
    resetMockState();
    useAppStudioStore.getState().resetStudioStateForTests();
    useAppStudioStageStore.getState().resetStageStateForTests();
    useGlobalSessionsStore.getState().applySnapshot([], [], 'ready');
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
    setupStudioContext();
    const div = document.createElement('div');
    document.body.appendChild(div);
    container = div;
    mountedRoot = createRoot(div);
  });

  afterEach(async () => {
    if (mountedRoot) {
      await act(async () => {
        mountedRoot?.unmount();
      });
      mountedRoot = null;
    }
    container?.remove();
    container = null;
  });

  afterAll(() => {
    fetchSpy.mockRestore();
    for (const [key, descriptor] of previous.entries()) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    void dom.happyDOM.close();
  });

  test('keeps preview and baseline independent', async () => {
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    const { parseRunInsightsPayload } = await import('@/hooks/useAppStudioRunInsights');
    const response = buildInsightsResponse('cart-coupon', '/sample');
    const data = parseRunInsightsPayload(runInsightsSchema.parse({
      ...response,
      preview_checks: { api: 'passed' },
      quality_baseline_progress: { api: 'failed' },
      implementation_round: 2,
      pending_action: { kind: 'run_explore' },
      next_role_brief: { instruction: 'PRIVATE_INSTRUCTION' },
    }));
    expect([data.previewChecks.api, data.baselineChecks.api, data.implementationRound, data.pendingKind])
      .toEqual(['passed', 'failed', 2, 'run_explore']);
    expect(data.hasExploreBrief).toBe(true);
    expect(JSON.stringify(data)).not.toContain('PRIVATE_INSTRUCTION');
    expect(parseRunInsightsPayload(runInsightsSchema.parse(response))).toMatchObject({
      previewChecks: {}, baselineChecks: {}, implementationRound: 0, pendingKind: null, hasExploreBrief: false,
    });
    expect(parseRunInsightsPayload(runInsightsSchema.parse({
      ...response, pending_action: { kind: null }, next_role_brief: null,
    }))).toMatchObject({ pendingKind: null, hasExploreBrief: false });
    expect(runInsightsSchema.safeParse({ ...response, next_role_brief: 'invalid' }).success).toBe(false);
  });

  test('late response stays scoped when two worktrees share a slice', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    let releaseA!: () => void;
    const pendingA = new Promise<void>((resolve) => { releaseA = resolve; });
    const get = spyOn(appStudioApi, 'getInsights').mockImplementation(async (directory, sliceId) => {
      if (directory === '/a') await pendingA;
      const issue = directory === '/a' ? 'A_ONLY_ISSUE' : 'B_ONLY_ISSUE';
      return runInsightsSchema.parse({
        ...buildInsightsResponse(sliceId ?? null, directory),
        quality_report: { slice_id: sliceId, issues: [{ issue_id: issue, title: issue }] },
      });
    });
    try {
      setupStudioContext({ targetDirectory: '/a' });
      useAppStudioStore.getState().setActiveInsightsSection('report');
      mount(<RunInsightsPane />);
      expect(get.mock.calls[0]?.slice(0, 2)).toEqual(['/a', 'cart-coupon']);
      await act(async () => { useAppStudioStore.setState({ activeTargetDirectory: '/b' }); });
      expect(get.mock.calls[1]?.slice(0, 2)).toEqual(['/b', 'cart-coupon']);
      expect(container?.textContent).toContain('B_ONLY_ISSUE');
      await act(async () => { releaseA(); });
      expect(container?.textContent).not.toContain('A_ONLY_ISSUE');
      expect(container?.textContent).toContain('B_ONLY_ISSUE');
    } finally {
      get.mockRestore();
    }
  });

  test('a failed refresh cannot authorize a decision from retained insights', async () => {
    useAppStudioStore.getState().setActiveInsightsSection('retro');
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    mockState.holdInsightsUntilRelease = true;
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(container?.querySelector<HTMLButtonElement>('[data-retro-apply]')?.disabled).toBe(true);
    mockState.holdInsightsUntilRelease = false;
    mockState.getErrorMessage = 'temporarily unavailable';
    await act(async () => { mockState.releaseInsights?.(); });
    expect(container?.querySelector('[data-run-insights-error]')).not.toBeNull();
    const apply = container?.querySelector<HTMLButtonElement>('[data-retro-apply]');
    expect(apply?.disabled).toBe(true);
    await act(async () => { apply?.click(); });
    expect(mockState.decideCalls).toHaveLength(0);
  });

  for (const conditional of [false, true]) {
    test(`requirements loading or failure freezes ${conditional ? 'approval' : 'issue decisions'} and suggestions until retry`, async () => {
      const { appStudioApi } = await import('@/lib/app-studio/apiClient');
      const load = spyOn(appStudioApi, 'getProjectRequirements');
      let rejectLoad!: (error: Error) => void;
      const pending = new Promise<never>((_, reject) => { rejectLoad = reject; });
      qualityFixture = { saved: conditional, conditional, submissions: [] };
      const control = () => container?.querySelector<HTMLSelectElement | HTMLTextAreaElement>(conditional ? 'textarea' : 'select');
      try {
        useAppStudioStore.getState().setActiveInsightsSection('report');
        mount(<RunInsightsPane />);
        await flushMicrotasks();
        expect(control()?.disabled).toBe(false);
        load.mockImplementationOnce(() => pending);
        await act(async () => { void useAppStudioStore.getState().loadProjectRequirements('/workspace/shop-app', { force: true }); });
        expect(control()?.disabled).toBe(true);
        await act(async () => { rejectLoad(new Error('unavailable /private/worktree')); });
        expect(control()?.disabled).toBe(true);
        expect(container?.textContent).not.toContain('/private/worktree');
        await act(async () => { useAppStudioStore.getState().setActiveInsightsSection('retro'); });
        const apply = () => container?.querySelector<HTMLButtonElement>('[data-retro-apply]');
        expect(apply()?.disabled).toBe(true);
        const reads = mockState.getCalls.length;
        await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-error] button')?.click(); });
        expect(load).toHaveBeenCalledTimes(2);
        expect(mockState.getCalls).toHaveLength(reads + 1);
        expect(apply()?.disabled).toBe(false);
        await act(async () => { useAppStudioStore.getState().setActiveInsightsSection('report'); });
        expect(control()?.disabled).toBe(false);
        expect(qualityFixture.submissions).toHaveLength(0);
        expect(mockState.decideCalls).toHaveLength(0);
      } finally {
        load.mockRestore();
        qualityFixture = null;
      }
    });
  }

  async function authorizeRepair() {
    const selectors = Array.from(container?.querySelectorAll('select') ?? []);
    expect(selectors).toHaveLength(4);
    for (const [index, value] of [
      [0, 'known_issue'],
      [2, 'not_issue'],
      [3, 'fix_now'],
    ] as const) {
      await act(async () => {
        selectors[index].value = value;
        selectors[index].dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    const confirm = Array.from(container?.querySelectorAll('button') ?? []).find((button) =>
      button.textContent?.includes('rerun (1)'),
    );
    expect(confirm).toBeDefined();
    await act(async () => {
      confirm?.click();
    });
    expect(qualityFixture?.submissions).toHaveLength(0);
    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('1');
    expect(dialog?.textContent).toContain('tokens');
    const submit = dialog?.querySelector<HTMLButtonElement>('[data-confirm-repair]');
    expect(submit).toBeDefined();
    await act(async () => {
      submit?.click();
      submit?.click();
    });
    await flushMicrotasks();
  }

  for (const diagnosis of ['failed', 'stale', 'retry_analysis', 'repair_adapter', 'fix_code'] as const) {
    test(`diagnoses before applying the original choices and respects ${diagnosis}`, async () => {
      const { opencodeClient } = await import('@/lib/opencode/client');
      const { useSelectionStore } = await import('@/sync/selection-store');
      useSelectionStore.getState().saveSessionModelSelection('ses-cart-main', 'openai', 'model-a');
      const { appStudioApi } = await import('@/lib/app-studio/apiClient');
      const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(async (input) => {
        if (qualityFixture && input.text.includes('issue-analysis')) {
          qualityFixture.analyzed = true;
          if (diagnosis === 'stale') qualityFixture.round = 2;
        } else if (qualityFixture) {
          qualityFixture.implemented = true;
        }
        notifyWaiters();
        return 'ok';
      });
      const deep = spyOn(appStudioApi, 'deepAcceptanceStream').mockImplementation(async (_s, _input, emit) => {
        notifyWaiters();
        emit({ event: 'deep_acceptance_finished', data: { passed: true, summary: 'Adapter tested' } });
      });
      qualityFixture = { saved:false, submissions:[], diagnosis };
      try {
        useAppStudioStore.getState().setActiveInsightsSection('report');
        mount(<RunInsightsPane />);
        await flushMicrotasks();
        await authorizeRepair();
        await waitForCondition(() => diagnosis === 'stale' || diagnosis === 'failed' || diagnosis === 'retry_analysis'
          ? Boolean(qualityFixture?.analyzed)
          : diagnosis === 'repair_adapter' ? deep.mock.calls.length > 0 : send.mock.calls.length === 2);
        await flushMicrotasks();
        expect(send.mock.calls[0]?.[0].text).toContain('fda_route');
        if (diagnosis === 'failed' || diagnosis === 'stale' || diagnosis === 'retry_analysis') {
          expect(send).toHaveBeenCalledTimes(1);
          expect(qualityFixture.submissions).toHaveLength(1);
          expect(deep).not.toHaveBeenCalled();
          return;
        }
        expect(qualityFixture.submissions).toHaveLength(2);
        expect(qualityFixture.submissions[1]).toEqual(qualityFixture.submissions[0]);
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][0].text).toContain(diagnosis === 'repair_adapter' ? 'adapter candidate' : 'implement');
        expect(deep).toHaveBeenCalledTimes(diagnosis === 'repair_adapter' ? 1 : 0);
      } finally {
        localStorage.clear();
        send.mockRestore();
        deep.mockRestore();
        qualityFixture = null;
      }
    });
  }

  test('conditional reason counts trimmed Unicode code points', async () => {
    const { validReason } = await import('./insightsModel');
    expect([' ', '甲', '甲'.repeat(4096), '甲'.repeat(4097), '  ' + '🌱'.repeat(4096)].map(validReason))
      .toEqual([false, true, true, false, true]);
  });

  for (const afterDecision of ['changed', 'sealed', 'environment_pause'] as const) {
    test(`repair stays blocked after authorization (${afterDecision})`, async () => {
      const { opencodeClient } = await import('@/lib/opencode/client');
      const { useSelectionStore } = await import('@/sync/selection-store');
      useSelectionStore.getState().saveSessionModelSelection('ses-cart-main', 'openai', 'model-a');
      const send = spyOn(opencodeClient, 'sendMessage').mockRejectedValue(new Error('unexpected repair'));
      qualityFixture = { saved: false, submissions: [], afterDecision };
      try {
        useAppStudioStore.getState().setActiveInsightsSection('report');
        mount(<RunInsightsPane />);
        await flushMicrotasks();
        await authorizeRepair();
        await waitForCondition(() => Boolean(container?.querySelector('[role="alert"]')));
        expect(qualityFixture.submissions).toHaveLength(1);
        expect(send).not.toHaveBeenCalled();
        if (afterDecision === 'environment_pause') {
          expect(container?.textContent).toContain('Decisions recorded');
          expect(container?.textContent).toContain('original chat');
          expect(container?.querySelector('select:enabled')).toBeNull();
        }
      } finally {
        send.mockRestore();
        qualityFixture = null;
      }
    });
  }

  test('accepted decisions stay frozen after a failed dispatch and a stale readback', async () => {
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    useSelectionStore.getState().saveSessionModelSelection('ses-cart-main', 'openai', 'model-a');
    const decide = spyOn(appStudioApi, 'decideIssues');
    const send = spyOn(opencodeClient, 'sendMessage').mockRejectedValueOnce(new Error('private instruction'));
    qualityFixture = { saved: false, submissions: [] };
    try {
      useAppStudioStore.getState().setActiveInsightsSection('report');
      mount(<RunInsightsPane />);
      await flushMicrotasks();
      await authorizeRepair();
      await waitForCondition(() => Boolean(container?.querySelector('[role="alert"]')));
      expect(send).toHaveBeenCalledTimes(1);
      expect(container?.textContent).toContain('Decisions recorded');
      expect(container?.textContent).not.toContain('private instruction');
      expect(container?.querySelector('[data-retry-decision]')).toBeNull();
      qualityFixture.waiting = false;
      await refreshReport();
      await act(async () => { useAppStudioStore.getState().setActiveInsightsSection('eval'); });
      await act(async () => { useAppStudioStore.getState().setActiveInsightsSection('report'); });
      expect(container?.querySelector('select:enabled')).toBeNull();
      expect(decide.mock.calls).toHaveLength(1);
    } finally {
      decide.mockRestore();
      send.mockRestore();
      qualityFixture = null;
    }
  });

  async function refreshReport() {
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    await flushMicrotasks();
  }

  test('a missing report keeps only the scoped read-only copy and a new round clears decisions', async () => {
    qualityFixture = { saved: false, submissions: [] };
    try {
      useAppStudioStore.getState().setActiveInsightsSection('report');
      mount(<HostedDesktop.Provider value><RunInsightsPane /></HostedDesktop.Provider>);
      await flushMicrotasks();
      expect(container?.querySelector('[data-quality-report-overview]')?.textContent).toContain('3/5');
      expect(container?.textContent).toContain('Failed 1 · Skipped 1');
      const counts = container?.querySelector('[data-quality-report-overview] dl');
      expect(counts?.textContent).toContain('New issues0');
      expect(counts?.textContent).toContain('Existing issues2');
      expect(counts?.textContent).toContain('Not comparable—');
      const choose = async () => {
        const selector = container?.querySelectorAll('select')[1];
        if (!selector) throw new Error('Missing issue decision');
        await act(async () => {
          selector.value = 'not_issue';
          selector.dispatchEvent(new Event('change', { bubbles: true }));
        });
      };
      await choose();
      qualityFixture.round = 2;
      await refreshReport();
      expect(container?.querySelectorAll('select')[1]?.value).toBe('');
      await choose();
      await act(async () => { setupStudioContext({ sliceId: 'other' }); });
      await flushMicrotasks();
      expect(container?.querySelectorAll('select')[1]?.value).toBe('');
      qualityFixture.missing = true;
      await refreshReport();
      expect(container?.textContent).toContain('Early block');
      expect(container?.textContent).toContain('Read-only');
      expect(container?.querySelector('select:enabled')).toBeNull();
      await act(async () => { setupStudioContext(); });
      await flushMicrotasks();
      expect(container?.textContent).not.toContain('Early block');
      expect(qualityFixture.submissions).toHaveLength(0);
    } finally {
      qualityFixture = null;
    }
  });

  test('submits all choices in one batch, sends only the authorized repair to the bound session and refreshes', async () => {
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    useSelectionStore.getState().saveSessionModelSelection('ses-cart-main', 'openai', 'model-a');
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { resolvePreviewWorkspaceKey } = await import('@/stores/appStudioStageHelpers');
    const target = '/workspace/.worktrees/shop-app/cart-coupon';
    const workspace = resolvePreviewWorkspaceKey('cart-coupon', target);
    const calls: unknown[] = [];
    const send = spyOn(opencodeClient, 'sendMessage').mockImplementation(async () => {
      if (qualityFixture) qualityFixture.dispatched = true;
      return 'ok';
    });
    const build = spyOn(appStudioApi, 'buildSliceStream').mockImplementation(async (slice, input, emit) => {
      calls.push(['build', slice, input.targetDir, qualityFixture?.implemented]);
      emit({ event: 'build_finished', data: { status: 'preview_ready', passed: true,
        preview_ready: true, preview_url: 'http://127.0.0.1:53217' } });
    });
    const register = spyOn(appStudioApi, 'registerPreviewTarget').mockImplementation(async ({ workspaceKey, port }) => {
      calls.push(['register', workspaceKey, port]);
      return { ok: true, target: { workspaceKey, port, host: '127.0.0.1', protocol: 'http' } };
    });
    const deep = spyOn(appStudioApi, 'deepAcceptanceStream').mockImplementation(async (slice, input, emit) => {
      const registered = useAppStudioStageStore.getState().previewTargets.find((t) => t.workspaceKey === workspace);
      calls.push(['deep', slice, input.targetDir, registered?.port]);
      if (qualityFixture) qualityFixture.saved = true;
      emit({ event: 'deep_acceptance_finished', data: { passed: true, summary: 'Retested' } });
    });
    qualityFixture = { saved: false, submissions: [] };
    try {
      useAppStudioStore.getState().setActiveInsightsSection('report');
      mount(<RunInsightsPane />);
      await flushMicrotasks();
      expect(container?.querySelectorAll('[data-quality-issue="known-1"]')).toHaveLength(1);
      expect(container?.textContent).toContain('fuzz · 25');
      await authorizeRepair();
      await waitForCondition(() => Boolean(container?.textContent?.includes('repair_required')));
      expect(calls).toEqual([]);
      await act(async () => { useAppStudioStore.getState().setActiveInsightsSection('workflow'); });
      expect(container?.querySelector('[data-flow-group="2"]')?.getAttribute('aria-expanded')).toBe('true');
      await act(async () => { useAppStudioStore.getState().setActiveInsightsSection('report'); });
      qualityFixture.implemented = true;
      await waitForCondition(() => Boolean(container?.textContent?.includes('Retested')));
      expect(calls).toEqual([
        ['build', 'cart-coupon', target, true],
        ['register', workspace, 53217],
        ['deep', 'cart-coupon', target, 53217],
      ]);
      expect(qualityFixture.submissions).toEqual([
        {
          target_dir: '/workspace/.worktrees/shop-app/cart-coupon',
          report_sha256: 'a'.repeat(64),
          diagnose_first: true,
          decisions: [
            { issue_id: 'known-1', decision: 'known_issue' },
            { issue_id: 'dismiss-2', decision: 'not_issue' },
            { issue_id: 'fix-3', decision: 'fix_now' },
          ],
        },
      ]);
      expect(send).toHaveBeenCalledTimes(1);
      const prompt = send.mock.calls[0][0];
      expect(prompt.id).toBe('ses-cart-main');
      expect(prompt.text).toContain('fix-3');
      expect(prompt.text).toContain('fda_role_complete');
      expect(prompt.text).toContain('seal=True');
      expect(prompt.text).toContain('deep acceptance');
      expect(container?.textContent).toContain('fix-3');
      expect(prompt.text).not.toContain('known-1');
      expect(prompt.text).not.toContain('dismiss-2');
      await act(async () => { useAppStudioStore.getState().setActiveInsightsSection('workflow'); });
      await act(async () => { useAppStudioStore.getState().setActiveInsightsSection('report'); });
      expect(deep.mock.calls).toHaveLength(1);
      expect(container?.querySelector('select')).toBeNull();
    } finally {
      send.mockRestore();
      build.mockRestore();
      register.mockRestore();
      deep.mockRestore();
      qualityFixture = null;
    }
  });

  for (const result of ['received', 'lost']) {
    test(`a conditional approval uses the readback after a zero-fix batch, response ${result}`, async () => {
      const { opencodeClient } = await import('@/lib/opencode/client');
      const send = spyOn(opencodeClient, 'sendMessage').mockResolvedValue('ok');
      qualityFixture = { saved: false, conditional: true, submissions: [], lostApproval: result === 'lost' };
      try {
        useAppStudioStore.getState().setActiveInsightsSection('report');
        mount(<RunInsightsPane />);
        await flushMicrotasks();
        expect(container?.querySelector('textarea')).toBeNull();
        const all = container?.querySelector('select');
        if (!all) throw new Error('Missing bulk control');
        await act(async () => {
          all.value = 'known_issue';
          all.dispatchEvent(new Event('change', { bubbles: true }));
        });
        const button = (name: string) =>
          Array.from(container?.querySelectorAll('button') ?? []).find((b) => b.textContent === name);
        await act(async () => {
          button('Save decisions')?.click();
        });
        await flushMicrotasks();
        expect(qualityFixture.submissions).toHaveLength(1);
        const reason = container?.querySelector('textarea');
        if (!reason) throw new Error('Missing approval reason');
        const verdict = () => container?.querySelector('[data-quality-report-conclusion] p')?.textContent;
        expect(verdict()).toBe('Review the open issues before confirming this report.');
        expect(button('Confirm report')?.disabled).toBe(true);
        await act(async () => {
          const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(reason), 'value')?.set;
          setter?.call(reason, 'risk accepted');
          reason.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => {
          button('Confirm report')?.click();
        });
        await flushMicrotasks();
        expect(qualityFixture.submissions[1]).toEqual({
          target_dir: '/workspace/.worktrees/shop-app/cart-coupon',
          report_sha256: 'b'.repeat(64),
          reason: 'risk accepted',
        });
        expect(send).not.toHaveBeenCalled();
        expect(container?.querySelector('textarea')).toBeNull();
        expect(verdict()).toContain('Approval covers this report only');
        expect(container?.textContent).not.toContain('human release review');
        expect(container?.querySelector('[role="alert"]')).toBeNull();
        expect(container?.textContent).not.toContain('发布');
        expect(container?.textContent).not.toContain('Approve release');
        expect(container?.textContent).not.toContain('Confirmation needed');
        await act(async () => {
          container?.querySelector<HTMLButtonElement>('[data-run-insights-nav-item="report"]')?.click();
        });
        await act(async () => {
          container?.querySelector<HTMLButtonElement>('[data-report-tab="eval"]')?.click();
        });
        expect(container?.textContent).toContain('implement model-a');
        expect(container?.textContent).toContain('80.0% (n=30)');
        expect(container?.textContent).toContain('Not collected');
        expect(container?.textContent).toContain('231 ms');
      } finally {
        send.mockRestore();
        qualityFixture = null;
      }
    });
  }

  test('an unknown decision response refreshes without replaying a repair', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const decide = spyOn(appStudioApi, 'decideIssues').mockRejectedValueOnce(new Error('private instruction'));
    qualityFixture = { saved: false, submissions: [] };
    try {
      useAppStudioStore.getState().setActiveInsightsSection('report');
      mount(<RunInsightsPane />);
      await flushMicrotasks();
      const reads = mockState.getCalls.length;
      await authorizeRepair();
      expect(mockState.getCalls.length).toBeGreaterThan(reads);
      expect(container?.textContent).toContain('Submission unconfirmed');
      expect(container?.textContent).not.toContain('Decisions recorded');
      expect(container?.textContent).not.toContain('private instruction');
      await refreshReport();
      expect(container?.querySelector('select:enabled')).toBeNull();
      expect(decide.mock.calls).toHaveLength(1);
    } finally {
      decide.mockRestore();
      qualityFixture = null;
    }
  });

  test('a rejected repair permits editing after an unchanged authoritative read', async () => {
    qualityFixture = { saved: false, refused: true, submissions: [] };
    try {
      useAppStudioStore.getState().setActiveInsightsSection('report');
      mount(<RunInsightsPane />);
      await flushMicrotasks();
      const reads = mockState.getCalls.length;
      await authorizeRepair();
      expect(mockState.getCalls.length).toBeGreaterThan(reads);
      expect(container?.querySelector('[role="alert"]')?.textContent).toContain('Submission rejected');
      const selector = container?.querySelectorAll('select')[3];
      expect(selector?.value).toBe('fix_now');
      expect(selector?.disabled).toBe(false);
      expect(qualityFixture.submissions).toHaveLength(1);
    } finally {
      qualityFixture = null;
    }
  });

  test('stale decisions keep the selection visible and report the rejection', async () => {
    qualityFixture = { saved: false, stale: true, submissions: [] };
    try {
      useAppStudioStore.getState().setActiveInsightsSection('report');
      mount(<RunInsightsPane />);
      await flushMicrotasks();
      const all = container?.querySelector('select');
      if (!all) throw new Error('Missing bulk control');
      await act(async () => {
        all.value = 'not_issue';
        all.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await act(async () => {
        Array.from(container?.querySelectorAll('button') ?? [])
          .find((b) => b.textContent === 'Save decisions')
          ?.click();
      });
      await flushMicrotasks();
      expect(container?.querySelector('[role="alert"]')?.textContent).toContain('Stale quality report');
      expect(container?.querySelectorAll('select')[1].value).toBe('not_issue');
      expect(container?.querySelectorAll('select')[1].disabled).toBe(true);
    } finally {
      qualityFixture = null;
    }
  });

  test('shows four destinations and keeps metrics accessible without a quality report', async () => {
    useAppStudioStore.setState({ activeStageTab: 'preview' });
    mount(<AppStudioStage />);
    await flushMicrotasks();

    const insightsTab = container?.querySelector('[data-stage-tab="insights"]');
    expect(insightsTab instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      insightsTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(() => Boolean(container?.querySelector('[data-run-insights-pane="true"]')));

    const navButtons = Array.from(container?.querySelectorAll('[data-run-insights-nav-item]') ?? []);
    expect(navButtons.map((el) => el.getAttribute('data-run-insights-nav-item'))).toEqual([
      'workflow',
      'tests',
      'report',
      'retro',
    ]);
    expect(navButtons.map((el) => el.querySelector('span')?.textContent?.trim())).toEqual([
      'Run overview',
      'Test cases',
      'Quality report',
      'Suggestions',
    ]);

    await act(async () => {
      useAppStudioStore.getState().setActiveInsightsSection('eval');
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-eval-metrics-view]')));
    expect(container?.querySelector('[data-run-insights-nav-item="report"]')?.getAttribute('aria-selected')).toBe('true');
    expect(container?.querySelector('[data-report-tab="eval"]')?.getAttribute('aria-selected')).toBe('true');
    expect(container?.querySelector('[data-report-tab="eval"]')?.textContent).toBe('Metrics and usage');
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-report-tab="report"]')?.click();
    });
    expect(container?.querySelector('[data-report-tab="report"]')?.getAttribute('aria-selected')).toBe('true');
    expect(container?.querySelector('[data-quality-report-view]')).not.toBeNull();
    expect(container?.querySelector('[data-eval-metrics-view]')).toBeNull();
  });

  test('shows the requirement title without exposing the worktree in the header or tooltip', async () => {
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    const header = container?.querySelector('[data-run-insights-refresh]')?.parentElement;
    expect(header?.textContent).toContain('购物车优惠券');
    expect(header?.textContent).not.toContain('/workspace/');
    expect(header?.querySelector('[title*="/workspace/"]')).toBeNull();
  });

  test('the hosted test shortcut returns keyboard focus to the selected report tab', async () => {
    useAppStudioStore.getState().setActiveInsightsSection('tests');
    mount(<HostedDesktop.Provider value><RunInsightsPane /></HostedDesktop.Provider>);
    await flushMicrotasks();
    const shortcut = container?.querySelector<HTMLButtonElement>('.ds-inventory button');
    expect(shortcut).not.toBeNull();
    shortcut?.focus();
    await act(async () => { shortcut?.click(); });
    const selected = container?.querySelector('[data-run-insights-nav-item="report"][aria-selected="true"]');
    expect(document.activeElement === selected).toBe(true);
  });

  test('keeps test cases selected after leaving a quality report and revisiting Insights', async () => {
    const { resolvePreviewWorkspaceKey } = await import('@/stores/appStudioStageHelpers');
    const { activeSliceId, activeTargetDirectory } = useAppStudioStore.getState();
    const workspace = resolvePreviewWorkspaceKey(activeSliceId, activeTargetDirectory);
    qualityFixture = { saved: false, submissions: [] };
    try {
      mount(<AppStudioStage />);
      await act(async () => {
        useAppStudioStageStore.getState().openQuality(workspace);
      });
      await waitForCondition(() => Boolean(container?.querySelector('[data-quality-open-tests="fuzz"]')));
      await act(async () => {
        container?.querySelector<HTMLButtonElement>('[data-quality-open-tests="fuzz"]')?.click();
      });
      expect(container?.querySelector('[data-stage-tab="insights"][aria-selected="true"]')).not.toBeNull();
      expect(container?.querySelector('[data-run-insights-nav-item="tests"][aria-selected="true"]')).not.toBeNull();
      expect(container?.querySelector('[data-tests-hub-pane]')).not.toBeNull();
      expect(container?.querySelector('[data-run-insights-refresh]')).toBeNull();
      const moreTrigger = container?.querySelector<HTMLButtonElement>('[data-preview-more-trigger]');
      await act(async () => {
        moreTrigger?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        moreTrigger?.click();
      });
      await act(async () => {
        document.querySelector<HTMLElement>('[data-stage-view-code]')?.click();
      });
      expect(container?.querySelector('[data-tests-hub-pane]')).toBeNull();
      expect(container?.querySelector('[data-code-workspace-pane="true"]')).not.toBeNull();
      await act(async () => {
        container?.querySelector<HTMLButtonElement>('[data-stage-tab="insights"]')?.click();
      });
      expect(container?.querySelector('[data-tests-hub-pane]')).not.toBeNull();
      await act(async () => {
        useAppStudioStageStore.getState().openQuality(workspace);
      });
      await waitForCondition(() => Boolean(container?.querySelector('[data-quality-open-tests="fuzz"]')));
      expect(container?.querySelector('[data-run-insights-nav-item="report"][aria-selected="true"]')).not.toBeNull();
      await act(async () => {
        container?.querySelector<HTMLButtonElement>('[data-run-insights-nav-item="workflow"]')?.click();
      });
      await waitForCondition(() => Boolean(container?.querySelector('[data-workflow-timeline]')));
    } finally {
      qualityFixture = null;
    }
  });

  test('QualityReportView renders release recommendation, verdict summary, issue counts, and issue ledger entries', async () => {
    mockState.qualityReport = {
      schema_version: '1',
      slice_id: 'items-list-contract',
      track: 'feature',
      verified_commit_sha: 'cb8eda2622a87040fc8dfa1d37b7e547c029a31e',
      release_recommendation: 'ready',
      verdict_summary: 'Formal verification passed and all issues are closed.',
      verify_fix_cycles_used: 1,
      max_verify_fix_cycles: 5,
      exploration_executed: false,
      exploration_stop_reason: 'no_eligible_tasks',
      promoted_cases: ['SCN_LIST_ITEMS'],
      coverage_promoted_cases: [],
      review_candidates: [],
      issues: [
        {
          issue_id: 'ISS-1234567890abcdef',
          origin: 'step7_formal_verify',
          category: 'product_bug',
          status: 'resolved',
          title: 'Missing pagination total field',
          first_seen_cycle: 1,
          first_seen_anchor: 'qa/slices/items-list-contract/items.case.yaml::SCN_LIST::s1',
          route: 'fix_code',
          resolved_in_cycle: 1,
        },
      ],
      resolved_issue_count: 1,
      open_issue_count: 0,
      dismissed_issue_count: 0,
      eval_metrics_path: 'qa/.fda-run/eval-metrics.json',
      recorded_at: '2026-12-11T11:32:01Z',
    };

    useAppStudioStore.getState().setActiveInsightsSection('report');
    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-quality-report-view="true"]')));

    const view = container?.querySelector('[data-quality-report-view="true"]');
    expect(view?.textContent).toContain('Formal verification passed and all issues are closed.');
    expect(view?.textContent).not.toContain('发布');
    expect(view?.querySelector('[data-quality-report-recommendation]')?.textContent).toBe('No blockers');
    expect(view?.querySelector('[data-quality-issue] details:not([open])')?.textContent).toContain('fix_code');
    expect(view?.querySelector('[data-quality-report-overview] details:not([open])')?.textContent).toContain('feature');
    expect(view?.querySelector('[data-quality-pass-rate]')?.textContent).toBe('Not calculated');
    expect(view?.textContent).toContain('ISS-1234567890abcdef');
    expect(view?.textContent).toContain('Missing pagination total field');
    expect(view?.textContent).toContain('SCN_LIST_ITEMS');
  });

  const group = (index: number) => container?.querySelector<HTMLButtonElement>(`[data-flow-group="${index}"]`);
  const quality = () => container?.querySelector('[data-flow-quality]')?.textContent;
  const workspaceKey = () => {
    const { activeSliceId, activeTargetDirectory } = useAppStudioStore.getState();
    return resolvePreviewWorkspaceKey(activeSliceId, activeTargetDirectory);
  };

  test('the hosted missing result link moves focus without expanding the step or running it', async () => {
    mockState.insightFields = { workflow_steps: [] };
    useAppStudioStore.getState().setActiveInsightsSection('workflow');
    mount(<HostedDesktop.Provider value><RunInsightsPane /></HostedDesktop.Provider>);
    await waitForCondition(() => Boolean(container?.querySelector('[data-flow-group]')));
    const link = container?.querySelector<HTMLButtonElement>('.ds-missing-step');
    const missing = Array.from(container?.querySelectorAll<HTMLButtonElement>('[data-flow-group]') ?? [])
      .find(item => item.textContent?.includes('No result received'));
    if (!link || !missing) throw new Error('Expected a missing workflow result');
    const before = missing.getAttribute('aria-expanded');
    await act(async () => { link.click(); });
    expect(document.activeElement === missing).toBe(true);
    expect(missing.getAttribute('aria-expanded')).toBe(before);
  });

  test('waiting for a lock survives review and offers no simulated actions', async () => {
    mockState.insightFields = { workflow_steps: [
      { step_number: 4, stage: 'repro', status: 'waiting' },
      { step_number: 5, stage: 'spec-review', status: 'passed' },
      { step_number: 6, stage: 'implement', status: 'pending' },
    ] };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(container?.querySelectorAll('[data-flow-group]')).toHaveLength(4);
    expect(group(1)?.textContent).toContain('Reproduction and review');
    expect(group(1)?.textContent).toContain('Waiting for lock');
    expect(group(1)?.getAttribute('aria-expanded')).toBe('true');
    expect(container?.textContent).toContain('Continue in the original chat');
    expect(container?.querySelector('[data-workflow-timeline]')?.closest('details')?.open).toBe(false);
    expect(container?.textContent).not.toContain('模拟下一步');
    expect(quality()).toContain('Awaiting report');
    await act(async () => { group(1)?.click(); });
    expect(group(1)?.getAttribute('aria-expanded')).toBe('false');
  });

  test('backend preview and failed verification stay separate without a report or a smoke test', async () => {
    setupStudioContext({ backend: true });
    mockState.insightFields = {
      preview_checks: { api: 'passed', service_health: 'passed' },
      quality_baseline_progress: { api: 'failed', fuzz: 'skipped', performance: 'not_executed' },
    };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(group(2)?.textContent).toContain('Passed');
    expect(group(3)?.textContent).toContain('Failed');
    const verification = group(3)?.parentElement?.textContent;
    expect(verification).toContain('API');
    expect(verification).not.toContain('Page flows');
    expect(verification).toContain('Skipped');
    expect(verification).toContain('Not run');
    expect(verification).toContain('No result received');
    expect(quality()).toContain('Awaiting report');
    await act(async () => { group(2)?.click(); });
    expect(group(2)?.parentElement?.textContent).not.toContain('Smoke');
    await act(async () => {
      useAppStudioStageStore.setState({ buildStreamByWorkspace: {
        [workspaceKey()]: { status: 'building', stages: [{ stage: 'api', status: 'running' }],
          summary: '', errors: [], blockingStep: null },
      } });
    });
    expect(group(2)?.textContent).toContain('In progress');
    expect(group(3)?.textContent).toContain('Failed');
  });

  test('a mixed build event keeps preview and baseline outcomes independent', async () => {
    const { reduceBuildStreamEvent } = await import('@/stores/appStudioStageHelpers');
    const build = reduceBuildStreamEvent(undefined, { event: 'build_started', data: {
      preview_checks: { api: 'passed', smoke: 'skipped' },
      quality_baseline_progress: { api: 'failed', smoke: 'passed' },
    } });
    useAppStudioStageStore.setState({ buildStreamByWorkspace: { [workspaceKey()]: build } });
    mockState.insightFields = { workflow_steps: [
      { stage: 'implement', status: 'passed', step_number: 6 },
      { stage: 'verify', status: 'pending', step_number: 7 },
    ] };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(group(2)?.textContent).toContain('Passed');
    await act(async () => { group(2)?.click(); });
    expect(group(2)?.parentElement?.textContent).toContain('Smoke testsSkipped');
    expect(group(3)?.textContent).toContain('Failed');
  });

  test('a failed live check supersedes a sealed report until a new verified result arrives', async () => {
    mockState.keepRequirement = true;
    setupStudioContext({ verified: true });
    const result = (digest: string, api: string): MockInsightFields => ({
      workflow_steps: [{ step_number: 7, stage: 'verify', status: 'passed' }],
      quality_baseline_progress: { api },
      quality_report: { slice_id: 'cart-coupon', round_number: 2, release_recommendation: 'ready' },
      quality_report_summary: { round_number: 2, sealed: true, mandatory_passed: true, report_sha256: digest,
        closure_state: 'sealed', families: [{ family: 'api', passed: 4, collected: 4 }] },
    });
    mockState.insightFields = result(DUMMY_SHA, 'passed');
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(quality()).toContain('Passed');
    const emit = async (status: 'running' | 'failed') => {
      await act(async () => { useAppStudioStageStore.setState({ deepAcceptanceBySlice: {
        [workspaceKey()]: { status, stages: [{ stage: 'api', status }], errors: [], summary: '' },
      } }); });
    };
    await emit('running');
    await emit('failed');
    expect(group(3)?.textContent).toContain('Failed');
    expect(quality()).not.toContain('Passed');
    const read = async (digest: string, api: string) => {
      mockState.insightFields = result(digest, api);
      await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    };
    await act(async () => { mountedRoot?.render(null); });
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(group(3)?.textContent).toContain('Failed');
    expect(quality()).not.toContain('Passed');
    await read(DUMMY_SHA_B, 'failed');
    expect(group(3)?.textContent).toContain('Failed');
    expect(quality()).not.toContain('Passed');
    await read(DUMMY_SHA_C, 'passed');
    expect(group(3)?.textContent).toContain('Passed');
    expect(quality()).toContain('Passed');
    await act(async () => { mountedRoot?.render(null); });
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(quality()).toContain('Passed');
    await read(DUMMY_SHA_C, 'failed');
    expect(group(3)?.textContent).toContain('Failed');
    expect(quality()).not.toContain('Passed');
  });

  test('an interrupted rerun stays unresolved across automatic and manual rereads of the same passing report', async () => {
    setupStudioContext({ verified: true });
    mockState.keepRequirement = true;
    const report = (digest: string): MockInsightFields => ({
      workflow_steps: [{ step_number: 7, stage: 'verify', status: 'passed', attempt_orders: [1] }],
      quality_report: { slice_id: 'cart-coupon', round_number: 2, release_recommendation: 'ready' },
      quality_report_summary: { round_number: 2, report_sha256: digest, mandatory_passed: true, sealed: true },
    });
    mockState.insightFields = report(DUMMY_SHA);
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(quality()).toContain('Passed');
    for (const status of ['running', 'failed'] as const) {
      await act(async () => { useAppStudioStageStore.setState({ deepAcceptanceBySlice: {
        [workspaceKey()]: { status, stages: [{ stage: 'api', status: 'running' }], errors: [],
          summary: status === 'failed' ? 'FDA stream interrupted' : '' },
      } }); });
    }
    expect(quality()).toContain('Needs review');
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(quality()).toContain('Needs review');
    expect(group(3)?.textContent).not.toContain('Passed');
    mockState.insightFields = report(DUMMY_SHA_B);
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-flow-hero] button')?.click(); });
    expect(quality()).toContain('Passed');
  });

  test('a previous fast check cannot erase a new build failure', async () => {
    setupStudioContext({ fastPassed: true });
    mockState.keepRequirement = true;
    mockState.insightFields = {
      workflow_steps: [{ step_number: 6, stage: 'implement', status: 'passed' }],
      preview_checks: { service_health: 'passed' }, implementation_round: 1,
    };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    for (const status of ['building', 'failed'] as const) {
      await act(async () => { useAppStudioStageStore.setState({ buildStreamByWorkspace: {
        [workspaceKey()]: { status, stages: [{ stage: 'service_health', status: status === 'failed' ? 'failed' : 'running' }],
          summary: '', errors: [], blockingStep: null },
      } }); });
    }
    expect(group(2)?.textContent).toContain('Failed');
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(group(2)?.textContent).toContain('Failed');
    mockState.insightFields.implementation_round = 2;
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(group(2)?.textContent).toContain('Passed');
  });

  test('a successful baseline cannot conceal failed report families or individual runs', async () => {
    setupStudioContext({ verified: true });
    mockState.insightFields = {
      workflow_steps: [{ step_number: 7, stage: 'verify', status: 'passed' }],
      quality_baseline_progress: { api: 'passed', fuzz: 'passed' },
      quality_report: { slice_id: 'cart-coupon', round_number: 2, release_recommendation: 'ready' },
      quality_report_summary: { round_number: 2, report_sha256: DUMMY_SHA, mandatory_passed: true, sealed: true,
        families: [{ family: 'api', failed: 1 }], test_runs: [{ family: 'fuzz', status: 'failed' }] },
    };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(group(3)?.textContent).toContain('Failed');
    expect(group(3)?.parentElement?.textContent).toContain('APIFailed');
    expect(group(3)?.parentElement?.textContent).toContain('Fuzz testingFailed');
    expect(quality()).toContain('Needs review');
  });

  test('opening the overview during implementation follows the active step after an agent handoff', async () => {
    const { initialBuildProgress, reduceBuildStreamEvent } = await import('@/stores/appStudioStageHelpers');
    const wait = reduceBuildStreamEvent(initialBuildProgress(), {
      event: 'build_finished', data: { status: 'awaiting_agent_stage', blocking_step: 'implement' },
    });
    useAppStudioStageStore.setState({ buildStreamByWorkspace: { [workspaceKey()]: wait } });
    mockState.keepRequirement = true;
    mockState.insightFields = {
      workflow_steps: [{ step_number: 6, stage: 'implement', status: 'running', attempt_count: 1 }],
      preview_checks: {},
    };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    const hero = () => container?.querySelector('[data-flow-hero]')?.textContent;
    expect(group(2)?.textContent).toContain('In progress');
    expect(hero()).toContain('In progress');
    expect(hero()).not.toContain('Continue in the original chat.');

    mockState.insightFields.workflow_steps = [{ step_number: 6, stage: 'implement', status: 'waiting' }];
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(group(2)?.textContent).toContain('Waiting');
    expect(hero()).toContain('Continue in the original chat.');
  });

  test('fresh scoped implementation results retire an obsolete wait or interrupted build', async () => {
    mockState.keepRequirement = true;
    mockState.insightFields = {
      workflow_steps: [{ step_number: 6, stage: 'implement', status: 'waiting' }],
      preview_checks: {},
    };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    const setBuild = async (status: 'awaiting_agent_stage' | 'failed') => {
      await act(async () => { useAppStudioStageStore.setState({ buildStreamByWorkspace: {
        [workspaceKey()]: { status, stages: [{ stage: 'implement', status: 'waiting' }], errors: [],
          summary: status === 'failed' ? 'FDA stream interrupted' : '', blockingStep: 'implement' },
      } }); });
    };
    await setBuild('awaiting_agent_stage');
    expect(group(2)?.textContent).toContain('Waiting');
    mockState.insightFields.workflow_steps = [
      { step_number: 5, stage: 'spec-review', status: 'running' },
      { step_number: 6, stage: 'implement', status: 'pending' },
    ];
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(group(2)?.textContent).toContain('Waiting');
    mockState.insightFields = {
      workflow_steps: [{ step_number: 6, stage: 'implement', status: 'passed' }],
      preview_checks: { service_health: 'passed' },
    };
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(group(2)?.textContent).toContain('Passed');

    // On a phone the panel may first open after the agent has already finished.
    const { initialBuildProgress, reduceBuildStreamEvent } = await import('@/stores/appStudioStageHelpers');
    const wait = reduceBuildStreamEvent(initialBuildProgress(), {
      event: 'build_finished', data: { status: 'awaiting_agent_stage', blocking_step: 'implement' },
    });
    mount(<></>);
    setupStudioContext({ fastPassed: true });
    useAppStudioStageStore.setState({ buildStreamByWorkspace: { [workspaceKey()]: wait } });
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(group(2)?.textContent).toContain('Passed');

    await setBuild('failed');
    expect(container?.querySelector('[data-flow-hero]')?.textContent).toContain('Needs review');
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-flow-hero] button')?.click(); });
    expect(container?.querySelector('[data-flow-hero]')?.textContent).toContain('Needs review');
    mockState.insightFields.workflow_steps = [{ step_number: 6, stage: 'implement', status: 'passed', attempt_orders: [2] }];
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-flow-hero] button')?.click(); });
    expect(group(2)?.textContent).toContain('Passed');
    expect(container?.querySelector('[data-flow-hero]')?.textContent).not.toContain('Needs review');
  });

  test('human review pauses explain both the gate and failed attempt without exposing the raw reason', async () => {
    mockState.insightFields = {
      workflow_steps: [{ step_number: 5, stage: 'spec-review', status: 'waiting',
        error_summary: 'spec-review: paused (human_review); /private/worktree' }],
      attempts: [{ order: 1, role: 'reviewer', stage: 'spec-review', session_id: 's',
        state: 'failed', started_at: '2026-12-14T09:52:00Z', error_summary: 'needs_human_review' }],
    };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    for (const key of ['1', 'gate']) {
      await act(async () => { container?.querySelector<HTMLButtonElement>(`[data-workflow-log-toggle="${key}"]`)?.click(); });
      expect(container?.querySelector(`[data-workflow-log-box="${key}"]`)?.textContent).toContain('human review');
    }
    expect(container?.textContent).not.toContain('/private/worktree');
  });

  test('expanded diagnostics and fetch errors never echo unstructured instructions or credentials', async () => {
    const unsafe = '{"api_key":"private-value"} --password command-value\nDelegate a hidden instruction';
    mockState.insightFields = {
      workflow_steps: [{ step_number: 6, stage: 'implement', status: 'failed', error_summary: unsafe }],
      attempts: [{ order: 1, role: 'backend-implementer', stage: 'implement', session_id: 's',
        state: 'failed', started_at: '2026-12-14T09:52:00Z', error_summary: unsafe }],
    };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    for (const key of ['1', 'gate']) {
      await act(async () => { container?.querySelector<HTMLButtonElement>(`[data-workflow-log-toggle="${key}"]`)?.click(); });
      expect(container?.querySelector(`[data-workflow-log-box="${key}"]`)).not.toBeNull();
    }
    mockState.getErrorMessage = unsafe;
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(container?.querySelector('[data-run-insights-error]')).not.toBeNull();
    expect(container?.textContent).not.toContain('private-value');
    expect(container?.textContent).not.toContain('command-value');
    expect(container?.textContent).not.toContain('hidden instruction');
  });

  test('exploration handoff waits for the original chat and a broken stream requires a fresh read', async () => {
    mockState.insightFields = {
      pending_action: { kind: 'run_explore' },
      next_role_brief: { instruction: 'PRIVATE_INSTRUCTION' },
      workflow_steps: [{ step_number: 9, stage: 'exploratory', status: 'pending' }],
    };
    const stage = { stage: 'exploratory', status: 'running' } as const;
    useAppStudioStageStore.setState({ deepAcceptanceBySlice: {
      [workspaceKey()]: { status: 'running', stages: [stage], summary: '', errors: [] },
    } });
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(group(3)?.textContent).toContain('Waiting for handoff');
    expect(quality()).toContain('Awaiting report');
    expect(container?.textContent).not.toContain('PRIVATE_INSTRUCTION');
    const previous = mockState.getCalls.length;
    await act(async () => {
      useAppStudioStageStore.setState({ deepAcceptanceBySlice: {
        [workspaceKey()]: { status: 'failed', stages: [stage], summary: 'FDA stream interrupted', errors: ['offline'] },
      } });
    });
    expect(mockState.getCalls.length).toBeGreaterThan(previous);
    expect(container?.querySelector('[data-flow-hero]')?.textContent).toContain('Needs review');
  });

  test('a report needs matching evidence before it can pass', async () => {
    mockState.keepRequirement = true;
    const read = async (release: QualityReport['release_recommendation'], fields: Partial<z.input<typeof qualitySummary>>) => {
      mockState.insightFields = {
        workflow_steps: [{ step_number: 7, stage: 'verify', status: 'passed' }],
        quality_report: { slice_id: 'cart-coupon', round_number: 2, release_recommendation: release },
        quality_report_summary: { round_number: 2, report_sha256: DUMMY_SHA, ...fields },
      };
      await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    };
    mockState.insightFields = { workflow_steps: [{ step_number: 7, stage: 'verify', status: 'passed' }] };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    await read('block', { awaiting_decision: true });
    expect(quality()).toContain('Pending');
    await read('block', { closure_state: 'blocked' });
    expect(quality()).toContain('Blocked');
    await read('conditional', { mandatory_passed: true, sealed: true });
    expect(quality()).toContain('Confirmation needed');
    await read('ready', { mandatory_passed: true, sealed: true });
    expect(quality()).toContain('Needs review');
    await read('ready', { mandatory_passed: true, sealed: true, report_sha256: null });
    expect(quality()).toContain('Read-only');
  });

  test('a failed archive leaves the verified result intact and has no effect on the retrospective', async () => {
    setupStudioContext({ verified: true });
    mockState.insightFields = {
      workflow_steps: [
        { step_number: 7, stage: 'verify', status: 'passed' },
        { step_number: 10, stage: 'quality-report', status: 'passed' },
        { step_number: 11, stage: 'evolve', status: 'failed' },
      ],
      quality_report: { slice_id: 'cart-coupon', round_number: 2, release_recommendation: 'ready' },
      quality_report_summary: { round_number: 2, sealed: true, mandatory_passed: true, report_sha256: DUMMY_SHA,
        closure_state: 'sealed', collected_tests: 4, passed_tests: 4 },
    };
    useAppStudioStageStore.setState({ finalizeErrorBySlice: { [workspaceKey()]: '/private/root' } });
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(group(3)?.textContent).toContain('Passed');
    expect(quality()).toContain('Passed');
    expect(container?.querySelector('[data-flow-ending]')?.textContent).toContain('Failed');
    expect(container?.querySelector('[data-flow-ending]')?.textContent).toContain('No retrospective found');
    expect(container?.textContent).not.toContain('/private/root');
    await act(async () => { setupStudioContext({ verified: true, dirty: true }); });
    expect(quality()).toContain('Outdated');
    expect(quality()).not.toContain('4/4');
  });

  test('WorkflowTimelineView renders execution log with collapsed failure logs in textbox on expand', async () => {
    mockState.testRuns = [
      { family: 'baseline', included_in: 'e2e', status: 'passed', passed: 4, duration_ms: 2450 },
      { family: 'fuzz', status: 'failed', passed: 20, failed: 1, duration_ms: null },
      { family: 'performance', status: 'failed', passed: 10, duration_ms: 3100, p95_ms: 87.5 },
      { family: 'exploratory', status: 'skipped', skipped: 3 },
    ];
    mount(<RunInsightsPane />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-workflow-timeline="true"]')));

    const timeline = container?.querySelector('[data-workflow-timeline="true"]');
    expect(timeline?.querySelector('[data-workflow-lifecycle="paused"]')).not.toBeNull();
    expect(timeline?.textContent).toContain('fix_code');
    expect(timeline?.querySelector('[data-workflow-log-box="gate"]')).toBeNull();

    const gateToggle = timeline?.querySelector('[data-workflow-log-toggle="gate"]');
    expect(gateToggle instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      gateToggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(timeline?.querySelector('[data-workflow-log-box="gate"]')?.textContent).toContain('verify · Failed');
    expect(timeline?.textContent).not.toContain('coupons.case.yaml');

    expect(timeline?.querySelector('[data-workflow-execution-log="true"]')).not.toBeNull();
    expect(timeline?.querySelectorAll('[data-workflow-stage]').length).toBe(7);
    const commands = timeline?.querySelectorAll('[data-workflow-command]');
    expect(commands?.length).toBe(2);
    expect(commands?.[0]?.textContent).toContain('4.0s');
    expect(commands?.[1]?.textContent).toContain('25.0s');
    expect(timeline?.querySelector('[data-workflow-stage="verify"] [data-test-run="baseline"]')?.textContent).toContain('2.5s');
    expect(timeline?.querySelector('[data-test-run="baseline"]')?.textContent).toContain('E2E');
    expect(timeline?.querySelector('[data-test-run="performance"]')?.textContent).toContain('87.5');
    expect(timeline?.querySelector('[data-test-run="performance"]')?.getAttribute('data-result')).toBe('failed');
    expect(timeline?.querySelector('[data-test-run="fuzz"]')?.textContent).not.toContain('0.0s');
    expect(timeline?.querySelector('[data-test-run="exploratory"]')?.getAttribute('data-result')).toBe('skipped');

    const attempts = Array.from(timeline?.querySelectorAll('[data-workflow-attempt]') ?? []);
    expect(attempts.length).toBe(2);
    expect(attempts[0]?.textContent).toContain('1.');
    expect(attempts[0]?.textContent).toContain('backend-implementer');
    expect(attempts[0]?.querySelectorAll('time').length).toBe(2);
    expect(attempts[0]?.querySelector('[data-workflow-log-box="1"]')).toBeNull();
    expect(attempts[0]?.textContent).not.toContain('Missing alembic revision for coupons table');

    const attemptToggle = attempts[0]?.querySelector('[data-workflow-log-toggle="1"]');
    expect(attemptToggle instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      attemptToggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(attempts[0]?.querySelector('[data-workflow-log-box="1"]')?.textContent).toContain('backend-implementer · Failed');

    expect(attempts[0]?.textContent).not.toContain('/private/worktree');
    expect(attempts[0]?.textContent).not.toContain('sensitive-value');
    expect(attempts[1]?.textContent).toContain('2.');
    expect(attempts[1]?.querySelectorAll('time').length).toBe(2);
  });

  test('repair attempts follow FDA stage membership even when dispatched as verification', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    const getInsights = spyOn(appStudioApi, 'getInsights').mockImplementation(async (target, slice) =>
      runInsightsSchema.parse({
        ...buildInsightsResponse(slice ?? null, target),
        workflow_steps: [
          { step_number: 7, stage: 'verify', status: 'failed' },
          { step_number: 8, stage: 'issue-analysis', status: 'passed', attempt_orders: [1] },
        ],
        attempts: [{ order: 1, role: 'troubleshooter', stage: 'verify', session_id: 'repair',
          state: 'completed', started_at: '2026-12-14T09:53:00Z', finished_at: '2026-12-14T09:54:00Z' }],
      }));
    try {
      mount(<RunInsightsPane />);
      await waitForCondition(() => Boolean(container?.querySelector('[data-workflow-attempt]')));
      expect(container?.querySelector('[data-workflow-stage="issue-analysis"]')?.textContent).toContain('troubleshooter');
      expect(container?.querySelectorAll('[data-workflow-attempt]').length).toBe(1);
    } finally {
      getInsights.mockRestore();
    }
  });

  test('live checks supersede the last report only for the workspace being verified', async () => {
    const { resolvePreviewWorkspaceKey } = await import('@/stores/appStudioStageHelpers');
    const { activeSliceId, activeTargetDirectory } = useAppStudioStore.getState();
    const workspace = resolvePreviewWorkspaceKey(activeSliceId, activeTargetDirectory);
    mockState.testRuns = [{ family: 'fuzz', status: 'passed', passed: 21, duration_ms: 500 }];
    mount(<RunInsightsPane />);
    const fuzz = () => container?.querySelector('[data-test-run="fuzz"]');
    await waitForCondition(() => fuzz()?.getAttribute('data-result') === 'passed');
    const start = async (key: string) => {
      await act(async () => {
        useAppStudioStageStore.setState({
          deepAcceptanceBySlice: {
            [key]: { status: 'running', stages: [{ stage: 'fuzz', status: 'running' }], summary: '', errors: [] },
          },
        });
      });
    };
    await start('other-workspace');
    expect(fuzz()?.textContent).toContain('21/21');
    await start(workspace);
    expect(fuzz()?.getAttribute('data-result')).toBe('running');
    expect(fuzz()?.textContent).not.toContain('500 ms');
    expect(fuzz()?.textContent).not.toContain('21/21');
  });

  test('EvalMetricsView renders 25 tri-state metrics without faking unavailable as 0% and surfaces live session telemetry with a missing-data label', async () => {
    useAppStudioStore.getState().setActiveInsightsSection('eval');
    mount(<RunInsightsPane />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-eval-metrics-view="true"]')));

    const allMetricRows = Array.from(container?.querySelectorAll('[data-eval-metric-key]') ?? []);
    expect(allMetricRows.length).toBe(25);

    const unavailRow = container?.querySelector('[data-eval-metric-key="strict_span_match_rate"]');
    expect(unavailRow?.getAttribute('data-eval-metric-status')).toBe('unavailable');
    expect(unavailRow?.textContent).toContain('Not collected');
    expect(unavailRow?.textContent).not.toContain('0%');
    expect(unavailRow?.textContent).toContain('No complete strict comparison');

    const naRow = container?.querySelector('[data-eval-metric-key="fullstack_scenario_pass_rate"]');
    expect(naRow?.getAttribute('data-eval-metric-status')).toBe('not_applicable');
    expect(naRow?.textContent).toContain('—');
    expect(naRow?.textContent).not.toContain('0%');

    const zeroMeasuredRow = container?.querySelector('[data-eval-metric-key="end_to_end_pass_rate"]');
    expect(zeroMeasuredRow?.getAttribute('data-eval-metric-status')).toBe('measured');
    expect(zeroMeasuredRow?.textContent).toContain('0%');

    const telemetryPanel = container?.querySelector('[data-eval-live-telemetry="true"]');
    expect(telemetryPanel?.textContent).toContain('Not collected');
    expect(telemetryPanel?.textContent).not.toContain('$0.00');

    await act(async () => {
      useGlobalSessionsStore.getState().applySnapshot(
        [
          makeMockSession({
            id: 'ses-cart-main',
            directory: '/workspace/.worktrees/shop-app/cart-coupon',
            cost: 0.0425,
            inputTokens: 1000,
            outputTokens: 500,
            reasoningTokens: 200,
            cacheRead: 3000,
            cacheWrite: 0,
          }),
          makeMockSession({
            id: 'ses-impl-2',
            parentID: 'ses-cart-main',
            directory: '/workspace/.worktrees/shop-app/cart-coupon',
            cost: 0.0175,
            inputTokens: 1000,
            outputTokens: 300,
            reasoningTokens: 0,
            cacheRead: 1000,
            cacheWrite: 0,
          }),
        ],
        [],
        'ready',
      );
      useSessionUIStore.setState({
        currentSessionId: 'ses-cart-main',
        currentSessionDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
      });
    });

    await waitForCondition(
      () => (container?.querySelector('[data-eval-live-telemetry="true"]')?.textContent ?? '').includes('$0.06'),
    );
    const liveText = container?.querySelector('[data-eval-live-telemetry="true"]')?.textContent ?? '';
    expect(liveText).toContain('7.0K');
    expect(liveText).toContain('66.7%');
    expect(liveText).toContain('$0.06');

    const unavailFilter = container?.querySelector('[data-eval-filter="unavailable"]');
    expect(unavailFilter instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      unavailFilter?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const filteredRows = Array.from(container?.querySelectorAll('[data-eval-metric-key]') ?? []);
    expect(filteredRows.length).toBe(1);
    expect(filteredRows[0]?.getAttribute('data-eval-metric-key')).toBe('strict_span_match_rate');
  });

  test('project suggestions remain available without a current recap and only pending items count', async () => {
    useAppStudioStore.setState({ activeRequirementStatus: 'finalized' });
    const project = useAppStudioStore.getState().requirementsByProject['/workspace/shop-app'];
    useAppStudioStore.setState({
      requirementsByProject: {
        '/workspace/shop-app': {
          ...project,
          archived: [{ ...project.active[0], title: 'Previous order', slice_id: 'earlier-order', archived: true }],
        },
      },
    });
    mockState.candidates[0].proposed_at_run_id = 'earlier-order@run1';
    mockState.candidates[1].proposed_at_run_id = '';
    mockState.candidates[2].note = 'See /workspace/.worktrees/private';
    useAppStudioStore.getState().setActiveInsightsSection('retro');
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(container?.textContent).toContain('Project improvements');
    expect(container?.textContent).toContain('No retrospective found');
    expect(/ImprovementLedgerV1|\bSUT\b|\bRetro\b|L1|L2|\.worktrees\//.test(container?.textContent ?? '')).toBe(false);
    expect(container?.querySelector('[data-run-insights-nav-item="retro"]')?.textContent).toContain('2');
    expect(container?.querySelector('[data-retro-layer="sut_knowledge"]')?.textContent).toContain('Previous order');
    expect(container?.querySelector('[data-retro-layer="agent_skill"]')?.textContent).toContain('Project');
    expect(container?.querySelector('[data-retro-layer="platform_engine"]')?.textContent).toContain('Tool issue');
    expect(container?.querySelector('[data-retro-apply]')?.textContent).toContain('Save project knowledge');
    expect(container?.textContent).toContain('Create strategy draft');
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-retro-apply]')?.click(); });
    expect(container?.textContent).toContain('project decision record');
    expect(container?.querySelector('[data-retro-confirm]')).not.toBeNull();
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-retro-cancel]')?.click(); });
    expect(container?.querySelector('[data-retro-confirm]')).toBeNull();
    expect(container?.querySelector<HTMLButtonElement>('[data-retro-apply]')?.disabled).toBe(false);
    expect(mockState.decideCalls).toHaveLength(0);
  });

  test('an archived requirement can decide only while it is the latest delivered requirement', async () => {
    mockState.keepRequirement = true;
    const tree = useAppStudioStore.getState().requirementsByProject['/workspace/shop-app'];
    const archive = tree.project_dir + '/.fda/runs/cart-coupon';
    useAppStudioStore.setState({
      activeTargetDirectory: archive, activeRequirementStatus: 'finalized', activeInsightsSection: 'retro',
      requirementsByProject: { [tree.project_dir]: {
        ...tree, active: [], archived: [{
          ...tree.active[0], archived: true, worktree_dir: archive, status: 'finalized', lifecycle: 'finalized',
        }],
      } },
    });
    mockState.insightFields = { retro_ledger: { latest_run_id: 'new-checkout@run2' } };
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    const apply = () => container?.querySelector<HTMLButtonElement>('[data-retro-apply]');
    const dismiss = () => container?.querySelector<HTMLButtonElement>('[data-retro-reject]');
    expect(apply()?.disabled).toBe(true);
    expect(dismiss()?.disabled).toBe(true);
    expect(container?.textContent).toContain('latest delivered requirement');
    await act(async () => { apply()?.click(); });
    expect(container?.querySelector('[data-retro-confirm]')).toBeNull();
    expect(mockState.decideCalls).toHaveLength(0);

    mockState.insightFields = { retro_ledger: { latest_run_id: 'cart-coupon@run2' } };
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(apply()?.disabled).toBe(false);
    expect(dismiss()?.disabled).toBe(false);
    mockState.decideErrorMessage = 'Improvement decisions require the selected archive to be the current delivered slice';
    await act(async () => { dismiss()?.click(); });
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-retro-confirm]')?.click(); });
    expect(mockState.getCalls.at(-1)).toEqual({ targetDir: archive, sliceId: 'cart-coupon' });
    expect(mockState.decideCalls[0]?.body).toEqual({
      target_dir: tree.project_dir, action: 'reject', slice_id: 'cart-coupon', yes: false,
    });
    expect(container?.querySelector('[data-retro-error]')?.textContent).toContain('latest delivered requirement');
    expect(apply()?.disabled).toBe(true);
    expect(dismiss()?.disabled).toBe(true);
    expect(container?.querySelector<HTMLButtonElement>('[data-retro-confirm]')?.disabled).toBe(true);
    expect(container?.querySelectorAll<HTMLButtonElement>('[data-retro-apply]')[1].disabled).toBe(true);
    expect(container?.querySelectorAll<HTMLButtonElement>('[data-retro-reject]')[1].disabled).toBe(true);
    expect(mockState.decideCalls).toHaveLength(1);
  });

  test('suggestions identify observed problems and modules separately from decision notes', async () => {
    const [rule, adapter, another] = mockState.candidates;
    rule.event.key = 'l2.spec-reconfirm';
    rule.event.module = '/workspace/.worktrees/private';
    rule.note = '';
    adapter.event.key = 'l1.adapter';
    adapter.note = '';
    mockState.candidates = [rule, adapter, {
      ...adapter, id: another.id, event: { ...adapter.event, module: 'payments' }, note: 'Check with the payments team',
    }];
    useAppStudioStore.getState().setActiveInsightsSection('retro');
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    const cards = container?.querySelectorAll('[data-retro-card]');
    expect(cards?.[0].querySelector('h4')?.textContent).toContain('Specification needs confirmation');
    expect(cards?.[1].querySelector('h4')?.textContent).toContain('Test adapter needs repair');
    expect(cards?.[2].querySelector('h4')?.textContent).toContain('Test adapter needs repair');
    expect(cards?.[1].textContent).toContain('coupons');
    expect(cards?.[2].textContent).toContain('payments');
    expect(cards?.[2].querySelector('p')?.textContent).toContain('Check with the payments team');
    expect(/l1\.adapter|l2\.spec-reconfirm|\.worktrees/.test(container?.textContent ?? '')).toBe(false);
  });

  test('unavailable insights offer retry and an empty project has one next action', async () => {
    mockState.candidates = [];
    mockState.getErrorMessage = 'unavailable';
    useAppStudioStore.getState().setActiveInsightsSection('retro');
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    expect(container?.querySelector('[data-retro-empty]')).toBeNull();
    mockState.getErrorMessage = null;
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-error] button')?.click(); });
    expect(container?.querySelectorAll('[data-retro-empty]')).toHaveLength(1);
    expect(container?.querySelector('[data-retro-layer]')).toBeNull();
    expect(container?.querySelector('[data-run-insights-nav-item="retro"]')?.textContent).toBe('Suggestions');
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-retro-empty] button')?.click(); });
    expect(container?.querySelector('[data-run-insights-nav-item="workflow"]')?.getAttribute('aria-selected')).toBe('true');
    expect(mockState.decideCalls).toHaveLength(0);
  });

  test('a permission refusal locks this suggestion until refresh and does not follow the candidate elsewhere', async () => {
    mockState.keepRequirement = true;
    mockState.decideErrorMessage = 'Permission denied /workspace/.worktrees/private';
    mockState.decideErrorStatus = 403;
    useAppStudioStore.getState().setActiveInsightsSection('retro');
    mount(<RunInsightsPane />);
    await flushMicrotasks();
    const apply = () => container?.querySelector<HTMLButtonElement>('[data-retro-apply]');
    const confirm = () => container?.querySelector<HTMLButtonElement>('[data-retro-confirm]');
    await act(async () => { apply()?.click(); });
    await act(async () => { confirm()?.click(); });
    expect(container?.querySelector('[data-retro-error]')?.textContent).toContain('permission');
    expect(container?.textContent).not.toContain('.worktrees');
    expect(apply()?.disabled).toBe(true);
    expect(container?.querySelector<HTMLButtonElement>('[data-retro-reject]')?.disabled).toBe(true);
    await act(async () => { apply()?.click(); });
    expect(mockState.decideCalls).toHaveLength(1);
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(apply()?.disabled).toBe(false);
    await act(async () => { confirm()?.click(); });
    expect(apply()?.disabled).toBe(true);
    await act(async () => { setupStudioContext({ sliceId: 'other' }); });
    expect(container?.querySelector('[data-retro-error]')).toBeNull();
    expect(apply()?.disabled).toBe(false);
  });

  test('RetroLedgerView renders 3 layers, handles apply/reject mutations, locks per item while in-flight, and surfaces errors', async () => {
    mockState.keepRequirement = true;
    useAppStudioStore.getState().setActiveInsightsSection('retro');
    mount(<RunInsightsPane />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-retro-ledger-view="true"]')));

    const layerSections = Array.from(container?.querySelectorAll('[data-retro-layer]') ?? []).map((el) =>
      el.getAttribute('data-retro-layer'),
    );
    expect(layerSections).toEqual(['sut_knowledge', 'agent_skill', 'platform_engine']);

    const candA = `improvement-${'a'.repeat(24)}`;
    const candB = `improvement-${'b'.repeat(24)}`;

    mockState.holdDecideUntilRelease = true;
    const applyBtnA = container?.querySelector(`[data-retro-apply="${candA}"]`);
    const rejectBtnA = container?.querySelector(`[data-retro-reject="${candA}"]`);
    const applyBtnB = container?.querySelector(`[data-retro-apply="${candB}"]`);
    expect(applyBtnA instanceof HTMLButtonElement).toBe(true);
    expect(rejectBtnA instanceof HTMLButtonElement).toBe(true);
    expect(applyBtnB instanceof HTMLButtonElement).toBe(true);

    await act(async () => {
      applyBtnA?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(mockState.decideCalls).toHaveLength(0);
    const confirmA = container?.querySelector<HTMLButtonElement>('[data-retro-confirm]');
    await act(async () => { confirmA?.click(); });
    await flushMicrotasks();

    const lockedApplyA = container?.querySelector(`[data-retro-apply="${candA}"]`);
    const lockedRejectA = container?.querySelector(`[data-retro-reject="${candA}"]`);
    const unlockedApplyB = container?.querySelector(`[data-retro-apply="${candB}"]`);
    expect(lockedApplyA instanceof HTMLButtonElement && lockedApplyA.disabled).toBe(true);
    expect(lockedRejectA instanceof HTMLButtonElement && lockedRejectA.disabled).toBe(true);
    expect(unlockedApplyB instanceof HTMLButtonElement && unlockedApplyB.disabled).toBe(false);

    await act(async () => {
      confirmA?.click();
    });
    expect(mockState.decideCalls.length).toBe(1);

    mockState.holdDecideUntilRelease = false;
    await act(async () => {
      mockState.releaseDecide?.();
      mockState.releaseDecide = null;
    });

    await waitForCondition(
      () =>
        container?.querySelector(`[data-retro-card="${candA}"]`)?.getAttribute('data-retro-state') ===
        'applied_observing',
    );
    expect(mockState.decideCalls[0]).toEqual({
      candidateId: candA,
      body: {
        target_dir: '/workspace/.worktrees/shop-app/cart-coupon',
        action: 'apply',
        slice_id: 'cart-coupon',
        yes: true,
      },
    });

    mockState.decideErrorMessage = 'Improvement conflicts with an authored L1 invariant';
    await act(async () => {
      container?.querySelector(`[data-retro-reject="${candB}"]`)?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container?.textContent).toContain('next 2');
    const confirmB = () => container?.querySelector<HTMLButtonElement>('[data-retro-confirm]');
    await act(async () => { confirmB()?.click(); });

    await waitForCondition(() => Boolean(container?.querySelector(`[data-retro-error="${candB}"]`)));
    await act(async () => { container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh]')?.click(); });
    expect(container?.querySelector(`[data-retro-error="${candB}"]`)?.textContent).toContain('existing rule');
    expect(container?.textContent).not.toContain('L1');
    expect(container?.querySelector('[data-run-insights-nav-item="retro"]')?.textContent).toContain('1');
    const unlockedRejectB = container?.querySelector(`[data-retro-reject="${candB}"]`);
    expect(unlockedRejectB instanceof HTMLButtonElement && unlockedRejectB.disabled).toBe(false);

    mockState.decideErrorMessage = '--password hidden-value';
    await act(async () => { confirmB()?.click(); });
    expect(container?.textContent).not.toContain('hidden-value');
    expect(container?.querySelector('[data-retro-error]')?.textContent).toContain('Decision unconfirmed');
    mockState.decideErrorMessage = null;
    await act(async () => { confirmB()?.click(); });

    await waitForCondition(
      () =>
        container?.querySelector(`[data-retro-card="${candB}"]`)?.getAttribute('data-retro-state') ===
        'rejected',
    );
    expect(container?.querySelector('[data-run-insights-nav-item="retro"]')?.textContent).toBe('Suggestions');
    expect(mockState.decideCalls.at(-1)).toEqual({
      candidateId: candB,
      body: {
        target_dir: '/workspace/.worktrees/shop-app/cart-coupon',
        action: 'reject',
        slice_id: 'cart-coupon',
        yes: false,
      },
    });
  });

  test('normalizes trailing-slash targetDirectory, resets local state on slice switch, and aborts in-flight fetch on switch/unmount', async () => {
    setupStudioContext({
      targetDirectory: '/workspace/.worktrees/shop-app/cart-coupon/',
      sliceId: 'cart-coupon',
    });

    useAppStudioStore.getState().setActiveInsightsSection('eval');
    mount(<RunInsightsPane />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-eval-metrics-view="true"]')));
    expect(mockState.getCalls[0]).toEqual({
      targetDir: '/workspace/.worktrees/shop-app/cart-coupon',
      sliceId: 'cart-coupon',
    });

    const unavailFilter = container?.querySelector('[data-eval-filter="unavailable"]');
    await act(async () => {
      unavailFilter?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelectorAll('[data-eval-metric-key]').length).toBe(1);

    mockState.holdInsightsUntilRelease = true;
    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/billing-ws',
        activeSliceId: 'billing-ws',
      });
    });
    await flushMicrotasks();

    mockState.holdInsightsUntilRelease = false;
    await act(async () => {
      mockState.releaseInsights?.();
      mockState.releaseInsights = null;
    });

    await waitForCondition(
      () =>
        mockState.getCalls.some((call) => call.sliceId === 'billing-ws') &&
        (container?.textContent ?? '').includes('暂无 Eval 评测摘要'),
    );

    await act(async () => {
      container?.querySelector('[data-run-insights-nav-item="workflow"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-workflow-attempt]')));
    expect(container?.textContent).toContain('billing-agent');
    expect(container?.textContent).not.toContain('backend-implementer');

    mockState.holdInsightsUntilRelease = true;
    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
        activeSliceId: 'cart-coupon',
      });
    });
    await flushMicrotasks();
    const abortsBeforeUnmount = mockState.abortedSignalsCount;

    await act(async () => {
      mountedRoot?.unmount();
    });
    mountedRoot = null;
    expect(mockState.abortedSignalsCount).toBeGreaterThan(abortsBeforeUnmount);
    mockState.holdInsightsUntilRelease = false;
    mockState.releaseInsights?.();
    mockState.releaseInsights = null;
  });

  test('isolates Token/USD telemetry across projects sharing the same slice_id and guards liveSessionsById when currentSessionDirectory is null', async () => {
    const childStores = new ChildStoreManager();
    const sdk = OpenCode.make({ baseUrl: 'http://run-insights-guard.test' });
    const runtime = {
      runtimeKey: 'guard-runtime',
      childStores,
      messageLoader: new SessionMessageLoader(childStores, {
        sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) },
        runtimeKey: 'guard-runtime',
      }),
      sdk,
      currentDirectory: {
        get: () => '/workspace/.worktrees/shop-app/cart-coupon',
        subscribe: () => () => undefined,
      },
    };

    try {
      const otherDir = '/workspace/.worktrees/billing-app/cart-coupon';
      const otherLiveStore = childStores.ensureChild(otherDir, { bootstrap: false });
      otherLiveStore.setState({
        session: [
          makeMockSession({
            id: 'ses-other-live-current',
            directory: otherDir,
            cost: 1.5,
            inputTokens: 9000,
            outputTokens: 1000,
            reasoningTokens: 0,
            cacheRead: 0,
            cacheWrite: 0,
          }),
        ],
      });

      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
        activeSliceId: 'cart-coupon',
        requirementsByProject: {
          '/workspace/shop-app': {
            schema_version: '1',
            project_dir: '/workspace/shop-app',
            project_name: 'shop-app',
            worktrees_bucket: '/workspace/.worktrees/shop-app',
            active: [
              {
                slice_id: 'cart-coupon',
                title: 'Shop Coupon',
                requirement: 'Shop requirement',
                track: 'feature',
                scope: 'fullstack',
                status: 'needs_attention',
                lifecycle: 'paused',
                worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
                branch: 'slice/cart-coupon',
                main_session_id: 'ses-shop-main',
                prototype_ready: false,
                preview_ready: false,
                preview_dirty: false,
                fast_verify_passed: false,
                deep_acceptance_passed: false,
                archived: false,
              },
            ],
            archived: [],
          },
          '/workspace/billing-app': {
            schema_version: '1',
            project_dir: '/workspace/billing-app',
            project_name: 'billing-app',
            worktrees_bucket: '/workspace/.worktrees/billing-app',
            active: [
              {
                slice_id: 'cart-coupon',
                title: 'Billing Coupon',
                requirement: 'Other project slice with colliding ID',
                track: 'feature',
                scope: 'fullstack',
                status: 'needs_attention',
                lifecycle: 'paused',
                worktree_dir: otherDir,
                branch: 'slice/cart-coupon',
                main_session_id: 'ses-billing-main',
                prototype_ready: false,
                preview_ready: false,
                preview_dirty: false,
                fast_verify_passed: false,
                deep_acceptance_passed: false,
                archived: false,
              },
            ],
            archived: [],
          },
        },
      });

      useGlobalSessionsStore.getState().applySnapshot(
        [
          makeMockSession({
            id: 'ses-shop-main',
            directory: '/workspace/.worktrees/shop-app/cart-coupon',
            cost: 0.05,
            inputTokens: 1000,
            outputTokens: 500,
            reasoningTokens: 0,
            cacheRead: 0,
            cacheWrite: 0,
          }),
          makeMockSession({
            id: 'unrelated-shop-chat',
            directory: '/workspace/.worktrees/shop-app/cart-coupon',
            cost: 0.7,
            inputTokens: 5000,
            outputTokens: 1000,
            reasoningTokens: 0,
            cacheRead: 0,
            cacheWrite: 0,
          }),
          makeMockSession({
            id: 'ses-billing-main',
            directory: otherDir,
            cost: 0.9,
            inputTokens: 8000,
            outputTokens: 2000,
            reasoningTokens: 0,
            cacheRead: 0,
            cacheWrite: 0,
          }),
          makeMockSession({
            id: 'ses-billing-child',
            parentID: 'ses-billing-main',
            directory: otherDir,
            cost: 0.4,
            inputTokens: 4000,
            outputTokens: 1000,
            reasoningTokens: 0,
            cacheRead: 0,
            cacheWrite: 0,
          }),
        ],
        [],
        'ready',
      );
      useSessionUIStore.setState({
        currentSessionId: 'ses-other-live-current',
        currentSessionDirectory: null,
      });

      useAppStudioStore.getState().setActiveInsightsSection('eval');
      mount(
        <SyncRuntimeContext.Provider value={runtime}>
          <RunInsightsPane />
        </SyncRuntimeContext.Provider>,
      );
      await flushMicrotasks();

      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-eval-live-telemetry="true"]')),
      );
      const liveText = container?.querySelector('[data-eval-live-telemetry="true"]')?.textContent ?? '';
      expect(liveText).toContain('1.5K');
      expect(liveText).toContain('$0.05');
      expect(liveText).not.toContain('$1.35');
      expect(liveText).not.toContain('$2.85');
      expect(liveText).toContain('已关联 1 个活跃/历史会话');
      await act(async () => {
        useSessionUIStore.setState({ currentSessionId: 'unrelated-shop-chat', currentSessionDirectory: null });
      });
      expect(container?.querySelector('[data-eval-live-telemetry]')?.textContent).toContain('$0.05');
    } finally {
      if (mountedRoot) {
        await act(async () => {
          mountedRoot?.unmount();
        });
        mountedRoot = null;
      }
      childStores.disposeAll();
    }
  });

  test('reactively updates telemetry when SyncRuntimeContext child store receives assistant message updates without global mutationRevision changing', async () => {
    const shopWorktree = '/workspace/.worktrees/shop-app/cart-coupon';
    const childStores = new ChildStoreManager();
    const sdk = OpenCode.make({ baseUrl: 'http://run-insights-stream.test' });
    const runtime = {
      runtimeKey: 'stream-runtime',
      childStores,
      messageLoader: new SessionMessageLoader(childStores, {
        sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) },
        runtimeKey: 'stream-runtime',
      }),
      sdk,
      currentDirectory: {
        get: () => shopWorktree,
        subscribe: () => () => undefined,
      },
    };

    try {
      const dirStore = childStores.ensureChild(shopWorktree, { bootstrap: false });
      dirStore.setState({
        session: [
          makeMockSession({
            id: 'ses-stream-only',
            parentID: 'ses-impl-1',
            directory: shopWorktree,
            cost: 0,
            inputTokens: 0,
            outputTokens: 0,
            reasoningTokens: 0,
            cacheRead: 0,
            cacheWrite: 0,
          }),
        ],
        message: {},
      });
      useSessionUIStore.setState({
        currentSessionId: 'ses-stream-only',
        currentSessionDirectory: shopWorktree,
      });
      const initialMutationRevision = useGlobalSessionsStore.getState().mutationRevision;

      useAppStudioStore.getState().setActiveInsightsSection('eval');
      mount(
        <SyncRuntimeContext.Provider value={runtime}>
          <RunInsightsPane />
        </SyncRuntimeContext.Provider>,
      );
      await flushMicrotasks();

      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-eval-live-telemetry="true"]')),
      );
      const beforeText = container?.querySelector('[data-eval-live-telemetry="true"]')?.textContent ?? '';
      expect(beforeText).toContain('Not collected');
      expect(beforeText).not.toContain('$0.08');

      const streamedAssistantMsg: Message = {
        id: 'msg-assistant-stream-1',
        sessionID: 'ses-stream-only',
        role: 'assistant',
        time: { created: 10 },
        agent: 'build',
        providerID: 'test',
        modelID: 'test',
        tokens: {
          input: 1200,
          output: 300,
          reasoning: 0,
          cache: { read: 1500, write: 0 },
        },
        cost: 0.08,
      };

      await act(async () => {
        dirStore.setState({
          message: { 'ses-stream-only': [streamedAssistantMsg] },
        });
      });

      await waitForCondition(() =>
        (container?.querySelector('[data-eval-live-telemetry="true"]')?.textContent ?? '').includes('$0.08'),
      );
      expect(useGlobalSessionsStore.getState().mutationRevision).toBe(initialMutationRevision);
      const afterText = container?.querySelector('[data-eval-live-telemetry="true"]')?.textContent ?? '';
      expect(afterText).toContain('3.0K');
      expect(afterText).toContain('55.6%');
      expect(afterText).toContain('$0.08');
    } finally {
      if (mountedRoot) {
        await act(async () => {
          mountedRoot?.unmount();
        });
        mountedRoot = null;
      }
      childStores.disposeAll();
    }
  });

  test('prioritizes failed/blocked workflow steps over earlier waiting gates and distinguishes negative and positive retro deltas', async () => {
    const origGetInsights = mockState.customSteps;
    mockState.customSteps = [
      {
        step_number: 1,
        stage: 'clarify',
        label_zh: '需求澄清',
        label_en: 'Clarify',
        execution_kind: 'gate',
        status: 'waiting',
        attempt_count: 0,
        summary: 'Waiting for secondary check',
        error_summary: 'Waiting gate notice should not shadow failed step',
        output_refs: [],
      },
      {
        step_number: 2,
        stage: 'verify',
        label_zh: '跑封存用例',
        label_en: 'Independent verification',
        execution_kind: 'command',
        status: 'failed',
        attempt_count: 1,
        summary: 'Verify failed',
        error_summary: 'Actual failed step diagnostic',
        route_decision: 'fix_code',
        output_refs: [],
      },
    ];
    try {
      mount(<RunInsightsPane />);
      await flushMicrotasks();
      await waitForCondition(() => Boolean(container?.querySelector('[data-workflow-gate-notice="true"]')));
      await act(async () => {
        container?.querySelector('[data-workflow-log-toggle="gate"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      const noticeText = container?.querySelector('[data-workflow-gate-notice="true"]')?.textContent ?? '';
      expect(noticeText).toContain('2. verify · Failed');
      expect(noticeText).not.toContain('Waiting gate notice should not shadow failed step');

      await act(async () => {
        container?.querySelector('[data-run-insights-nav-item="retro"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await waitForCondition(() => Boolean(container?.querySelector('[data-retro-delta-metric="env_interruption_count"]')));
      const negBadge = container?.querySelector('[data-retro-delta-metric="env_interruption_count"]');
      expect(negBadge?.textContent).toContain('-15%');
      expect(negBadge?.className).toContain('--status-error-text');
      expect(negBadge?.className).not.toContain('--status-success-text');
      const positive = container?.querySelector('[data-retro-delta-metric="strict_span_match_rate"]');
      expect(positive?.className).toContain('--status-success-text');
    } finally {
      mockState.customSteps = origGetInsights;
    }
  });

  test('RetroLedgerView displays retro_record summary, artifacts, and observed retro_patterns when proposals are empty', async () => {
    setupStudioContext({ sliceId: 'items-list-contract' });
    mockState.candidates = [];
    mockState.retroRecord = {
      schema_version: '1',
      slice_id: 'items-list-contract',
      summary: {
        schema_version: '1',
        slice_id: 'items-list-contract',
        verified_commit_sha: 'cb8eda2622a87040fc8dfa1d37b7e547c029a31e',
        verified_at: '2026-12-11T11:38:19.530686Z',
        stage_attempts: { ignite: 2, clarify: 4 },
        stage_seconds: { ignite: 22.5, clarify: 625.7 },
        friction_events: [
          {
            layer: 'platform_engine',
            key: 'ignition-blocked',
            stage: 'ignite',
            module: 'project',
          },
        ],
      },
      episodic: {
        run_id: 'items-list-contract@cb8eda2622a87040fc8dfa1d37b7e547c029a31e',
        ingested: true,
        ingested_runs: 1,
        hotspots: [],
        patterns: [],
        promotion_suggested_fingerprints: [],
      },
      knowledge_paths: ['knowledge/domains/items/spec.yaml'],
      baseline_paths: ['qa/baselines/items/retro-items-list-contract.case.yaml'],
      improvements: [],
    };
    mockState.retroPatterns = [
      {
        fingerprint: DUMMY_SHA_C,
        event: {
          layer: 'platform_engine',
          key: 'ignition-blocked',
          stage: 'ignite',
          module: 'project',
        },
        occurrences: 1,
        distinct_slices: ['items-list-contract'],
        promotion_suggested: false,
      },
    ];

    useAppStudioStore.getState().setActiveInsightsSection('retro');
    mount(<RunInsightsPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-retro-observation-summary="true"]')));

    const summaryEl = container?.querySelector('[data-retro-observation-summary="true"]');
    expect(container?.textContent).toContain('No project suggestions found');
    expect(summaryEl?.textContent).toContain('knowledge/domains/items/spec.yaml');
    expect(summaryEl?.textContent).toContain('qa/baselines/items/retro-items-list-contract.case.yaml');

    const patternEl = container?.querySelector(`[data-retro-pattern="${DUMMY_SHA_C}"]`);
    expect(patternEl).not.toBeNull();
    expect(patternEl?.textContent).toContain('Environment setup was blocked');
    expect(patternEl?.textContent).toContain('1/2');
  });

  test('shows the signed fuzz result separately from a missing historical comparison', async () => {
    mockState.qualityBaselineProgress = { openapi_fuzz: 'pending' };
    mockState.testRuns = [{ family: 'fuzz', status: 'passed', passed: 2, baseline_status: 'unavailable' }];
    mount(
      <RequirementWorkflowCard
        sliceId="cart-coupon"
        targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
        title="Cart coupon flow"
        requirementStatus="preview_ready"
        build={undefined}
        sessionBusy={false}
        driftReasons={[]}
        onConfirm={() => {}}
      />,
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-workflow="verify"]')));
    const rows = Array.from(container?.querySelectorAll('details li') ?? []).map((row) => row.textContent);
    expect(rows).toContain('openapi_fuzz_baselineunavailable');
    expect(rows).toContain('openapi_fuzzpassed');
  });

  test('RequirementWorkflowCard merges build progress, hides step numbers, and folds qualityProgress and internal steps', async () => {
    mockState.qualityBaselineProgress = {
      python_ruff: 'completed',
      openapi_fuzz: 'failed',
    };

    mount(
      <RequirementWorkflowCard
        sliceId="cart-coupon"
        targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
        title="Cart coupon flow"
        requirementStatus="building"
        build={{
          status: 'preview_ready',
          blockingStep: null,
          stages: [
            { stage: 'ignite', status: 'passed', detail: 'ok' },
            { stage: 'smoke', status: 'passed', detail: 'ok' },
          ],
          summary: '',
          errors: [],
        }}
        sessionBusy={false}
        driftReasons={[]}
        onConfirm={() => {}}
      />,
    );

    await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-workflow="verify"]')));
    const card = container?.querySelector('[data-app-studio-workflow="verify"]');
    expect(card?.getAttribute('data-app-studio-build-progress')).toBe('true');
    expect(card?.textContent).not.toContain('6 / 7');

    const details = card?.querySelector('details[data-app-studio-workflow-details="true"]');
    expect(details).not.toBeNull();
    expect(details?.hasAttribute('open')).toBe(false);
    expect(details?.textContent).toContain('python_ruff');
    expect(details?.textContent).toContain('openapi_fuzz');
  });

  test('RequirementWorkflowCard stays hidden on idle pending intake stub and omits pending background checks once clarify is waiting', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    let clarifyStatus: 'pending' | 'waiting' = 'pending';
    let loadedCount = 0;
    const getInsightsSpy = spyOn(appStudioApi, 'getInsights').mockImplementation(async (target, slice) => {
      loadedCount += 1;
      return runInsightsSchema.parse({
        ...buildInsightsResponse(slice ?? null, target),
        lifecycle: 'clarifying',
        quality_baseline_progress: {
          python_ruff: 'pending',
          python_pyright: 'pending',
        },
        workflow_steps: [
          {
            step_number: 1,
            stage: 'clarify',
            label_zh: '需求与原型架构',
            label_en: 'Design & clarify',
            execution_kind: 'agent',
            status: clarifyStatus,
            attempt_count: 0,
            summary: '',
            output_refs: [],
          },
          {
            step_number: 2,
            stage: 'ignite',
            label_zh: '环境点火',
            label_en: 'Environment ignition',
            execution_kind: 'command',
            status: 'pending',
            attempt_count: 0,
            summary: '',
            output_refs: [],
          },
        ],
      });
    });

    try {
      mount(
        <RequirementWorkflowCard
          key="pending-stub"
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Cart coupon flow"
          requirementStatus="clarifying"
          build={undefined}
          sessionBusy={false}
          driftReasons={[]}
          onConfirm={() => {}}
        />,
      );
      await waitForCondition(() => loadedCount >= 1);
      await flushMicrotasks();
      expect(container?.querySelector('[data-app-studio-workflow]')).toBeNull();
      expect(container?.querySelector('[data-app-studio-confirm-build="true"]')).toBeNull();
      expect(container?.textContent ?? '').not.toContain('python_ruff');

      clarifyStatus = 'waiting';
      mount(
        <RequirementWorkflowCard
          key="waiting-draft"
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Cart coupon flow"
          requirementStatus="clarifying"
          build={undefined}
          sessionBusy={false}
          driftReasons={[]}
          onConfirm={() => {}}
        />,
      );
      await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-confirm-build="true"]')));
      expect(container?.querySelector('[data-app-studio-workflow="clarify"]')).not.toBeNull();
      expect(container?.querySelector('[data-app-studio-confirm-build="true"]')).not.toBeNull();
      expect(container?.querySelector('[data-app-studio-workflow-checks="true"]')).toBeNull();
    } finally {
      getInsightsSpy.mockRestore();
    }
  });

  test('preserves mounted QualityReportView selections on refresh failure and allows clearing a selected issue decision', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    qualityFixture = { saved: false, submissions: [] };
    try {
      useAppStudioStore.getState().setActiveInsightsSection('report');
      mount(<RunInsightsPane />);
      await flushMicrotasks();

      const selectors = Array.from(container?.querySelectorAll('select') ?? []);
      expect(selectors).toHaveLength(4);
      await act(async () => {
        selectors[1].value = 'known_issue';
        selectors[1].dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(selectors[1].value).toBe('known_issue');

      const failSpy = spyOn(appStudioApi, 'getInsights').mockRejectedValueOnce(new Error('FDA temporary 503'));
      try {
        await act(async () => {
          container?.querySelector<HTMLButtonElement>('[data-run-insights-refresh="true"]')?.click();
        });
        await flushMicrotasks();
      } finally {
        failSpy.mockRestore();
      }

      expect(container?.querySelector('[data-run-insights-error="true"]')?.textContent).toContain('FDA stage unavailable');
      const retainedSelectors = Array.from(container?.querySelectorAll('select') ?? []);
      expect(retainedSelectors).toHaveLength(4);
      expect(retainedSelectors[1].value).toBe('known_issue');
      expect(retainedSelectors[1].disabled).toBe(true);
      await refreshReport();
      expect(retainedSelectors[1].disabled).toBe(false);

      await act(async () => {
        retainedSelectors[1].value = '';
        retainedSelectors[1].dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(retainedSelectors[1].value).toBe('');
    } finally {
      qualityFixture = null;
    }
  });

  test('a repaired draft retires the old confirmation error without hiding a current failure', async () => {
    const { initialBuildProgress, reduceBuildStreamEvent } = await import('@/stores/appStudioStageHelpers');
    const renderFailure = (stage: string) => {
      const errors = ['Invalid route'];
      const failed = reduceBuildStreamEvent(initialBuildProgress(), {
        event: 'stage_finished', data: { stage, valid: false, sealed: false, errors },
      });
      const build = reduceBuildStreamEvent(failed, {
        event: 'build_finished', data: { status: 'failed', summary: 'Failed build', errors },
      });
      mount(
        <RequirementWorkflowCard
          key={stage}
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Cart coupon flow"
          requirementStatus="clarifying"
          build={build}
          sessionBusy={false}
          driftReasons={[]}
          onConfirm={() => {}}
        />,
      );
    };
    mockState.insightFields = { workflow_steps: [
      { step_number: 1, stage: 'clarify', status: 'waiting' },
      { step_number: 2, stage: 'ignite', status: 'pending' },
    ] };
    renderFailure('clarify');
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-workflow="clarify"]')));
    expect(container?.textContent).toContain('Invalid route');
    expect(container?.querySelector('[data-app-studio-retry-build]')).not.toBeNull();

    mockState.insightFields.workflow_steps = [
      { step_number: 1, stage: 'clarify', status: 'passed' },
      { step_number: 2, stage: 'ignite', status: 'pending' },
    ];
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-app-studio-workflow-refresh]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-workflow="ignite"]')));
    expect(container?.querySelector('[data-app-studio-resume-build]')).not.toBeNull();
    expect(container?.textContent).not.toContain('Invalid route');
    expect(container?.textContent).not.toContain('Failed build');
    expect(container?.querySelector('[data-app-studio-retry-build]')).toBeNull();

    renderFailure('ignite');
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-workflow="ignite"]')));
    expect(container?.textContent).toContain('Invalid route');
    expect(container?.querySelector('[data-app-studio-retry-build]')).not.toBeNull();
    expect(container?.querySelector('[data-app-studio-resume-build]')).toBeNull();
  });

  test('RequirementWorkflowCard renders continue-build button when S0 is confirmed and ignite is pending idle', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    let confirmClicks = 0;
    const getInsightsSpy = spyOn(appStudioApi, 'getInsights').mockImplementation(async (target, slice) =>
      runInsightsSchema.parse({
        ...buildInsightsResponse(slice ?? null, target),
        lifecycle: 'clarifying',
        workflow_steps: [
          {
            step_number: 1,
            stage: 'clarify',
            label_zh: '需求与原型架构',
            label_en: 'Design & clarify',
            execution_kind: 'gate',
            status: 'passed',
            attempt_count: 0,
            summary: 'clarify_ok',
            output_refs: [],
          },
          {
            step_number: 2,
            stage: 'ignite',
            label_zh: '环境点火',
            label_en: 'Environment ignition',
            execution_kind: 'command',
            status: 'pending',
            attempt_count: 0,
            summary: '',
            output_refs: [],
          },
        ],
      }),
    );

    try {
      mount(
        <RequirementWorkflowCard
          key="confirmed-idle"
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Cart coupon flow"
          requirementStatus="clarifying"
          build={{ status: 'awaiting_agent_stage', stages: [], summary: '', blockingStep: 'ignite', errors: [] }}
          sessionBusy={false}
          driftReasons={[]}
          onConfirm={() => {
            confirmClicks += 1;
          }}
        />,
      );
      await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-resume-build="true"]')));
      await act(async () => {
        container?.querySelector<HTMLButtonElement>('[data-app-studio-resume-build="true"]')?.click();
      });
      expect(confirmClicks).toBe(1);

      mount(
        <RequirementWorkflowCard
          key="confirmed-busy"
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Cart coupon flow"
          requirementStatus="clarifying"
          build={{ status: 'awaiting_agent_stage', stages: [], summary: '', blockingStep: 'ignite', errors: [] }}
          sessionBusy={true}
          driftReasons={[]}
          onConfirm={() => {}}
        />,
      );
      await flushMicrotasks();
      expect(container?.querySelector('[data-app-studio-resume-build="true"]')).toBeNull();
    } finally {
      getInsightsSpy.mockRestore();
    }
  });

  test('RequirementWorkflowCard renders lock-spec button after spec-review passes and resume button when spec-review is pending', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    let confirmClicks = 0;
    let mode: 'spec-waiting' | 'repro-waiting' | 'review-pending' = 'spec-waiting';
    const getInsightsSpy = spyOn(appStudioApi, 'getInsights').mockImplementation(async (target, slice) =>
      runInsightsSchema.parse({
        ...buildInsightsResponse(slice ?? null, target),
        lifecycle: 'clarifying',
        workflow_steps:
          mode === 'review-pending'
            ? [
                {
                  step_number: 1,
                  stage: 'clarify',
                  label_zh: '需求与原型架构',
                  label_en: 'Design & clarify',
                  execution_kind: 'gate',
                  status: 'passed',
                  attempt_count: 0,
                  summary: 'clarify_ok',
                  output_refs: [],
                },
                {
                  step_number: 4,
                  stage: 'spec',
                  label_zh: '契约与用例',
                  label_en: 'Contracts & cases',
                  execution_kind: 'agent',
                  status: 'passed',
                  attempt_count: 1,
                  summary: '',
                  output_refs: [],
                },
                {
                  step_number: 5,
                  stage: 'spec-review',
                  label_zh: '独立评审',
                  label_en: 'Independent review',
                  execution_kind: 'agent',
                  status: 'pending',
                  attempt_count: 0,
                  summary: '',
                  output_refs: [],
                },
              ]
            : [
                {
                  step_number: 1,
                  stage: 'clarify',
                  label_zh: '需求与原型架构',
                  label_en: 'Design & clarify',
                  execution_kind: 'gate',
                  status: mode === 'repro-waiting' ? 'skipped' : 'passed',
                  attempt_count: 0,
                  summary: mode === 'repro-waiting' ? '' : 'clarify_ok',
                  output_refs: [],
                },
                {
                  step_number: 4,
                  stage: mode === 'repro-waiting' ? 'repro' : 'spec',
                  label_zh: mode === 'repro-waiting' ? '复现用例' : '契约与用例',
                  label_en: mode === 'repro-waiting' ? 'Reproduction' : 'Contracts & cases',
                  execution_kind: 'agent',
                  status: 'waiting',
                  attempt_count: 1,
                  summary: '独立评审已通过。',
                  output_refs: [],
                },
                {
                  step_number: 5,
                  stage: 'spec-review',
                  label_zh: '独立评审',
                  label_en: 'Independent review',
                  execution_kind: 'agent',
                  status: 'passed',
                  attempt_count: 1,
                  summary: '',
                  output_refs: [],
                },
              ],
      }),
    );

    try {
      let inspectClicks = 0;
      mount(
        <RequirementWorkflowCard
          key="spec-waiting"
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Cart coupon flow"
          requirementStatus="clarifying"
          build={{ status: 'awaiting_agent_stage', stages: [], summary: '', blockingStep: 'spec', errors: [] }}
          sessionBusy={false}
          driftReasons={[]}
          onConfirm={() => {
            confirmClicks += 1;
          }}
          onInspectArchitecture={() => {
            inspectClicks += 1;
          }}
        />,
      );
      await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-lock-spec="true"]')));
      const lockBtn = container?.querySelector<HTMLButtonElement>('[data-app-studio-lock-spec="true"]');
      expect(lockBtn?.textContent).toContain('Confirm & build code');
      expect(container?.textContent).toContain('Architecture & contracts ready');
      expect(container?.textContent).toContain('Gate 2 · Confirm');
      expect(container?.textContent).toContain('Prototype confirmed');
      const inspectBtn = container?.querySelector<HTMLButtonElement>('[data-app-studio-inspect-spec="true"]');
      expect(inspectBtn).not.toBeNull();
      await act(async () => {
        inspectBtn?.click();
        lockBtn?.click();
      });
      expect(inspectClicks).toBe(1);
      expect(confirmClicks).toBe(1);

      mode = 'repro-waiting';
      mount(
        <RequirementWorkflowCard
          key="repro-waiting"
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Fix coupon bug"
          requirementStatus="clarifying"
          build={{ status: 'awaiting_agent_stage', stages: [], summary: '', blockingStep: 'repro', errors: [] }}
          sessionBusy={false}
          driftReasons={[]}
          onConfirm={() => {}}
        />,
      );
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-app-studio-lock-spec="true"]')?.textContent?.includes('Confirm repro & fix')),
      );

      mode = 'review-pending';
      mount(
        <RequirementWorkflowCard
          key="review-pending"
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Cart coupon flow"
          requirementStatus="clarifying"
          build={{ status: 'awaiting_agent_stage', stages: [], summary: '', blockingStep: 'spec-review', errors: [] }}
          sessionBusy={false}
          driftReasons={[]}
          onConfirm={() => {}}
        />,
      );
      await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-resume-build="true"]')));
      expect(container?.querySelector('[data-app-studio-lock-spec="true"]')).toBeNull();
    } finally {
      getInsightsSpy.mockRestore();
    }
  });

  test('RequirementWorkflowCard sums interleaved attempt durations, omits skipped checks, and shows ready-to-confirm spec row', async () => {
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    const getInsightsSpy = spyOn(appStudioApi, 'getInsights').mockImplementation(async (target, slice) =>
      runInsightsSchema.parse({
        ...buildInsightsResponse(slice ?? null, target),
        lifecycle: 'clarifying',
        quality_baseline_progress: {
          python_ruff: 'completed',
          frontend_tsc: 'skipped',
          openapi_fuzz: 'skipped',
        },
        attempts: [
          {
            order: 1,
            role: 'spec-author',
            stage: 'spec',
            session_id: 'att-1',
            state: 'completed',
            started_at: '2026-12-31T06:00:00Z',
            finished_at: '2026-12-31T06:02:00Z',
          },
          {
            order: 2,
            role: 'reviewer',
            stage: 'spec-review',
            session_id: 'att-2',
            state: 'failed',
            started_at: '2026-12-31T06:02:00Z',
            finished_at: '2026-12-31T06:03:00Z',
          },
          {
            order: 3,
            role: 'spec-author',
            stage: 'spec',
            session_id: 'att-3',
            state: 'completed',
            started_at: '2026-12-31T06:03:00Z',
            finished_at: '2026-12-31T06:06:00Z',
          },
          {
            order: 4,
            role: 'reviewer',
            stage: 'spec-review',
            session_id: 'att-4',
            state: 'completed',
            started_at: '2026-12-31T06:06:00Z',
            finished_at: '2026-12-31T06:07:00Z',
          },
        ],
        workflow_steps: [
          {
            step_number: 1,
            stage: 'clarify',
            label_zh: '需求与原型架构',
            label_en: 'Design & clarify',
            execution_kind: 'agent',
            status: 'passed',
            attempt_count: 1,
            started_at: '2026-12-31T05:59:59.990Z',
            ended_at: '2026-12-31T06:00:00.000Z',
            summary: 'clarify_ok',
            output_refs: [],
          },
          {
            step_number: 4,
            stage: 'spec',
            label_zh: '生成契约与用例',
            label_en: 'Contract & cases',
            execution_kind: 'agent',
            status: 'waiting',
            attempt_count: 2,
            attempt_orders: [1, 3],
            started_at: '2026-12-31T06:00:00Z',
            ended_at: '2026-12-31T06:06:00Z',
            summary: '架构与契约评审已通过，请审阅后点击「确认架构并生成代码」。',
            output_refs: [],
          },
          {
            step_number: 5,
            stage: 'spec-review',
            label_zh: '契约评审',
            label_en: 'Contract review',
            execution_kind: 'agent',
            status: 'passed',
            attempt_count: 2,
            attempt_orders: [2, 4],
            started_at: '2026-12-31T06:02:00Z',
            ended_at: '2026-12-31T06:07:00Z',
            summary: '',
            output_refs: [],
          },
        ],
      }),
    );

    try {
      mount(
        <RequirementWorkflowCard
          key="interleaved-gate2"
          sliceId="cart-coupon"
          targetDirectory="/workspace/.worktrees/shop-app/cart-coupon"
          title="Cart coupon flow"
          requirementStatus="building"
          build={undefined}
          sessionBusy={false}
          driftReasons={[]}
          onConfirm={() => {}}
        />,
      );
      await waitForCondition(() => Boolean(container?.querySelector('[data-app-studio-lock-spec="true"]')));
      const detailsText = container?.querySelector('[data-app-studio-workflow-details="true"]')?.textContent ?? '';
      expect(detailsText).not.toContain('10 ms');
      expect(detailsText).toContain('Ready · Confirm');
      expect(detailsText).toContain('5m 00s');
      expect(detailsText).toContain('2m 00s');
      expect(detailsText).toContain('python_ruff');
      expect(detailsText).not.toContain('frontend_tsc');
      expect(detailsText).not.toContain('openapi_fuzz');
    } finally {
      getInsightsSpy.mockRestore();
    }
  });

  test('confirmAndStartBuild dispatches Gate 1 prototype-to-architecture prompt when build stream awaits clarify', async () => {
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { useSelectionStore } = await import('@/sync/selection-store');
    mockState.keepRequirement = true;
    setupStudioContext();
    useSelectionStore.getState().saveSessionModelSelection('ses-cart-main', 'openai', 'model-a');
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const sendSpy = spyOn(opencodeClient, 'sendMessage').mockResolvedValue('ok');
    const buildSpy = spyOn(appStudioApi, 'buildSliceStream').mockImplementation(async (_slice, _input, emit) => {
      emit({
        event: 'stage_progress',
        data: {
          blocking_step: 'clarify',
          steps: [
            { stage: 'clarify', status: 'waiting' },
            { stage: 'ignite', status: 'pending' },
          ],
        },
      });
      emit({
        event: 'build_finished',
        data: {
          status: 'awaiting_agent_stage',
          passed: true,
          blocking_step: 'clarify',
          pending_action: {
            kind: 'awaiting_agent_stage',
            target_role: null,
            tool_or_endpoint: 'fda_confirm_s0',
            reason: 'Prototype confirmed (Gate 1)',
          },
        },
      });
    });

    try {
      await useAppStudioStageStore.getState().confirmAndStartBuild(
        'cart-coupon',
        '/workspace/.worktrees/shop-app/cart-coupon',
        '/workspace/shop-app',
      );
      expect(sendSpy).toHaveBeenCalledTimes(1);
      const sent = sendSpy.mock.calls[0][0];
      expect(sent.id).toBe('ses-cart-main');
      expect(sent.text).toContain('门禁 1 已通过');
      expect(sent.text).toContain('.fda/drafts/cart-coupon/prototype/index.html');
      expect(sent.text).toContain('fda_compile_intent');
      expect(sent.text).toContain('fda_confirm_s0');
      expect(sent.text).toContain('spec-author');
      expect(sent.text).toContain('spec-review');
    } finally {
      sendSpy.mockRestore();
      buildSpy.mockRestore();
    }
  });
});
