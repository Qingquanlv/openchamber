import { z } from 'zod';
import { diagramActorSchema, previewActorSchema, previewPortSchema } from './previewSchemas';

const requirementStatusSchema = z.enum([
  'clarifying',
  'building',
  'preview_ready',
  'needs_attention',
  'finalized',
]);

export type RequirementStatus = z.infer<typeof requirementStatusSchema>;

const trackKindSchema = z.enum(['feature', 'bugfix', 'refactor']);
export type TrackKind = z.infer<typeof trackKindSchema>;

const scopeKindSchema = z.enum(['frontend', 'backend', 'fullstack']);
export type ScopeKind = z.infer<typeof scopeKindSchema>;

const requirementSliceItemSchema = z.object({
  slice_id: z.string(),
  title: z.string(),
  requirement: z.string().default(''),
  track: trackKindSchema.default('feature'),
  scope: scopeKindSchema.default('fullstack'),
  status: requirementStatusSchema,
  lifecycle: z.string(),
  worktree_dir: z.string(),
  branch: z.string(),
  main_session_id: z.string().nullable().optional(),
  prototype_ready: z.boolean().default(false),
  preview_ready: z.boolean().default(false),
  preview_dirty: z.boolean().default(false),
  fast_verify_passed: z.boolean().default(false),
  deep_acceptance_passed: z.boolean().default(false),
  started_at: z.string().nullable().optional(),
  terminal_at: z.string().nullable().optional(),
  delivery_gate: z.enum(['approval','blocked','ready']).nullish(),
  primary_cta: z.string().nullable().optional(),
  archived: z.boolean().default(false),
});

export type RequirementSliceItemV1 = z.infer<typeof requirementSliceItemSchema>;

export const projectRequirementTreeSchema = z.object({
  schema_version: z.literal('1').default('1'),
  project_dir: z.string(),
  project_name: z.string(),
  worktrees_bucket: z.string(),
  active: z.array(requirementSliceItemSchema).default([]),
  archived: z.array(requirementSliceItemSchema).default([]),
});

export type ProjectRequirementTreeV1 = z.infer<typeof projectRequirementTreeSchema>;

const jsonScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
type JsonScalar = z.infer<typeof jsonScalarSchema>;
export type JsonValue = JsonScalar | JsonValue[] | { [key: string]: JsonValue };
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([jsonScalarSchema, z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)]),
);

export const studioHealthSchema = z.object({
  ok: z.boolean(),
  status: z.string(),
  service: z.string().optional(),
  default_project_dir: z.string().optional(),
});

export const studioWarmupSchema = z.object({
  ok: z.boolean(),
  status: z.string(),
  project_dir: z.string(),
  defs: z
    .object({
      source_digest: z.string(),
      routes_count: z.number(),
      tables_count: z.number(),
      schemas_count: z.number(),
      outbounds_count: z.number(),
    })
    .optional(),
  kb: z
    .object({
      ready: z.boolean(),
      domains_count: z.number(),
    })
    .optional(),
  baseline: z
    .object({
      ready: z.boolean(),
      baselines_count: z.number(),
      has_database_url: z.boolean(),
    })
    .optional(),
});

export const sliceIntakeResponseSchema = z.object({
  ok: z.boolean(),
  slice_id: z.string(),
  title: z.string(),
  scope: scopeKindSchema,
  track: trackKindSchema,
  worktree_dir: z.string(),
  draft_intent_path: z.string(),
  draft_c4_path: z.string(),
});

export const sliceStartResponseSchema = z.object({
  slice_id: z.string(),
  worktree_dir: z.string().optional(),
  worktree_path: z.string().optional(),
  branch: z.string().optional(),
  lifecycle: z.string().optional(),
});

export const sliceRevertResponseSchema = z.object({
  ok: z.boolean(),
  slice_id: z.string(),
  worktree_dir: z.string(),
  reverted_to: z.string(),
  reverted_paths: z.array(z.string()),
  preview_dirty: z.boolean(),
  deep_acceptance_passed: z.boolean(),
  contract_drifted: z.boolean(),
  drift_reasons: z.array(z.string()),
});

