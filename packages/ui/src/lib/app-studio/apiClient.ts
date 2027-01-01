import { z } from 'zod';
import { runtimeFetch, type RuntimeFetchOptions } from '@/lib/runtime-fetch';
import {
  approvalResult, decisionResult, type IssueDecision,
  errorPayloadSchema,
  featureDiagramHubSchema,
  globalEditGuardSchema,
  previewAuthSchema,
  previewTargetDeleteSchema,
  previewTargetListSchema,
  previewTargetRegisterSchema,
  projectRequirementTreeSchema,
  retroDecisionSchema,
  runInsightsSchema,
  sliceFinalizeResponseSchema,
  sliceIntakeResponseSchema,
  sliceRevertResponseSchema,
  sliceStartResponseSchema,
  ssePayloadSchema,
  studioBaselineInitSchema,
  studioBaselineResetSchema,
  studioBaselinesSchema,
  studioComponentsSchema,
  studioErdSchema,
  studioKbSchema,
  studioKbSyncSchema,
  studioOpenApiSchema,
  studioTableCellUpdateSchema,
  studioTablePageSchema,
  studioTablesResponseSchema,
  studioWarmupSchema,
  testRunStopSchema,
  unifiedTestsSchema,
  type JsonValue,
  type ProjectRequirementTreeV1,
  type RequirementSliceItemV1,
  type RequirementStatus,
  type ScopeKind,
  type StudioComponentsPayloadV1,
  type TrackKind,
} from './apiSchemas';
import { studioPrototypeMetaSchema } from './prototypeMetaSchema';
import {
  studioAuthorizationSchema,
  studioBackendLogsSchema,
  studioDatabaseStatusSchema,
  studioHealthWithCapabilitiesSchema,
  studioPreviewReadResultSchema,
  studioSettingsWithProtectedSchema,
} from './appMgmtSchemas';

export type {
  ProjectRequirementTreeV1,
  RequirementSliceItemV1,
  RequirementStatus,
  ScopeKind,
  TrackKind,
};

type JsonBody = { [key: string]: JsonValue | undefined };

export class AppStudioApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = 'app_studio_error') {
    super(message);
    this.name = 'AppStudioApiError';
    this.status = status;
    this.code = code;
  }
}

export interface AppStudioSseEvent {
  event: string;
  data: { [key: string]: JsonValue };
}

async function throwResponseError(response: Response): Promise<never> {
  let code = `http_${response.status}`;
  let message = `Request failed (${response.status})`;
  try {
    const rawText = await response.text();
    if (rawText.trim()) {
      const parsed = errorPayloadSchema.safeParse(JSON.parse(rawText));
      if (parsed.success) {
        if (parsed.data.code) code = parsed.data.code;
        if (parsed.data.error) message = parsed.data.error;
        else if (parsed.data.message) message = parsed.data.message;
      } else {
        message = rawText.slice(0, 240);
      }
    }
  } catch {
    void 0;
  }
  throw new AppStudioApiError(message, response.status, code);
}

async function requestJson<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RuntimeFetchOptions = {},
): Promise<T> {
  const response = await runtimeFetch(path, init);
  if (!response.ok) {
    return throwResponseError(response);
  }
  return schema.parse(await response.json());
}

function jsonPostInit(body: JsonBody, signal?: AbortSignal): RuntimeFetchOptions {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal,
  };
}

function parseSseBlock(block: string): AppStudioSseEvent | null {
  let eventName = 'message';
  const dataLines: string[] = [];
  for (const rawLine of block.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(':')) continue;
    if (rawLine.startsWith('event:')) {
      eventName = rawLine.slice('event:'.length).trim() || 'message';
    } else if (rawLine.startsWith('data:')) {
      dataLines.push(rawLine.startsWith('data: ') ? rawLine.slice('data: '.length) : rawLine.slice('data:'.length));
    }
  }
  if (dataLines.length === 0) return null;
  const joined = dataLines.join('\n');
  try {
    const parsed = ssePayloadSchema.safeParse(JSON.parse(joined));
    if (parsed.success) {
      return { event: eventName, data: parsed.data };
    }
  } catch {
    void 0;
  }
  return { event: eventName, data: { raw: joined } };
}

