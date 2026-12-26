import type { QualityReport, QualitySummary } from '@/lib/app-studio/apiSchemas';
export type { QualityReport, QualitySummary };
export type QualityReportSummary = QualitySummary;
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { formatCaughtError, isAbortCause } from '@/lib/app-studio/appStudioUtils';
import React from 'react';
import { z } from 'zod';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import { appStudioApi, AppStudioApiError } from '@/lib/app-studio/apiClient';

const stepOutputRefSchema = z.object({
  output_id: z.string(),
  kind: z.string(),
  logical_path: z.string(),
  digest: z.string(),
  step_number: z.number(),
});

const workflowStepStatusSchema = z.enum([
  'pending',
  'running',
  'passed',
  'failed',
  'blocked',
  'waiting',
  'skipped',
  'stale',
]);

export type WorkflowStepStatus = z.infer<typeof workflowStepStatusSchema>;

const workflowStepViewSchema = z.object({
  step_number: z.number(),
  stage: z.string(),
  label_zh: z.string().default(''),
  label_en: z.string().default(''),
  execution_kind: z.enum(['command', 'agent', 'gate']).default('command'),
  status: workflowStepStatusSchema,
  attempt_count: z.number().default(0),
  attempt_orders: z.array(z.number().int()).optional().catch(undefined),
  command_runs: z.array(z.object({
    started_at: z.string().nullable(),
    ended_at: z.string(),
    passed: z.boolean(),
  })).optional().catch(undefined),
  max_rounds: z.number().nullable().optional(),
  latest_session_id: z.string().nullable().optional(),
  started_at: z.string().nullable().optional(),
  ended_at: z.string().nullable().optional(),
  summary: z.string().default(''),
  error_summary: z.string().nullable().optional(),
  route_decision: z.string().nullable().optional(),
  output_refs: z.array(stepOutputRefSchema).default([]),
  target_tab: z.string().optional(),
  exploration_rounds: z.number().nullable().optional(),
  promoted_case_count: z.number().nullable().optional(),
  exploration_stop_reason: z.string().nullable().optional(),
});

export type WorkflowStepView = z.infer<typeof workflowStepViewSchema>;

const evalMetricGroupSchema = z.enum([
  'readiness',
  'spec_quality',
  'implementation',
  'verification',
  'orchestration',
]);

export type EvalMetricGroup = z.infer<typeof evalMetricGroupSchema>;

const evalMetricStatusSchema = z.enum([
  'measured',
  'not_applicable',
  'unavailable',
]);

export type EvalMetricStatus = z.infer<typeof evalMetricStatusSchema>;

const evalMetricKindSchema = z.enum(['rate', 'count', 'duration']);

const evalMetricUnitSchema = z.enum(['ratio', 'operations', 'seconds']);

const evalMetricSchema = z.object({
  key: z.string(),
  group: evalMetricGroupSchema,
  kind: evalMetricKindSchema,
  status: evalMetricStatusSchema,
  value: z.number().nullable().default(null),
  numerator: z.number().nullable().default(null),
  denominator: z.number().nullable().default(null),
  unit: evalMetricUnitSchema,
  lower_is_better: z.boolean().default(false),
  reason: z.string().nullable().optional(),
  source_refs: z.array(z.string()).default([]),
});

export type EvalMetric = z.infer<typeof evalMetricSchema>;

const evalIssueBreakdownSchema = z.object({
  l0_env: z.number().default(0),
  l1_adapter: z.number().default(0),
  l2_spec: z.number().default(0),
  l3_code: z.number().default(0),
  unknown: z.number().default(0),
});

const evalSummarySchema = z.object({
  schema_version: z.string().default('1'),
  eval_version: z.string().default('fda-eval-tier1-v1'),
  slice_id: z.string(),
  track: z.string(),
  verify_mode: z.string().default('backend'),
  verify_mode_known: z.boolean().default(true),
  lifecycle: z.string(),
  computed_at: z.string(),
  state_digest: z.string(),
  evidence_digest: z.string().nullable().optional(),
  source_path: z.string().default('qa/.fda-run/eval-metrics.json'),
  overall: z.object({
    measured: z.number().default(0),
    not_applicable: z.number().default(0),
    unavailable: z.number().default(0),
    passed_scenarios: z.number().default(0),
    failed_scenarios: z.number().default(0),
    not_reached_scenarios: z.number().default(0),
    total_scenarios: z.number().default(0),
    unknown_scenarios: z.number().default(0),
    issue_breakdown: evalIssueBreakdownSchema.optional(),
  }),
  metrics: z.array(evalMetricSchema).default([]),
});