export const sliceFinalizeResponseSchema = z.object({
  ok: z.boolean(),
  slice_id: z.string(),
  lifecycle: z.string(),
  state: z.record(z.string(), jsonValueSchema),
  kb_sync: z.record(z.string(), jsonValueSchema).nullable(),
});

const testOutcomeSchema = z.enum(['passed', 'failed', 'unrecorded']);
const testFamilySchema = z.enum(['api', 'e2e', 'fuzz', 'exploratory']);

export const featureDiagramHubSchema = z.object({
  schema_version: z.literal('1').default('1'),
  slice_id: z.string().nullable().default(null),
  features: z.array(
    z.object({
      feature_id: z.string(),
      title: z.string(),
      change: z.enum(['existing', 'modified', 'added', 'deprecated']),
      route_ids: z.array(z.string()),
      table_ids: z.array(z.string()),
      ui_routes: z.array(z.string()),
      case_count: z.number(),
    }),
  ),
  selected_feature_id: z.string().nullable().default(null),
  component_c4_dsl: z.string().default(''),
  database_label: z.string().default('SQL DB'),
  actors: z.array(diagramActorSchema).default([]),
  role_module_edges: z
    .array(
      z.object({
        actor_id: z.string(),
        feature_id: z.string(),
        ui_route: z.string().nullable().optional(),
        origin: z.enum(['source', 'case']).optional(),
        declared_routes: z.array(z.object({ route_id: z.string() })).optional(),
        access: z.enum(['allow', 'block']).default('allow'),
        label: z.string().default(''),
        changed: z.boolean().default(false),
      }),
    )
    .default([]),
  cases: z.array(
    z.object({
      case_id: z.string(),
      title: z.string(),
      feature_id: z.string(),
      capability_id: z.string(),
      source_path: z.string(),
      change: z.enum(['added', 'modified', 'existing']).default('existing'),
      ui_route: z.string().nullable().optional(),
      verdict: testOutcomeSchema,
      passed: z.boolean().nullable(),
      vertical_svg: z.string(),
      steps: z.array(
        z.object({
          step_id: z.string(),
          kind: z.string(),
          def_ref: z.string(),
          phase: z.string(),
          status: z.string().nullable().optional(),
          summary: z.string().default(''),
          detail: z.string().default(''),
          first_divergence: z.boolean().default(false),
          headline: z.string().default(''),
          expectation_text: z.string().default(''),
          operation: z.string().default(''),
          conn_ref: z.string().default('default'),
          outbound_kind: z.string().default(''),
        }),
      ),
      first_divergence_step_id: z.string().nullable().optional(),
      first_divergence_detail: z.string().default(''),
      auth_actor: z.string().default('guest'),
      baseline_id: z.string().default('seed0'),
      baseline_version: z.string().default('1'),
      guarantees: z.array(z.string()).default([]),
      given: z.string().default(''),
      when: z.string().default(''),
      then: z.string().default(''),
      forbidden_refs: z.array(z.string()).default([]),
      invariants: z.array(z.string()).default([]),
    }),
  ),
});

export const studioOpenApiSchema = z.object({
  schema_version: z.literal('1').default('1'),
  slice_id: z.string().nullable().default(null),
  only_changed: z.boolean(),
  changed_route_signatures: z.array(z.string()),
  source: z.string(),
  openapi: z.record(z.string(), jsonValueSchema),
});

const studioTableColumnSchema = z.object({
  name: z.string(),
  type: z.string(),
  nullable: z.boolean().default(true),
  primary_key: z.boolean().default(false),
  unique: z.boolean().default(false),
  foreign_key: z.string().nullable().optional(),
});

export const studioTablesResponseSchema = z.object({
  schema_version: z.literal('1').default('1'),
  tables: z.array(
    z.object({
      table_name: z.string(),
      model_name: z.string().nullable().optional(),
      source_kind: z.enum(['orm_ast', 'sql_ddl']),
      source_file: z.string(),
      primary_keys: z.array(z.string()),
      columns: z.array(studioTableColumnSchema),
    }),
  ),
});