async function streamPostSse(
  path: string,
  body: JsonBody,
  onEvent: (event: AppStudioSseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await runtimeFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    return throwResponseError(response);
  }
  if (!response.body) {
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        const parsed = parseSseBlock(part);
        if (parsed) onEvent(parsed);
      }
    }
    buffer += decoder.decode();
    const remaining = buffer.trim();
    if (remaining) {
      const parsed = parseSseBlock(remaining);
      if (parsed) onEvent(parsed);
    }
  } finally {
    reader.releaseLock();
  }
}

export const appStudioApi = {
  health: (signal?: AbortSignal) =>
    requestJson('/api/fda/health', studioHealthWithCapabilitiesSchema, { signal }),

  warmupProject: (projectDir: string, options?: { background?: boolean; signal?: AbortSignal }) =>
    requestJson(
      '/api/fda/projects/warmup',
      studioWarmupSchema,
      jsonPostInit({ project_dir: projectDir, background: Boolean(options?.background) }, options?.signal),
    ),

  getProjectRequirements: (projectDir: string, signal?: AbortSignal) =>
    requestJson('/api/fda/projects/requirements', projectRequirementTreeSchema, {
      query: { projectDir },
      signal,
    }),

  bindMainSession: (projectDir: string, worktreeDir: string, sliceId: string, sessionId: string) =>
    requestJson(
      `/api/fda/studio/slices/${encodeURIComponent(sliceId)}/main-session`,
      z.object({ slice_id: z.string(), worktree_dir: z.string(), main_session_id: z.string() }),
      jsonPostInit({ project_dir: projectDir, worktree_dir: worktreeDir, main_session_id: sessionId }),
    ),

  intakeSlice: (input: {
    projectDir: string;
    firstMessage: string;
    sliceId?: string;
    track?: TrackKind;
    scope?: ScopeKind;
    mainSessionId?: string;
  }) =>
    requestJson(
      '/api/fda/studio/slices/intake',
      sliceIntakeResponseSchema,
      jsonPostInit({
        project_dir: input.projectDir,
        first_message: input.firstMessage,
        slice_id: input.sliceId,
        track: input.track,
        scope: input.scope,
        main_session_id: input.mainSessionId,
      }),
    ),

  startSlice: (input: {
    projectDir: string;
    sliceId: string;
    requirement?: string;
    track?: TrackKind;
    scope?: ScopeKind;
    baseRef?: string;
    mainSessionId?: string;
  }) =>
    requestJson(
      '/api/fda/studio/slices/start',
      sliceStartResponseSchema,
      jsonPostInit({
        project_dir: input.projectDir,
        slice_id: input.sliceId,
        requirement: input.requirement ?? '',
        track: input.track ?? 'feature',
        scope: input.scope,
        base_ref: input.baseRef ?? 'HEAD',
        main_session_id: input.mainSessionId,
      }),
    ),

  buildSliceStream: (
    sliceId: string,
    input: {
      targetDir: string;
      confirmS0?: boolean;
      appSpec?: string;
      databaseUrl?: string;
      apiBaseUrl?: string;
    },
    onEvent: (event: AppStudioSseEvent) => void,
    signal?: AbortSignal,
  ) =>
    streamPostSse(
      `/api/fda/studio/slices/${encodeURIComponent(sliceId)}/build-stream`,
      {
        target_dir: input.targetDir,
        confirm_s0: input.confirmS0 ?? true,
        app_spec: input.appSpec,
        database_url: input.databaseUrl,
        api_base_url: input.apiBaseUrl,
      },
      onEvent,
      signal,
    ),

  deepAcceptanceStream: (
    sliceId: string,
    input: {
      targetDir: string;
      appSpec?: string;
      databaseUrl?: string;
      apiBaseUrl?: string;
      frontendBaseUrl?: string;
      fuzzMaxExamples?: number;
    },
    onEvent: (event: AppStudioSseEvent) => void,
    signal?: AbortSignal,
  ) => {
    const base = {
      target_dir: input.targetDir,
      app_spec: input.appSpec,
      database_url: input.databaseUrl,
      api_base_url: input.apiBaseUrl,
      frontend_base_url: input.frontendBaseUrl,
      fuzz_max_examples: input.fuzzMaxExamples,
    };
    const body =
      input.appSpec || input.databaseUrl || input.apiBaseUrl || input.frontendBaseUrl
        ? { ...base, include_baselines: false, fuzz_isolated_writes: false }
        : base;
    return streamPostSse(
      `/api/fda/studio/slices/${encodeURIComponent(sliceId)}/deep-acceptance-stream`,
      body,
      onEvent,
      signal,
    );
  },

  decideIssues: (sliceId: string, targetDir: string, digest: string, decisions: IssueDecision[]) =>
    requestJson(
      `/api/fda/studio/slices/${encodeURIComponent(sliceId)}/issue-decisions`,
      decisionResult,
      jsonPostInit({
        target_dir: targetDir, report_sha256: digest, decisions,
        diagnose_first: decisions.some((item) => item.decision === 'fix_now') || undefined,
      }),
    ),
  approveReport: (sliceId: string, targetDir: string, digest: string, reason: string) =>
    requestJson(
      `/api/fda/studio/slices/${encodeURIComponent(sliceId)}/report-approve`,
      approvalResult,
      jsonPostInit({ target_dir: targetDir, report_sha256: digest, reason }),
    ),
  revertCheckpoint: (sliceId: string, input: { targetDir: string; commitSha?: string; paths?: string[] }) =>
    requestJson(
      `/api/fda/studio/slices/${encodeURIComponent(sliceId)}/revert-checkpoint`,
      sliceRevertResponseSchema,
      jsonPostInit({
        target_dir: input.targetDir,
        commit_sha: input.commitSha,
        paths: input.paths,
      }),
    ),

  finalizeSlice: (
    sliceId: string,
    input: { targetDir: string; syncKnowledge?: boolean; promoteGoldTraces?: boolean },
  ) =>
    requestJson(
      `/api/fda/studio/slices/${encodeURIComponent(sliceId)}/finalize`,
      sliceFinalizeResponseSchema,
      jsonPostInit({
        target_dir: input.targetDir,
        sync_knowledge: input.syncKnowledge ?? true,
        promote_gold_traces: input.promoteGoldTraces ?? true,
      }),
    ),

  getDiagrams: (
    targetDir: string,
    options?: { sliceId?: string; featureId?: string; featureIds?: string; signal?: AbortSignal },
  ) =>
    requestJson('/api/fda/studio/diagrams', featureDiagramHubSchema, {
      query: {
        targetDir,
        sliceId: options?.sliceId,
        featureId: options?.featureId,
        featureIds: options?.featureIds,
      },
      signal: options?.signal,
    }),

  getOpenApi: (
    targetDir: string,
    options?: { sliceId?: string; onlyChanged?: boolean; signal?: AbortSignal },
  ) =>
    requestJson('/api/fda/studio/openapi', studioOpenApiSchema, {
      query: {
        targetDir,
        sliceId: options?.sliceId,
        onlyChanged: Boolean(options?.onlyChanged),
      },
      signal: options?.signal,
    }),

  getComponents: (
    targetDirectory: string,
    options?: { sliceId?: string; signal?: AbortSignal },
  ): Promise<StudioComponentsPayloadV1> =>
    requestJson('/api/fda/studio/components', studioComponentsSchema, {
      query: {
        targetDir: targetDirectory,
        sliceId: options?.sliceId,
      },
      signal: options?.signal,
    }),

  listTables: (targetDir: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/data/tables', studioTablesResponseSchema, {
      query: { targetDir },
      signal,
    }),

  queryTableRows: (
    targetDir: string,
    table: string,
    options?: { limit?: number; offset?: number; signal?: AbortSignal },
  ) =>
    requestJson('/api/fda/studio/data/rows', studioTablePageSchema, {
      query: {
        targetDir,
        table,
        limit: options?.limit ?? 50,
        offset: options?.offset ?? 0,
      },
      signal: options?.signal,
    }),

  updateTableCell: (input: {
    targetDir: string;
    table: string;
    pkValues: { [key: string]: JsonValue };
    column: string;
    value: JsonValue;
  }) =>
    requestJson(
      '/api/fda/studio/data/cell',
      studioTableCellUpdateSchema,
      jsonPostInit({
        target_dir: input.targetDir,
        table: input.table,
        pk_values: input.pkValues,
        column: input.column,
        value: input.value,
      }),
    ),

  resetBaseline: (targetDir: string, options?: { baselineId?: string; version?: string; module?: string }) =>
    requestJson(
      '/api/fda/studio/data/reset-baseline',
      studioBaselineResetSchema,
      jsonPostInit({
        target_dir: targetDir,
        baseline_id: options?.baselineId ?? 'seed0',
        version: options?.version ?? '1',
        module: options?.module,
      }),
    ),

  getBaselines: (targetDir: string, sliceId?: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/baselines', studioBaselinesSchema, {
      query: {
        targetDir,
        sliceId,
      },
      signal,
    }),

  initBaseline: (input: {
    targetDir: string;
    sliceId?: string;
    module: string;
    baselineId: string;
    version: string;
    dumpSql?: string;
    exportLiveDb?: boolean;
    databaseUrl?: string;
  }) =>
    requestJson(
      '/api/fda/studio/baselines/init',
      studioBaselineInitSchema,
      jsonPostInit({
        target_dir: input.targetDir,
        slice_id: input.sliceId,
        module: input.module,
        baseline_id: input.baselineId,
        version: input.version,
        dump_sql: input.dumpSql,
        export_live_db: input.exportLiveDb,
        database_url: input.databaseUrl,
      }),
    ),

  getErd: (targetDir: string, sliceId?: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/data/erd', studioErdSchema, {
      query: {
        targetDir,
        sliceId,
      },
      signal,
    }),

  getKnowledgeBase: (targetDir: string, sliceId?: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/kb', studioKbSchema, {
      query: {
        targetDir,
        sliceId,
      },
      signal,
    }),

  syncKnowledgeBase: (targetDir: string, sliceId?: string) =>
    requestJson(
      '/api/fda/studio/kb/sync',
      studioKbSyncSchema,
      jsonPostInit({
        target_dir: targetDir,
        slice_id: sliceId,
      }),
    ),

  getSettings: (targetDir: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/settings', studioSettingsWithProtectedSchema, {
      query: { targetDir },
      signal,
    }),

  updateSettings: (input: {
    targetDir: string;
    envUpdates?: { [key: string]: string };
    themePreset?: string;
    mockSandbox?: { [key: string]: JsonValue };
    webhookTrigger?: {
      target_url: string;
      payload?: { [key: string]: JsonValue };
      headers?: { [key: string]: string };
      count?: number;
      concurrent?: boolean;
    };
  }) =>
    requestJson(
      '/api/fda/studio/settings',
      studioSettingsWithProtectedSchema,
      jsonPostInit({
        target_dir: input.targetDir,
        env_updates: input.envUpdates,
        theme_preset: input.themePreset,
        mock_sandbox: input.mockSandbox,
        webhook_trigger: input.webhookTrigger,
      }),
    ),

  getAuthorization: (targetDir: string, sliceId?: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/authorization', studioAuthorizationSchema, {
      query: {
        targetDir,
        sliceId,
      },
      signal,
    }),

  getDatabaseStatus: (targetDir: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/data/status', studioDatabaseStatusSchema, {
      query: { targetDir },
      signal,
    }),

  getBackendLogs: (options?: {
    limit?: number;
    level?: 'all' | 'error' | 'warn' | 'info' | 'debug';
    search?: string;
    signal?: AbortSignal;
  }) =>
    requestJson('/api/app-studio/backend-logs', studioBackendLogsSchema, {
      query: {
        limit: options?.limit,
        level: options?.level,
        search: options?.search,
      },
      signal: options?.signal,
    }),

  previewRead: (
    input: {
      workspaceKey: string;
      method: 'GET' | 'HEAD';
      path: string;
      appAuthorization?: string;
      appHeaders?: { [key: string]: string };
    },
    signal?: AbortSignal,
  ) =>
    requestJson(
      '/api/app-studio/preview/proxy-read',
      studioPreviewReadResultSchema,
      jsonPostInit(
        {
          workspaceKey: input.workspaceKey,
          method: input.method,
          path: input.path,
          appAuthorization: input.appAuthorization,
          appHeaders: input.appHeaders,
        },
        signal,
      ),
    ),

  mintPreviewAuth: (input: { targetDir: string; actorId?: string; apiBaseUrl?: string }) =>
    requestJson(
      '/api/fda/studio/preview-auth',
      previewAuthSchema,
      jsonPostInit({
        target_dir: input.targetDir,
        actor_id: input.actorId,
        api_base_url: input.apiBaseUrl,
      }),
    ),

  getPrototypeMeta: (targetDir: string, sliceId: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/prototype-meta', studioPrototypeMetaSchema, {
      query: {
        targetDir,
        sliceId,
      },
      signal,
    }),

  getTests: (targetDir: string, sliceId?: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/tests', unifiedTestsSchema, {
      query: {
        targetDir,
        sliceId,
      },
      signal,
    }),

  runTestsStream: (
    input: {
      targetDir: string;
      sliceId?: string;
      caseId?: string;
      family?: 'all' | 'api' | 'e2e' | 'fuzz' | 'exploratory';
      sourcePath?: string;
      apiBaseUrl?: string;
      frontendBaseUrl?: string;
      databaseUrl?: string;
      appSpec?: string;
    },
    onEvent: (event: AppStudioSseEvent) => void,
    signal?: AbortSignal,
  ) =>
    streamPostSse(
      '/api/fda/studio/tests/run',
      {
        target_dir: input.targetDir,
        slice_id: input.sliceId,
        case_id: input.caseId,
        family: input.family,
        source_path: input.sourcePath,
        api_base_url: input.apiBaseUrl,
        frontend_base_url: input.frontendBaseUrl,
        database_url: input.databaseUrl,
        app_spec: input.appSpec,
      },
      onEvent,
      signal,
    ),

  stopTestRun: (runId: string) =>
    requestJson(`/api/fda/studio/tests/runs/${encodeURIComponent(runId)}/stop`, testRunStopSchema, {
      method: 'POST',
    }),

  getInsights: (targetDir: string, sliceId?: string, signal?: AbortSignal) =>
    requestJson('/api/fda/studio/insights', runInsightsSchema, {
      query: {
        targetDir,
        sliceId,
      },
      signal,
    }),

  decideRetro: (
    candidateId: string,
    input: {
      targetDir: string;
      action: 'apply' | 'reject';
      sliceId?: string;
      note?: string;
      yes?: boolean;
    },
  ) =>
    requestJson(
      `/api/fda/studio/retro/${encodeURIComponent(candidateId)}/decide`,
      retroDecisionSchema,
      jsonPostInit({
        target_dir: input.targetDir,
        action: input.action,
        slice_id: input.sliceId,
        note: input.note,
        yes: input.yes,
      }),
    ),

  guardGlobalEdit: (input: { paths: string[]; mode?: 'global-chat' | 'slice'; prompt?: string }) =>
    requestJson(
      '/api/app-studio/guard-global-edit',
      globalEditGuardSchema,
      jsonPostInit({
        paths: input.paths,
        mode: input.mode ?? 'global-chat',
        prompt: input.prompt,
      }),
    ),

  listPreviewTargets: (signal?: AbortSignal) =>
    requestJson('/api/app-studio/preview/targets', previewTargetListSchema, { signal }),

  registerPreviewTarget: (input: {
    workspaceKey: string;
    port: number;
    host?: string;
    protocol?: 'http' | 'https';
  }) =>
    requestJson(
      '/api/app-studio/preview/targets',
      previewTargetRegisterSchema,
      jsonPostInit({
        workspaceKey: input.workspaceKey,
        port: input.port,
        host: input.host,
        protocol: input.protocol,
      }),
    ),

  unregisterPreviewTarget: (workspaceKey: string) =>
    requestJson(
      `/api/app-studio/preview/targets/${encodeURIComponent(workspaceKey)}`,
      previewTargetDeleteSchema,
      { method: 'DELETE' },
    ),
};