export type EvalSummary = z.infer<typeof evalSummarySchema>;

const retroLayerSchema = z.enum([
  'sut_knowledge',
  'agent_skill',
  'platform_engine',
]);

export type RetroLayer = z.infer<typeof retroLayerSchema>;

const retroStateSchema = z.enum([
  'proposed',
  'applied_observing',
  'verified_keep',
  'ineffective',
  'rolled_back',
  'rejected',
  'superseded',
  'reported',
]);

export type RetroState = z.infer<typeof retroStateSchema>;

const retroCandidateSchema = z.object({
  id: z.string(),
  layer: retroLayerSchema,
  state: retroStateSchema.default('proposed'),
  event: z.object({
    layer: retroLayerSchema,
    key: z.string(),
    stage: z.string().default('verify'),
    module: z.string().default('project'),
  }),
  fingerprint: z.string().default(''),
  proposed_at_run_id: z.string().default(''),
  applied_at_run_id: z.string().nullable().optional(),
  applied_at: z.string().nullable().optional(),
  watch_fingerprints: z.array(z.string()).default([]),
  baseline_regressions: z.array(z.string()).default([]),
  observed_slice_ids: z.array(z.string()).default([]),
  observe_runs: z.number().default(2),
  artifact: z
    .object({
      path: z.string(),
      sha256: z.string(),
      previous_sha256: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  note: z.string().default(''),
  title: z.string().optional(),
  summary: z.string().optional(),
  delta_chips: z.array(z.string()).optional(),
  expected_delta: z.record(z.string(), z.number()).optional(),
});

export type RetroCandidate = z.infer<typeof retroCandidateSchema>;

export type RetroDecisionError = 'denied' | 'archiveMismatch' | 'conflict' | 'evidence' | 'failed';

function retroFailure(cause: unknown): RetroDecisionError {
  if (!(cause instanceof AppStudioApiError)) return 'failed';
  if (cause.status === 401 || cause.status === 403) return 'denied';
  if (cause.status === 422 && cause.message === 'Improvement decisions require the selected archive to be the current delivered slice') {
    return 'archiveMismatch';
  }
  if (cause.message === 'Improvement conflicts with an authored L1 invariant') return 'conflict';
  if (/verified|verification|evidence|candidate|archive|Retro record/i.test(cause.message)) return 'evidence';
  return 'failed';
}

const retroCooldownSchema = z.object({
  fingerprint: z.string(),
  candidate_id: z.string(),
  resume_after_slice_count: z.number(),
  reason: z.string().default(''),
});

const retroLedgerSchema = z.object({
  schema_version: z.string().default('1'),
  candidates: z.array(retroCandidateSchema).default([]),
  rejected_cooldowns: z.array(retroCooldownSchema).default([]),
  verified_slice_ids: z.array(z.string()).default([]),
  latest_run_id: z.string().nullable().optional(),
});

export type RetroLedger = z.infer<typeof retroLedgerSchema>;

const retroFrictionEventSchema = z.object({
  layer: retroLayerSchema,
  key: z.string(),
  stage: z.string().default('verify'),
  module: z.string().default('project'),
});

const retroFrictionPatternSchema = z.object({
  fingerprint: z.string(),
  event: retroFrictionEventSchema,
  occurrences: z.number().default(1),
  distinct_slices: z.array(z.string()).default([]),
  promotion_suggested: z.boolean().default(false),
});

export type RetroFrictionPattern = z.infer<typeof retroFrictionPatternSchema>;

const retroHotspotSchema = z.object({
  module: z.string(),
  distinct_slices: z.array(z.string()).default([]),
  issue_classes: z.array(z.string()).default([]),
});

export type RetroHotspot = z.infer<typeof retroHotspotSchema>;

const retroRecordSchema = z.object({
  schema_version: z.string().default('1'),
  slice_id: z.string(),
  summary: z.object({
    schema_version: z.string().default('1'),
    slice_id: z.string(),
    verified_commit_sha: z.string().default(''),
    verified_at: z.string().default(''),
    stage_attempts: z.record(z.string(), z.number()).default({}),
    stage_seconds: z.record(z.string(), z.number()).default({}),
    friction_events: z.array(retroFrictionEventSchema).default([]),
  }),
  episodic: z
    .object({
      run_id: z.string().default(''),
      ingested: z.boolean().default(false),
      ingested_runs: z.number().default(0),
      hotspots: z.array(retroHotspotSchema).default([]),
      patterns: z.array(retroFrictionPatternSchema).default([]),
      promotion_suggested_fingerprints: z.array(z.string()).default([]),
    })
    .optional(),
  knowledge_paths: z.array(z.string()).default([]),
  baseline_paths: z.array(z.string()).default([]),
  improvements: z.array(retroCandidateSchema).default([]),
});

export type RetroRecord = z.infer<typeof retroRecordSchema>;

type RawRunInsightsData = Awaited<ReturnType<typeof appStudioApi.getInsights>>;
export type RunAttemptSummary = RawRunInsightsData['attempts'][number];

export interface ParsedRunInsights {
  sliceId: string | null;
  lifecycle: string;
  previewChecks: Record<string, string>;
  baselineChecks: Record<string, string>;
  implementationRound: number;
  pendingKind: string | null;
  hasExploreBrief: boolean;
  qualityProgress?: Record<string, string>;
  previewPort?: number | null;
  workflowSteps: WorkflowStepView[];
  workflowStepsComplete: boolean;
  attempts: RunAttemptSummary[];
  qualityReport: QualityReport | null;
  qualityReportSummary: QualityReportSummary | null;
  evalSummary: EvalSummary | null;
  retroLedger: RetroLedger;
  retroItems: RetroCandidate[];
  retroCountsByLayer: Map<RetroLayer, number>;
  retroRecord: RetroRecord | null;
  retroPatterns: RetroFrictionPattern[];
  retroHotspots: RetroHotspot[];
}

export function parseRunInsightsPayload(raw: RawRunInsightsData): ParsedRunInsights {
  const workflowSteps: WorkflowStepView[] = [];
  for (const item of raw.workflow_steps) {
    const parsed = workflowStepViewSchema.safeParse(item);
    if (parsed.success) {
      workflowSteps.push(parsed.data);
    }
  }
  workflowSteps.sort((left, right) => left.step_number - right.step_number);

  const attempts = [...raw.attempts].sort((left, right) => left.order - right.order);

  const evalParsed = raw.eval_summary ? evalSummarySchema.safeParse(raw.eval_summary) : null;
  const evalSummary = evalParsed?.success ? evalParsed.data : null;

  const qualityReport = raw.quality_report ?? null;
  const qualityReportSummary = raw.quality_report_summary ?? null;
  if (
    qualityReport &&
    qualityReportSummary &&
    qualityReportSummary.round_number > 0 &&
    (qualityReport.slice_id !== raw.slice_id ||
      qualityReport.round_number !== qualityReportSummary.round_number)
  ) {
    throw new Error('FDA report mismatch');
  }

  const ledgerParsed = retroLedgerSchema.safeParse(raw.retro_ledger);
  const retroLedger = ledgerParsed.success ? ledgerParsed.data : retroLedgerSchema.parse({});

  const parsedItems: RetroCandidate[] = [];
  for (const item of raw.retro_items) {
    const parsed = retroCandidateSchema.safeParse(item);
    if (parsed.success) {
      parsedItems.push(parsed.data);
    }
  }
  const retroItems = parsedItems.length > 0 ? parsedItems : retroLedger.candidates;

  const retroCountsByLayer = new Map<RetroLayer, number>([
    ['sut_knowledge', raw.retro_counts_by_layer.sut_knowledge ?? 0],
    ['agent_skill', raw.retro_counts_by_layer.agent_skill ?? 0],
    ['platform_engine', raw.retro_counts_by_layer.platform_engine ?? 0],
  ]);

  if (
    retroCountsByLayer.get('sut_knowledge') === 0 &&
    retroCountsByLayer.get('agent_skill') === 0 &&
    retroCountsByLayer.get('platform_engine') === 0 &&
    retroItems.length > 0
  ) {
    for (const cand of retroItems) {
      retroCountsByLayer.set(cand.layer, (retroCountsByLayer.get(cand.layer) ?? 0) + 1);
    }
  }

  const retroRecordParsed = raw.retro_record ? retroRecordSchema.safeParse(raw.retro_record) : null;
  const retroRecord = retroRecordParsed && retroRecordParsed.success ? retroRecordParsed.data : null;

  const parsedPatterns: RetroFrictionPattern[] = [];
  for (const item of raw.retro_patterns ?? []) {
    const parsed = retroFrictionPatternSchema.safeParse(item);
    if (parsed.success) {
      parsedPatterns.push(parsed.data);
    }
  }
  const retroPatterns =
    parsedPatterns.length > 0 ? parsedPatterns : (retroRecord?.episodic?.patterns ?? []);

  const parsedHotspots: RetroHotspot[] = [];
  for (const item of raw.retro_hotspots ?? []) {
    const parsed = retroHotspotSchema.safeParse(item);
    if (parsed.success) {
      parsedHotspots.push(parsed.data);
    }
  }
  const retroHotspots =
    parsedHotspots.length > 0 ? parsedHotspots : (retroRecord?.episodic?.hotspots ?? []);

  return {
    sliceId: raw.slice_id,
    lifecycle: raw.lifecycle,
    previewChecks: raw.preview_checks,
    baselineChecks: raw.quality_baseline_progress,
    implementationRound: raw.implementation_round,
    pendingKind: raw.pending_action?.kind ?? null,
    hasExploreBrief: raw.next_role_brief != null,
    qualityProgress: { ...raw.quality_baseline_progress, ...raw.preview_checks },
    previewPort: raw.preview_port ?? null,
    workflowSteps,
    workflowStepsComplete: workflowSteps.length === raw.workflow_steps.length,
    attempts,
    qualityReport,
    qualityReportSummary,
    evalSummary,
    retroLedger,
    retroItems,
    retroCountsByLayer,
    retroRecord,
    retroPatterns,
    retroHotspots,
  };
}

interface InsightsSnapshot {
  scopeKey: string;
  status: 'idle' | 'loading' | 'loaded' | 'error';
  data: ParsedRunInsights | null;
  error: string | null;
}

interface SubscriberMeta {
  followWorkflow: 'busy' | 'idle' | undefined;
}

interface SharedInsightsEntry {
  scopeKey: string;
  targetDir: string;
  sliceId: string | null;
  snapshot: InsightsSnapshot;
  listeners: Set<() => void>;
  subscribers: Map<symbol, SubscriberMeta>;
  inFlight: AbortController | null;
  pollTimer: ReturnType<typeof setTimeout> | null;
  consecutiveErrors: number;
  lastQualityRunning: boolean;
  lastWorkflowRunning: boolean;
  visibilityBound: boolean;
  onVisibilityOrFocus: () => void;
}

const IDLE_INSIGHTS_SNAPSHOT: InsightsSnapshot = Object.freeze({
  scopeKey: '',
  status: 'idle',
  data: null,
  error: null,
});

const sharedInsightsRegistry = new Map<string, SharedInsightsEntry>();

function notifyEntry(entry: SharedInsightsEntry): void {
  for (const listener of entry.listeners) {
    listener();
  }
}

function clearEntryPollTimer(entry: SharedInsightsEntry): void {
  if (entry.pollTimer !== null) {
    clearTimeout(entry.pollTimer);
    entry.pollTimer = null;
  }
}

function hasFollowSubscriber(entry: SharedInsightsEntry): boolean {
  for (const meta of entry.subscribers.values()) {
    if (meta.followWorkflow !== undefined) return true;
  }
  return false;
}

function hasBusySubscriber(entry: SharedInsightsEntry): boolean {
  for (const meta of entry.subscribers.values()) {
    if (meta.followWorkflow === 'busy') return true;
  }
  return false;
}

function syncVisibilityBinding(entry: SharedInsightsEntry): void {
  const needsBinding = hasFollowSubscriber(entry);
  if (needsBinding && !entry.visibilityBound) {
    entry.visibilityBound = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', entry.onVisibilityOrFocus);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('focus', entry.onVisibilityOrFocus);
    }
  } else if (!needsBinding && entry.visibilityBound) {
    entry.visibilityBound = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', entry.onVisibilityOrFocus);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', entry.onVisibilityOrFocus);
    }
  }
}