export const studioTablePageSchema = z.object({
  schema_version: z.literal('1').default('1'),
  table_name: z.string(),
  primary_keys: z.array(z.string()),
  columns: z.array(studioTableColumnSchema),
  rows: z.array(z.record(z.string(), jsonValueSchema)),
  total_count: z.number(),
  limit: z.number(),
  offset: z.number(),
});

export const studioTableCellUpdateSchema = z.object({
  ok: z.boolean(),
  table_name: z.string(),
  column_name: z.string(),
  pk_values: z.record(z.string(), jsonValueSchema),
  row: z.record(z.string(), jsonValueSchema),
});

export const studioBaselineResetSchema = z.object({
  schema_version: z.literal('1').default('1'),
  ok: z.boolean(),
  mode: z.enum(['pg_template', 'fixed_baseline']),
  baseline_id: z.string(),
  version: z.string(),
  module: z.string(),
  checks_passed: z.number(),
  errors: z.array(z.string()),
});

const studioBaselineCheckSchema = z.object({
  table: z.string(),
  column: z.string(),
  value: z.string(),
  expect: z.enum(['present', 'absent']).default('present'),
});

const studioBaselineGuaranteeSchema = z.object({
  name: z.string(),
  description: z.string().default(''),
  auth_login_path: z.string().nullable().default(null),
  checks: z.array(studioBaselineCheckSchema).default([]),
});

const studioBaselineEntrySchema = z.object({
  module: z.string(),
  baseline_id: z.string(),
  version: z.string(),
  profile_path: z.string(),
  profile_sha256: z.string(),
  dump_path: z.string(),
  dump_sha256: z.string(),
  dump_size_bytes: z.number().default(0),
  integrity_ok: z.boolean().default(true),
  integrity_error: z.string().nullable().default(null),
  application_id: z.string().default('api'),
  schema_id: z.string().default('alembic_head'),
  table_names: z.array(z.string()).default([]),
  guarantees: z.array(studioBaselineGuaranteeSchema).default([]),
  forbidden_checks: z.array(studioBaselineCheckSchema).default([]),
});

export const studioBaselinesSchema = z.object({
  schema_version: z.literal('1').default('1'),
  catalog_path: z.string().default('.fda/baselines/catalog.json'),
  database_configured: z.boolean().default(false),
  baselines: z.array(studioBaselineEntrySchema).default([]),
});

export const studioBaselineInitSchema = z.object({
  ok: z.boolean(),
  module: z.string(),
  baseline_id: z.string(),
  version: z.string(),
  profile_path: z.string(),
  dump_path: z.string(),
  exported_live_db: z.boolean().default(false),
  catalog: studioBaselinesSchema,
});

export type StudioBaselineEntryV1 = z.infer<typeof studioBaselineEntrySchema>;
export type StudioBaselinesProjectionV1 = z.infer<typeof studioBaselinesSchema>;

export const studioErdSchema = z.object({
  schema_version: z.literal('1').default('1'),
  slice_id: z.string().nullable().default(null),
  tables: z.array(
    z.object({
      name: z.string(),
      model_name: z.string().nullable().optional(),
      change: z.enum(['existing', 'added', 'modified']),
      columns: z.array(
        z.object({
          name: z.string(),
          type: z.string(),
          nullable: z.boolean().default(true),
          primary_key: z.boolean().default(false),
          unique: z.boolean().default(false),
          foreign_keys: z.array(z.string()),
        }),
      ),
    }),
  ),
  edges: z.array(
    z.object({
      source: z.string(),
      target: z.string(),
      source_table: z.string(),
      target_table: z.string(),
    }),
  ),
});

const studioKbInvariantSchema = z.object({
  id: z.string(),
  statement: z.string(),
  severity: z.enum(['critical', 'high', 'medium']).default('critical'),
});

