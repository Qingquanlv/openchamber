import type { QualityReport, QualitySummary } from '@/lib/app-studio/apiSchemas';
export type { QualityReport, QualitySummary };
export type QualityReportSummary = QualitySummary;
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { delay } from '@/lib/timing/delay';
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

function parseRunInsightsPayload(raw: RawRunInsightsData): ParsedRunInsights {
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
  const evalSummary = evalParsed && evalParsed.success ? evalParsed.data : null;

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
  const retroLedger: RetroLedger = ledgerParsed.success
    ? ledgerParsed.data
    : {
        schema_version: '1',
        candidates: [],
        rejected_cooldowns: [],
        verified_slice_ids: [],
        latest_run_id: null,
      };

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

export function useAppStudioRunInsights(options: {
  revision?: number | string;
  followWorkflow?: 'busy' | 'idle';
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
}) {
  const { enabled, targetDirectory, sliceId } = options;
  const normalizedTargetDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : null;
  const runtimeKey = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const scopeKey =
    enabled && normalizedTargetDir ? `${runtimeKey}::${normalizedTargetDir}::${sliceId ?? ''}` : '';

  const [nonce, setNonce] = React.useState(0);
  const [state, setState] = React.useState<{
    scopeKey: string;
    status: 'idle' | 'loading' | 'loaded' | 'error';
    data: ParsedRunInsights | null;
    error: string | null;
  }>({ scopeKey: '', status: 'idle', data: null, error: null });

  const [pendingById, setPendingById] = React.useState<Map<string, boolean>>(() => new Map());
  const [decisionErrorById, setDecisionErrorById] = React.useState<Map<string, string>>(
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

  React.useEffect(() => {
    if (!enabled || !normalizedTargetDir || !scopeKey) {
      setState({ scopeKey: '', status: 'idle', data: null, error: null });
      return;
    }

    const current = captureRuntimeInstance();
    const controller = new AbortController();
    setState((prev) => ({
      scopeKey,
      status: 'loading',
      data: prev.scopeKey === scopeKey ? prev.data : null,
      error: null,
    }));

    void appStudioApi
      .getInsights(normalizedTargetDir, sliceId ?? undefined, controller.signal)
      .then((raw) => {
        if (controller.signal.aborted || !current()) return;
        if (sliceId && raw.slice_id && raw.slice_id !== sliceId) throw new Error('FDA slice mismatch');
        const parsed = parseRunInsightsPayload(raw);
        const qualityRunning = Object.values(raw.quality_baseline_progress).some((status) => ['running', 'queued'].includes(status));
        const follow = options.followWorkflow !== undefined;
        const workflowRunning = options.followWorkflow === 'busy' || parsed.workflowSteps.some((step) => step.status === 'running');
        if (qualityRunning || (follow && workflowRunning && !document.hidden)) {
          void delay(qualityRunning ? 2500 : 5000).then(() => {
            if (!controller.signal.aborted && current() && (!follow || !document.hidden)) setNonce((value) => value + 1);
          });
        }
        setState({ scopeKey, status: 'loaded', data: parsed, error: null });
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted || !current() || isAbortCause(cause)) return;
        setState((prev) => ({
          scopeKey,
          status: 'error',
          data: prev.scopeKey === scopeKey ? prev.data : null,
          error: formatCaughtError(cause, '加载运行洞察失败'),
        }));
      });

    return () => {
      controller.abort();
    };
  }, [options.revision, options.followWorkflow, enabled, nonce, normalizedTargetDir, scopeKey, sliceId]);

  const refresh = React.useCallback(() => {
    setNonce((prev) => prev + 1);
  }, []);

  React.useEffect(() => {
    if (!enabled || options.followWorkflow === undefined) return;
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [enabled, options.followWorkflow, refresh]);

  const decideRetro = React.useCallback(
    async (candidateId: string, action: 'apply' | 'reject', note?: string): Promise<boolean> => {
      if (!normalizedTargetDir || !scopeKey) return false;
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
        setNonce((prev) => prev + 1);
        return true;
      } catch (cause: unknown) {
        if (!mountedRef.current || activeScopeKeyRef.current !== requestScopeKey) {
          return false;
        }
        const message = formatCaughtError(
          cause,
          action === 'apply' ? '应用改进提案失败' : '忽略改进提案失败',
        );
        setDecisionErrorById((prev) => {
          const next = new Map(prev);
          next.set(candidateId, message);
          return next;
        });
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
    [normalizedTargetDir, scopeKey, sliceId],
  );

  const scopedData = state.scopeKey === scopeKey ? state.data : null;
  const scopedStatus =
    state.scopeKey === scopeKey
      ? state.status
      : enabled && normalizedTargetDir
        ? 'loading'
        : 'idle';
  const scopedError = state.scopeKey === scopeKey ? state.error : null;

  return {
    status: scopedStatus,
    data: scopedData,
    error: scopedError,
    pendingById,
    decisionErrorById,
    refresh,
    decideRetro,
  };
}