function scheduleEntryPoll(entry: SharedInsightsEntry): void {
  clearEntryPollTimer(entry);
  if (entry.listeners.size === 0 || entry.inFlight) return;
  const follow = hasFollowSubscriber(entry);
  const hidden = typeof document !== 'undefined' && document.hidden;
  const workflowRunning = hasBusySubscriber(entry) || entry.lastWorkflowRunning;
  const shouldPoll = entry.lastQualityRunning || (follow && workflowRunning && !hidden);
  if (!shouldPoll) return;
  const baseIntervalMs = entry.lastQualityRunning ? 2500 : 5000;
  const intervalMs =
    entry.consecutiveErrors > 0
      ? Math.min(30_000, baseIntervalMs * Math.pow(2, Math.min(entry.consecutiveErrors, 3)))
      : baseIntervalMs;
  entry.pollTimer = setTimeout(() => {
    entry.pollTimer = null;
    if (entry.listeners.size === 0) return;
    if (follow && !entry.lastQualityRunning && typeof document !== 'undefined' && document.hidden) {
      return;
    }
    triggerEntryFetch(entry, true);
  }, intervalMs);
}

function triggerEntryFetch(entry: SharedInsightsEntry, force: boolean): void {
  if (entry.listeners.size === 0) return;
  if (entry.inFlight) {
    if (!force) return;
    entry.inFlight.abort();
    entry.inFlight = null;
  }
  clearEntryPollTimer(entry);
  const current = captureRuntimeInstance();
  const controller = new AbortController();
  entry.inFlight = controller;
  entry.snapshot = {
    scopeKey: entry.scopeKey,
    status: 'loading',
    data: entry.snapshot.scopeKey === entry.scopeKey ? entry.snapshot.data : null,
    error: null,
  };
  notifyEntry(entry);

  void appStudioApi
    .getInsights(entry.targetDir, entry.sliceId ?? undefined, controller.signal)
    .then((raw) => {
      if (controller.signal.aborted || !current() || entry.inFlight !== controller) return;
      entry.inFlight = null;
      if (entry.sliceId && raw.slice_id && raw.slice_id !== entry.sliceId) {
        throw new Error('FDA slice mismatch');
      }
      const parsed = parseRunInsightsPayload(raw);
      entry.consecutiveErrors = 0;
      entry.lastQualityRunning = Object.values(raw.quality_baseline_progress).some((status) =>
        ['running', 'queued'].includes(status),
      );
      entry.lastWorkflowRunning = parsed.workflowSteps.some((step) => step.status === 'running');
      entry.snapshot = {
        scopeKey: entry.scopeKey,
        status: 'loaded',
        data: parsed,
        error: null,
      };
      notifyEntry(entry);
      scheduleEntryPoll(entry);
    })
    .catch((cause: unknown) => {
      if (controller.signal.aborted || !current() || isAbortCause(cause)) return;
      if (entry.inFlight === controller) {
        entry.inFlight = null;
      }
      entry.consecutiveErrors += 1;
      entry.snapshot = {
        scopeKey: entry.scopeKey,
        status: 'error',
        data: entry.snapshot.scopeKey === entry.scopeKey ? entry.snapshot.data : null,
        error: formatCaughtError(cause, '加载运行洞察失败'),
      };
      notifyEntry(entry);
      scheduleEntryPoll(entry);
    });
}