const studioKbDomainSchema = z.object({
  id: z.string(),
  summary: z.string(),
  code_paths: z.array(z.string()).default([]),
  dependencies: z.array(z.string()).default([]),
  spec_path: z.string(),
  responsibilities: z.array(z.string()).default([]),
  shared_capabilities: z.array(z.string()).default([]),
  invariants: z.array(studioKbInvariantSchema).default([]),
  decisions: z.array(z.string()).default([]),
});

const studioKbFileSchema = z.object({
  path: z.string(),
  category: z.enum(['index', 'domain', 'ui_map', 'memory', 'generated', 'other']).default('other'),
  size_bytes: z.number().default(0),
});

const studioKbLintSchema = z.object({
  valid: z.boolean(),
  errors: z.array(z.string()).default([]),
  warnings: z.array(z.string()).default([]),
});

export const studioKbSchema = z.object({
  schema_version: z.literal('1').default('1'),
  initialized: z.boolean(),
  kb_rel: z.string().default('knowledge'),
  index_path: z.string().default('knowledge/INDEX.yaml'),
  project: z.string().nullable().default(null),
  updated_at: z.string().nullable().default(null),
  architecture_summary: z.string().default(''),
  shared_capabilities: z.array(z.string()).default([]),
  global_invariants: z.array(studioKbInvariantSchema).default([]),
  domains: z.array(studioKbDomainSchema).default([]),
  lint: studioKbLintSchema.nullable().default(null),
  generated_defs_digest: z.string().nullable().default(null),
  files: z.array(studioKbFileSchema).default([]),
});

export const studioKbSyncSchema = z.object({
  ok: z.boolean(),
  sync: z.object({
    status: z.enum(['updated', 'unchanged', 'stale']),
    source_digest: z.string(),
    routes_count: z.number(),
    schemas_count: z.number(),
    tables_count: z.number(),
    migrations_count: z.number(),
    output_path: z.string(),
    ui_map_drift: z.array(z.string()).default([]),
  }),
  kb: studioKbSchema,
});

export type StudioKbProjectionV1 = z.infer<typeof studioKbSchema>;

export const outboundBindingKindSchema = z.enum([
  'db',
  'redis',
  'http',
  'mq',
  'email',
  'storage',
]);
export type OutboundBindingKind = z.infer<typeof outboundBindingKindSchema>;

export const egressGuardModeSchema = z.enum(['block_unmocked', 'warn', 'off']);
export type EgressGuardMode = z.infer<typeof egressGuardModeSchema>;

export const outboundBindingSchema = z.object({
  def_ref: z.string().default(''),
  kind: outboundBindingKindSchema.default('http'),
  method: z.string().default('*'),
  url_pattern: z.string().default(''),
  base_url_env: z.string().default(''),
  path: z.string().default(''),
  smtp_host_env: z.string().default('SMTP_HOST'),
  smtp_port_env: z.string().default('SMTP_PORT'),
  enabled: z.boolean().default(true),
  default_status: z.number().int().min(100).max(599).default(200),
  latency_ms: z.number().int().min(0).default(0),
  default_behavior: z.string().default('status_200'),
  default_response: z.record(z.string(), jsonValueSchema).default({}),
});
export type OutboundBindingV1 = z.infer<typeof outboundBindingSchema>;

export const mockSandboxConfigSchema = z.object({
  schema_version: z.literal('1').default('1'),
  enabled: z.boolean().default(true),
  egress_guard: egressGuardModeSchema.default('block_unmocked'),
  egress_allowlist: z.array(z.string()).default([]),
  default_status: z.number().int().min(100).max(599).default(200),
  latency_ms: z.number().int().min(0).default(0),
  disabled_ids: z.array(z.string()).default([]),
  bindings: z.record(z.string(), outboundBindingSchema).default({}),
});
export type MockSandboxConfigV1 = z.infer<typeof mockSandboxConfigSchema>;

export const studioComponentKindSchema = z.enum(['http', 'email', 'mq', 'redis', 'storage']);
export type StudioComponentKind = z.infer<typeof studioComponentKindSchema>;

export const studioComponentDirectionSchema = z.enum([
  'outbound',
  'publish',
  'subscribe',
  'read',
  'write',
]);
export type StudioComponentDirection = z.infer<typeof studioComponentDirectionSchema>;

export const studioComponentFieldSchema = z.object({
  name: z.string(),
  type: z.string(),
  required: z.boolean().default(true),
  default: z.string().nullable().optional(),
  constraints: z.array(z.string()).default([]),
});
export type StudioComponentFieldV1 = z.infer<typeof studioComponentFieldSchema>;

export const studioComponentResponseFieldSchema = z.object({
  name: z.string(),
  type: z.string(),
  sample: z.string().default(''),
});
export type StudioComponentResponseFieldV1 = z.infer<typeof studioComponentResponseFieldSchema>;

export const studioComponentMockBindingSchema = z.object({
  binding_key: z.string(),
  def_ref: z.string().default(''),
  enabled: z.boolean().default(true),
  method: z.string().default('*'),
  url_pattern: z.string().default(''),
  base_url_env: z.string().default(''),
  smtp_host_env: z.string().default('SMTP_HOST'),
  smtp_port_env: z.string().default('SMTP_PORT'),
  default_status: z.number().int().default(200),
  default_behavior: z.string().default('status_200'),
  latency_ms: z.number().int().default(0),
  default_response: z.record(z.string(), jsonValueSchema).default({}),
  response_fields: z.array(studioComponentResponseFieldSchema).default([]),
});
export type StudioComponentMockBindingV1 = z.infer<typeof studioComponentMockBindingSchema>;

export const studioComponentItemSchema = z.object({
  id: z.string(),
  kind: studioComponentKindSchema,
  operation: z.string().default(''),
  direction: studioComponentDirectionSchema.default('outbound'),
  target: z.string().default(''),
  source_file: z.string().default(''),
  line: z.number().int().default(1),
  explicit: z.boolean().default(false),
  business_name: z.string().default(''),
  description: z.string().default(''),
  role: z.string().default(''),
  key_template: z.string().default(''),
  effective_key_template: z.string().default(''),
  topic: z.string().default(''),
  effective_topic: z.string().default(''),
  payload_model: z.string().default(''),
  payload_fields: z.array(studioComponentFieldSchema).default([]),
  url_pattern: z.string().default(''),
  effective_url_pattern: z.string().default(''),
  base_url_env: z.string().default(''),
  enclosing_symbol: z.string().default(''),
  code_snippet: z.string().default(''),
  snippet_start_line: z.number().int().default(1),
  mock_binding: studioComponentMockBindingSchema.nullable().default(null),
});
export type StudioComponentItemV1 = z.infer<typeof studioComponentItemSchema>;

export const studioComponentsSchema = z.object({
  schema_version: z.literal('1').default('1'),
  source_digest: z.string().default(''),
  egress_guard: egressGuardModeSchema.default('block_unmocked'),
  sandbox_enabled: z.boolean().default(true),
  counts: z.record(z.string(), z.number().int()).default({}),
  items: z.array(studioComponentItemSchema).default([]),
});
export type StudioComponentsPayloadV1 = z.infer<typeof studioComponentsSchema>;

export const studioSettingsSchema = z.object({
  schema_version: z.literal('1').default('1'),
  env_path: z.string(),
  env_vars: z.record(z.string(), z.string()),
  env_entries: z.array(
    z.object({
      key: z.string(),
      value: z.string(),
      is_secret: z.boolean().default(false),
    }),
  ),
  missing_env_keys: z.array(z.string()),
  design_md_path: z.string(),
  tokens_css_path: z.string(),
  theme_preset: z.string().nullable().optional(),
  theme_tokens: z.record(z.string(), z.string()),
  design_md: z.string(),
  tokens_css: z.string(),
  available_presets: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      category: z.string(),
      description: z.string(),
      accent: z.string().default(''),
      bg: z.string().default(''),
      fg: z.string().default(''),
    }),
  ),
  outbounds: z.array(z.record(z.string(), jsonValueSchema)).optional(),
  mock_sandbox: mockSandboxConfigSchema.optional(),
  webhook_deliveries: z.array(z.record(z.string(), jsonValueSchema)).optional(),
});