function getOrCreateInsightsEntry(
  scopeKey: string,
  targetDir: string,
  sliceId: string | null,
): SharedInsightsEntry {
  const existing = sharedInsightsRegistry.get(scopeKey);
  if (existing) return existing;
  const entry: SharedInsightsEntry = {
    scopeKey,
    targetDir,
    sliceId,
    snapshot: { scopeKey, status: 'loading', data: null, error: null },
    listeners: new Set(),
    subscribers: new Map(),
    inFlight: null,
    pollTimer: null,
    consecutiveErrors: 0,
    lastQualityRunning: false,
    lastWorkflowRunning: false,
    visibilityBound: false,
    onVisibilityOrFocus: () => {
      if (typeof document === 'undefined' || !document.hidden) {
        triggerEntryFetch(entry, true);
      }
    },
  };
  sharedInsightsRegistry.set(scopeKey, entry);
  return entry;
}

function releaseInsightsEntry(entry: SharedInsightsEntry): void {
  if (entry.listeners.size > 0 || entry.subscribers.size > 0) {
    syncVisibilityBinding(entry);
    return;
  }
  clearEntryPollTimer(entry);
  if (entry.inFlight) {
    entry.inFlight.abort();
    entry.inFlight = null;
  }
  syncVisibilityBinding(entry);
  sharedInsightsRegistry.delete(entry.scopeKey);
}