export const previewAuthSchema = z.object({
  schema_version: z.literal('1').default('1'),
  preview_port: previewPortSchema,
  actors: z.array(previewActorSchema),
  selected_actor_id: z.string().nullable().optional(),
  authenticated: z.boolean().default(false),
  access_token: z.string().nullable().optional(),
  token_type: z.string().default('bearer'),
  headers: z.record(z.string(), z.string()),
  storage_state: z.record(z.string(), jsonValueSchema),
});

export const unifiedTestsSchema = z.object({
  schema_version: z.literal('1').default('1'),
  slice_id: z.string().nullable().default(null),
  counts_by_family: z.record(testFamilySchema, z.number()),
  counts_by_outcome: z.record(testOutcomeSchema, z.number()),
  total_count: z.number(),
  items: z.array(
    z.object({
      id: z.string(),
      case_id: z.string(),
      title: z.string(),
      family: testFamilySchema,
      module: z.string().default(''),
      outcome: testOutcomeSchema,
      source_path: z.string(),
      execution_digest: z.string(),
      first_divergence: z.string().nullable().optional(),
      evidence_summary: z.string().default(''),
      promoted: z.boolean().default(false),
      run_count: z.number().default(0),
    }),
  ),
});

export const testRunStopSchema = z.object({
  ok: z.boolean(),
  run_id: z.string(),
  status: z.string(),
  lock_released: z.boolean(),
  already_finished: z.boolean().optional(),
});

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const choice = z.enum(['known_issue', 'not_issue', 'fix_now']);
export type IssueDecision = { issue_id: string; decision: z.infer<typeof choice> };
export const decisionResult = z.object({
  ok: z.literal(true),
  slice_id: z.string(),
  report_sha256: digest,
  dispatch_id: digest.nullable(),
  fix_now: z.array(z.string()),
});
export const approvalResult = z.object({ ok: z.literal(true), report_sha256: digest });
const latency = z
  .object({
    total: z.number(),
    p50_ms: z.number().nullable(),
    p95_ms: z.number().nullable(),
    error_rate: z.number(),
    breaches: z.array(z.string()).default([]),
  })
  .nullable();
const qualityReportIssueSchema = z.object({
  issue_id: z.string(),
  origin: z.string().default('step7_formal_verify'),
  category: z.string().default('unknown'),
  status: z.string().default('open'),
  title: z.string().default(''),
  expected: z.string().default(''),
  actual: z.string().default(''),
  first_seen_cycle: z.number().default(0),
  first_seen_anchor: z.string().default(''),
  route: z.string().nullish(),
  resolved_in_cycle: z.number().nullable().optional(),
  open_reason: z.string().nullish(),
  dismissal_reason: z.string().nullish(),
  blocking: z.boolean().nullable().optional(),
  decision: choice.nullish(),
  retest: z.string().nullish(),
  evidence_refs: z.array(z.string()).default([]),
  sample_ids: z.array(z.string()).default([]),
  known_issue_confirmation: z
    .object({
      module: z.string(),
      confirmed_root_cause: z.string().nullish(),
      fingerprint: z.string(),
    })
    .nullish(),
});

export const qualityReport = z.object({
  schema_version: z.string().default('1'),
  slice_id: z.string(),
  round_number: z.number().default(0),
  track: z.string().default('feature'),
  verified_commit_sha: z.string().nullable().optional(),
  release_recommendation: z.enum(['block', 'conditional', 'ready']).default('conditional'),
  verdict_summary: z.string().default(''),
  verify_fix_cycles_used: z.number().default(0),
  max_verify_fix_cycles: z.number().default(5),
  exploration_executed: z.boolean().default(false),
  exploration_stop_reason: z.string().default(''),
  promoted_cases: z.array(z.string()).default([]),
  coverage_promoted_cases: z.array(z.string()).default([]),
  review_candidates: z.array(z.string()).default([]),
  performance: z
    .object({
      status: z.string(),
      reason: z.string(),
      rows: z.array(
        z.object({
          case: z.object({ scenario_id: z.string() }),
          baseline: latency,
          candidate: latency,
          reason: z.string(),
        }),
      ),
    })
    .nullish(),
  issues: z.array(qualityReportIssueSchema).default([]),
  resolved_issue_count: z.number().default(0),
  open_issue_count: z.number().default(0),
  dismissed_issue_count: z.number().default(0),
  eval_metrics_path: z.string().default('qa/.fda-run/eval-metrics.json'),
  recorded_at: z.string().default(''),
});

const rates = z.record(z.string(), z.object({ value: z.number().nullable(), samples: z.number() }));

const testRunSchema = z.object({
  family: z.enum(['baseline', 'exploratory', 'fuzz', 'performance']),
  included_in: z.enum(['api', 'e2e']).nullish(),
  status: z.enum(['passed', 'failed', 'skipped', 'unavailable']),
  passed: z.number().int().nonnegative().default(0),
  failed: z.number().int().nonnegative().default(0),
  skipped: z.number().int().nonnegative().default(0),
  duration_ms: z.number().nonnegative().nullish(),
  routes: z.number().int().nonnegative().nullish(),
  skipped_routes: z.number().int().nonnegative().default(0),
  baseline_status: z.enum(['available', 'incomparable', 'unavailable', 'failed']).nullish(),
  p95_ms: z.number().nonnegative().nullish(),
});