export function useAppStudioRunInsights(options: {
  revision?: number | string;
  followWorkflow?: 'busy' | 'idle';
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { enabled, targetDirectory, sliceId, revision, followWorkflow } = options;
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  const scopeKey =
    enabled && normalizedTargetDir ? `${runtimeKey}::${normalizedTargetDir}::${sliceId ?? ''}` : '';

  const subscriberIdRef = React.useRef<symbol | null>(null);
  if (!subscriberIdRef.current) {
    subscriberIdRef.current = Symbol('insights-subscriber');
  }
  const lastRevisionRef = React.useRef<{ scopeKey: string; revision: number | string | undefined }>({
    scopeKey: '',
    revision: undefined,
  });

  const subscribe = React.useCallback(
    (onStoreChange: () => void) => {
      if (!scopeKey || !normalizedTargetDir) return () => {};
      const entry = getOrCreateInsightsEntry(scopeKey, normalizedTargetDir, sliceId);
      const subId = subscriberIdRef.current!;
      const isFirstSubscriber = entry.listeners.size === 0;
      entry.listeners.add(onStoreChange);
      entry.subscribers.set(subId, { followWorkflow });
      syncVisibilityBinding(entry);
      if (isFirstSubscriber || (!entry.inFlight && entry.snapshot.status === 'idle')) {
        triggerEntryFetch(entry, false);
      } else {
        scheduleEntryPoll(entry);
      }
      return () => {
        entry.listeners.delete(onStoreChange);
        entry.subscribers.delete(subId);
        releaseInsightsEntry(entry);
      };
    },
    // followWorkflow is synced separately below so switching busy/idle does not tear down the subscription
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [normalizedTargetDir, scopeKey, sliceId],
  );

  const getSnapshot = React.useCallback((): InsightsSnapshot => {
    if (!scopeKey) return IDLE_INSIGHTS_SNAPSHOT;
    return sharedInsightsRegistry.get(scopeKey)?.snapshot ?? IDLE_INSIGHTS_SNAPSHOT;
  }, [scopeKey]);

  const snapshot = React.useSyncExternalStore(subscribe, getSnapshot, () => IDLE_INSIGHTS_SNAPSHOT);

  React.useEffect(() => {
    if (!scopeKey) return;
    const entry = sharedInsightsRegistry.get(scopeKey);
    if (!entry) return;
    const subId = subscriberIdRef.current!;
    const prevMeta = entry.subscribers.get(subId);
    entry.subscribers.set(subId, { followWorkflow });
    syncVisibilityBinding(entry);
    const prevRev = lastRevisionRef.current;
    const revisionChanged = prevRev.scopeKey === scopeKey && prevRev.revision !== revision;
    lastRevisionRef.current = { scopeKey, revision };
    if (revisionChanged) {
      triggerEntryFetch(entry, true);
    } else if (prevMeta && prevMeta.followWorkflow !== followWorkflow) {
      if (followWorkflow === 'busy') {
        triggerEntryFetch(entry, false);
      }
      scheduleEntryPoll(entry);
    }
  }, [followWorkflow, revision, scopeKey]);

  const [pendingById, setPendingById] = React.useState<Map<string, boolean>>(() => new Map());
  const [decisionErrorById, setDecisionErrorById] = React.useState<Map<string, RetroDecisionError>>(
    () => new Map(),
  );

  const mountedRef = React.useRef(true);
  const activeScopeKeyRef = React.useRef(scopeKey);
  const inFlightDecisionsRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    activeScopeKeyRef.current = scopeKey;
    inFlightDecisionsRef.current.clear();
    setPendingById(new Map());
    setDecisionErrorById(new Map());
  }, [scopeKey]);

  const archiveMismatch = [...decisionErrorById.values()].includes('archiveMismatch');
  const refresh = React.useCallback(() => {
    if (!scopeKey || !normalizedTargetDir) return;
    const entry = getOrCreateInsightsEntry(scopeKey, normalizedTargetDir, sliceId);
    setDecisionErrorById((prev) => prev.size
      ? new Map([...prev].filter(([, error]) => error !== 'denied' && error !== 'archiveMismatch')) : prev);
    triggerEntryFetch(entry, true);
  }, [normalizedTargetDir, scopeKey, sliceId]);

  const decideRetro = React.useCallback(
    async (candidateId: string, action: 'apply' | 'reject', note?: string): Promise<boolean> => {
      if (!normalizedTargetDir || !scopeKey || !mountedRef.current) return false;
      if (activeScopeKeyRef.current !== scopeKey || runtimeKey !== getRuntimeKey()) return false;
      if (snapshot.status !== 'loaded' || sharedInsightsRegistry.get(scopeKey)?.snapshot !== snapshot) return false;
      if (archiveMismatch || decisionErrorById.get(candidateId) === 'denied') return false;
      const lockKey = `${scopeKey}::${candidateId}`;
      if (inFlightDecisionsRef.current.has(lockKey)) return false;

      inFlightDecisionsRef.current.add(lockKey);
      const requestScopeKey = scopeKey;
      setPendingById((prev) => {
        const next = new Map(prev);
        next.set(candidateId, true);
        return next;
      });
      setDecisionErrorById((prev) => {
        if (!prev.has(candidateId)) return prev;
        const next = new Map(prev);
        next.delete(candidateId);
        return next;
      });

      try {
        await appStudioApi.decideRetro(candidateId, {
          targetDir: normalizedTargetDir,
          action,
          sliceId: sliceId ?? undefined,
          note: note?.trim() ? note.trim() : undefined,
          yes: action === 'apply',
        });
        if (!mountedRef.current || activeScopeKeyRef.current !== requestScopeKey) {
          return false;
        }
        const entry = sharedInsightsRegistry.get(requestScopeKey);
        if (entry) {
          triggerEntryFetch(entry, true);
        }
        return true;
      } catch (cause: unknown) {
        if (!mountedRef.current || activeScopeKeyRef.current !== requestScopeKey) {
          return false;
        }
        setDecisionErrorById((prev) => new Map(prev).set(candidateId, retroFailure(cause)));
        return false;
      } finally {
        inFlightDecisionsRef.current.delete(lockKey);
        if (mountedRef.current && activeScopeKeyRef.current === requestScopeKey) {
          setPendingById((prev) => {
            if (!prev.has(candidateId)) return prev;
            const next = new Map(prev);
            next.delete(candidateId);
            return next;
          });
        }
      }
    },
    [archiveMismatch, decisionErrorById, normalizedTargetDir, runtimeKey, scopeKey, sliceId, snapshot],
  );

  const scopedData = snapshot.scopeKey === scopeKey ? snapshot.data : null;
  const scopedStatus =
    snapshot.scopeKey === scopeKey
      ? snapshot.status
      : enabled && normalizedTargetDir
        ? 'loading'
        : 'idle';
  const scopedError = snapshot.scopeKey === scopeKey ? snapshot.error : null;

  return {
    status: scopedStatus,
    data: scopedData,
    error: scopedError,
    pendingById,
    archiveMismatch,
    decisionErrorById,
    refresh,
    decideRetro,
  };
}