export const qualitySummary = z.object({
  report_path: z.string().nullable().default(null),
  report_sha256: z.string().nullable().default(null),
  verify_report_path: z.string().nullable().default(null),
  closure_state: z.string().default('uninitialized'),
  verify_mode: z.string().nullable().default(null),
  round_number: z.number().default(0),
  sealed: z.boolean().default(false),
  approved: z.boolean().default(false),
  awaiting_decision: z.boolean().default(false),
  mandatory_passed: z.boolean().default(false),
  collected_tests: z.number().default(0),
  passed_tests: z.number().default(0),
  failed_tests: z.number().default(0),
  skipped_tests: z.number().default(0),
  exploratory_anomalies: z.number().default(0),
  skipped_reasons: z.record(z.string(), z.string()).default({}),
  quality_metrics: z.record(z.string(), z.number().nullable()).default({}),
  history: z
    .array(z.object({ role: z.string(), model: z.string(), lifetime: rates, recent: rates }))
    .default([]),
  families: z
    .array(
      z.object({
        family: z.string(),
        collected: z.number().default(0),
        passed: z.number().default(0),
        failed: z.number().default(0),
        skipped: z.number().default(0),
        warnings: z.number().default(0),
      }),
    )
    .default([]),
  test_runs: z
    .array(z.unknown())
    .catch([])
    .transform((rows) =>
      rows.flatMap((row) => {
        const parsed = testRunSchema.safeParse(row);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
  verified_highlights: z.array(z.string()).default([]),
  coverage_boundaries: z
    .array(
      z.object({
        kind: z.enum(['not_executed', 'scope_excluded', 'env_degraded']).optional(),
        summary: z.string(),
      }),
    )
    .default([]),
  risks: z
    .array(
      z.object({
        priority: z.enum(['critical', 'high', 'medium', 'low']).optional(),
        category: z.string().default(''),
        summary: z.string(),
        impact: z.string().default(''),
        related_issue_ids: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  recommendations: z
    .array(
      z.object({
        horizon: z.enum(['before_release', 'after_release']),
        action: z.string(),
        related_issue_ids: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});
export type QualityReport = z.infer<typeof qualityReport>;
export type QualitySummary = z.infer<typeof qualitySummary>;
export const isQualityDigest = (value: string | null | undefined): value is string =>
  typeof value === 'string' && digest.safeParse(value).success;

export const runInsightsSchema = z.object({
  pending_action: z.object({ kind: z.string().nullish() }).nullish(),
  next_role_brief: z.object({}).nullish(),
  implementation_round: z.number().int().default(0),
  quality_baseline_progress: z.record(z.string(), z.string()).default({}),
  preview_checks: z.record(z.string(), z.string()).default({}),
  preview_port: previewPortSchema,
  schema_version: z.literal('1').default('1'),
  slice_id: z.string().nullable().default(null),
  lifecycle: z.string(),
  workflow_steps: z.array(z.record(z.string(), jsonValueSchema)),
  attempts: z.array(z.object({
    order: z.number(),
    role: z.string(),
    stage: z.string(),
    session_id: z.string(),
    state: z.enum(['running', 'completed', 'failed']),
    started_at: z.string(),
    finished_at: z.string().nullish(),
    error_summary: z.string().nullish(),
  })),
  eval_summary: z.record(z.string(), jsonValueSchema).nullable(),
  quality_report: qualityReport.nullable().optional().catch(null),
  quality_report_summary: qualitySummary.nullable().optional().catch(null),
  retro_ledger: z.record(z.string(), jsonValueSchema),
  retro_items: z.array(z.record(z.string(), jsonValueSchema)),
  retro_counts_by_layer: z.record(z.string(), z.number()),
  retro_record: z.record(z.string(), jsonValueSchema).nullable().optional(),
  retro_patterns: z.array(z.record(z.string(), jsonValueSchema)).optional(),
  retro_hotspots: z.array(z.record(z.string(), jsonValueSchema)).optional(),
});

export const retroDecisionSchema = z.object({
  ok: z.boolean(),
  candidate_id: z.string().optional(),
  status: z.string().optional(),
  ledger: z.record(z.string(), jsonValueSchema).optional(),
});

export const globalEditGuardSchema = z.object({
  allowed: z.boolean(),
  mode: z.enum(['global-chat', 'slice']).optional(),
  reason: z.literal('schema_or_route_change').optional(),
  blockedPaths: z.array(z.string()).optional(),
  suggestedSliceTitle: z.string().optional(),
});

const defaultPreviewTargetSchema = z.object({
  port: z.number(),
  host: z.string(),
  protocol: z.enum(['http', 'https']),
});

const previewTargetSchema = defaultPreviewTargetSchema.extend({
  workspaceKey: z.string(),
});

export const previewTargetListSchema = z.object({
  targets: z.array(previewTargetSchema),
  defaultTarget: defaultPreviewTargetSchema.nullable().optional(),
  previewOrigin: z.string().nullable().optional(),
});

export const previewTargetRegisterSchema = z.object({
  ok: z.boolean(),
  target: previewTargetSchema,
});

export const previewTargetDeleteSchema = z.object({
  ok: z.boolean(),
  removed: z.boolean(),
});

export const errorPayloadSchema = z.object({
  ok: z.boolean().optional(),
  code: z.string().optional(),
  error: z.string().optional(),
  message: z.string().optional(),
});

export const explorationBriefSchema = z.object({
  attempt_id: z.string().regex(/^att-[a-f0-9]{16}$/),
  attempt_order: z.number().int().positive(),
  slice_id: z.string(),
  worktree_path: z.string(),
  role: z.literal('explore'),
  stage: z.literal('exploratory'),
  allowed_fda_tools: z.array(z.string()),
  allowed_write_prefixes: z.array(z.string()),
  excluded_write_prefixes: z.array(z.string()),
  guidance_stripped: z.boolean().optional(),
  snapshot_file_count: z.number().int().optional(),
  prompt: z.string().min(1),
});
export const ssePayloadSchema = z.record(z.string(), jsonValueSchema);

export const autoRepairContextSchema = z.object({
  slice_id: z.string(),
  failed_stage: z.string(),
  diagnostics: z.array(z.string()),
  retest_cases: z.array(z.string()),
  implementation_round: z.number().int().nonnegative(),
  next_action: z.enum(['delegate_implement', 'pause_budget']),
});

export const previewUrlSchema = z.string().url();
