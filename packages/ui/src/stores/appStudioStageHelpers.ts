import { useProjectsStore } from '@/stores/useProjectsStore';
import { z } from 'zod';
import type { appStudioApi, AppStudioSseEvent } from '@/lib/app-studio/apiClient';
import {
  hasSseKey,
  readSseBool,
  readSseErrors,
  readSseString,
} from '@/lib/app-studio/appStudioUtils';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import type { InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';

export type CodeDrawerMode = 'walkthrough' | 'diff' | 'file';
export type PreviewViewportMode = 'desktop' | 'tablet' | 'mobile' | 'custom';

export type StudioSettingsData = Awaited<ReturnType<typeof appStudioApi.getSettings>>;
export type PreviewAuthData = Awaited<ReturnType<typeof appStudioApi.mintPreviewAuth>>;
export type PreviewTargetEntry = Awaited<ReturnType<typeof appStudioApi.listPreviewTargets>>['targets'][number];

export interface DiagramRoleChoice {
  roleId: string | null;
  pendingPreviewActorId?: string;
}

export interface StudioPreviewRoleState {
  previewAuthByDir: { [dir: string]: PreviewAuthData };
  selectedActorIdByDir: { [dir: string]: string | null };
  draftActorIdByDir: { [dir: string]: string | null };
  diagramRoleByWorkspace: Record<string, DiagramRoleChoice | undefined>;
}

export function emptyStudioPreviewRoles(): StudioPreviewRoleState {
  return {
    previewAuthByDir: {},
    selectedActorIdByDir: {},
    draftActorIdByDir: {},
    diagramRoleByWorkspace: {},
  };
}

export interface DefaultPreviewTarget {
  port: number;
  host: string;
  protocol: 'http' | 'https';
}

export function resolveEffectivePreviewTarget(
  previewTargets: readonly PreviewTargetEntry[],
  defaultPreviewTarget: DefaultPreviewTarget | null,
  workspaceKey: string,
): DefaultPreviewTarget | null {
  return previewTargets.find((item) => item.workspaceKey === workspaceKey) ?? defaultPreviewTarget ?? null;
}

export function formatPreviewTargetOrigin(target: DefaultPreviewTarget): string {
  const host = target.host.includes(':') && !target.host.startsWith('[')
    ? `[${target.host}]`
    : target.host;
  return `${target.protocol}://${host}:${target.port}`;
}

export interface PickedPreviewElementChip {
  id: string;
  selector: string;
  fileLine: string | null;
  snippet: string;
  previewPath: string;
  tag: string;
  classes: string;
  outerHTML: string;
  inlineDraftId: string | null;
  inlineTarget: InlineCommentDraftTarget | null;
}

export interface PreviewRuntimeErrorState {
  kind: string;
  message: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  stack?: string;
  status?: number;
  url?: string;
  previewPath: string;
  occurredAt: number;
  aiFixDispatched?: boolean;
}

interface BuildStageEntry {
  stage: string;
  status: 'pending' | 'running' | 'passed' | 'waiting' | 'failed' | 'skipped';
  detail?: string;
}

export interface SliceBuildProgressState {
  baselineChecks?: Record<string, string>;
  pendingRepair?: { round: number; targetDir: string; runtimeKey: string };
  status: 'idle' | 'building' | 'preview_ready' | 'awaiting_agent_stage' | 'failed';
  stages: BuildStageEntry[];
  summary: string;
  blockingStep: string | null;
  errors: string[];
}

export interface DeepAcceptanceProgressState {
  status: 'idle' | 'running' | 'passed' | 'failed';
  stages: BuildStageEntry[];
  summary: string;
  errors: string[];
}

export interface BlockedGlobalEditState {
  projectId: string;
  sourceSessionId?: string;
  prompt: string;
  blockedPaths: string[];
  suggestedSliceTitle: string;
  reason: string;
}

export interface AttachPickedElementInput {
  selector: string;
  tag: string;
  classes: string;
  text: string;
  outerHTML: string;
  fileLine: string | null;
  previewPath: string;
  targetDirectory: string | null;
  sessionId: string | null;
}

export interface RevertTurnInput {
  sliceId: string | null;
  targetDir: string | null;
  projectDir: string | null;
  sessionId: string | null;
  messageId: string | null;
  turnId?: string;
  commitSha?: string;
  paths?: string[];
}

export const DEFAULT_CHAT_PANEL_RATIO = 0.34;
export const MIN_CHAT_PANEL_RATIO = 0.24;
export const MAX_CHAT_PANEL_RATIO = 0.56;

const storageLocalEntrySchema = z.object({
  name: z.string(),
  value: z.string(),
});
const storageStateLocalSchema = z.object({
  localStorage: z.array(storageLocalEntrySchema).optional(),
  sessionStorage: z.array(storageLocalEntrySchema).optional(),
});

function resolveStageFinishedOutcome(data: AppStudioSseEvent['data']): 'passed' | 'failed' | 'skipped' {
  if (data.status === 'skipped') return 'skipped';
  const stageStatus = readSseString(data, 'status');
  if (stageStatus === 'failed' || stageStatus === 'error') {
    return 'failed';
  }
  if (hasSseKey(data, 'ready') && !readSseBool(data, 'ready')) {
    return 'failed';
  }
  if (hasSseKey(data, 'valid') && !readSseBool(data, 'valid')) {
    return 'failed';
  }
  if (hasSseKey(data, 'sealed') && !readSseBool(data, 'sealed')) {
    return 'failed';
  }
  if (hasSseKey(data, 'passed') && !readSseBool(data, 'passed')) {
    return 'failed';
  }
  return 'passed';
}

export function normalizeRevertPaths(
  rawPaths: readonly string[] | undefined,
  targetDir: string | null,
): string[] {
  if (!rawPaths || rawPaths.length === 0) return [];
  const normTarget = normalizeStudioDirectory(targetDir).replace(/\\/g, '/').replace(/\/+$/, '');
  const targetPrefix = normTarget ? `${normTarget}/` : '';
  const result: string[] = [];
  const seen = new Set<string>();

  for (const rawEntry of rawPaths) {
    let rel = rawEntry.trim().replace(/\\/g, '/');
    if (!rel) continue;
    if (targetPrefix && rel.startsWith(targetPrefix)) {
      rel = rel.slice(targetPrefix.length);
    }
    rel = rel.replace(/^(?:\.\/)+/, '').replace(/\/+$/, '');
    if (!rel || rel.startsWith('/') || rel.startsWith('//') || /^[A-Za-z]:\//.test(rel)) {
      continue;
    }
    const segments = rel.split('/').filter(Boolean);
    if (segments.length === 0 || segments.some((seg) => seg === '..' || seg === '.')) {
      continue;
    }
    const normalizedRel = segments.join('/');
    if (
      normalizedRel === '.fda' ||
      normalizedRel === 'qa' ||
      normalizedRel.startsWith('.fda/') ||
      normalizedRel.startsWith('qa/')
    ) {
      continue;
    }
    if (!seen.has(normalizedRel)) {
      seen.add(normalizedRel);
      result.push(normalizedRel);
    }
  }
  return result;
}

function upsertStage(
  stages: readonly BuildStageEntry[],
  stage: string,
  status: BuildStageEntry['status'],
  detail?: string,
): BuildStageEntry[] {
  const index = stages.findIndex((item) => item.stage === stage);
  if (index === -1) {
    return [...stages, { stage, status, detail }];
  }
  return stages.map((item, idx) =>
    idx === index ? { ...item, status, detail: detail ?? item.detail } : item,
  );
}

function normalizePathSlashes(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function resolvePreviewWorkspaceKey(
  sliceId: string | null,
  targetDirectory: string | null,
): string {
  const directory = normalizeStudioDirectory(targetDirectory);
  const label = (sliceId || directory?.split('/').at(-1) || 'default')
    .replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 95);
  if (!directory) return label;
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(JSON.stringify([directory, sliceId]))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return `${label}-${hash.toString(16)}`;
}

export interface PreviewIframeSrcOptions {
  previewOrigin?: string | null;
  ticket?: string | null;
  workspaceQueryKey?: string | null;
}

function appendWorkspaceQueryParam(path: string, workspaceQueryKey: string | null | undefined): string {
  const key = workspaceQueryKey?.trim();
  if (!key || !/^[A-Za-z0-9._-]{1,128}$/.test(key)) return path;
  const parsed = new URL(path, 'http://preview.local');
  parsed.searchParams.set('__oc_ws', key);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function buildPreviewIframeSrc(
  workspaceKey: string,
  previewPath: string,
  options?: PreviewIframeSrcOptions,
): string {
  const normalizedPath = normalizePathSlashes(previewPath);
  const rawOrigin = options?.previewOrigin?.trim();
  if (rawOrigin) {
    const cleanOrigin = rawOrigin.replace(/\/+$/, '');
    const targetPath = appendWorkspaceQueryParam(normalizedPath, options?.workspaceQueryKey);
    const ticket = options?.ticket?.trim();
    if (ticket) {
      return `${cleanOrigin}/api/v1/gateway/redeem?ticket=${encodeURIComponent(ticket)}&next=${encodeURIComponent(targetPath)}`;
    }
    return `${cleanOrigin}${targetPath}`;
  }
  const cleanKey = /^[A-Za-z0-9._-]{1,128}$/.test(workspaceKey) ? workspaceKey : 'default';
  return `/__app_preview/${encodeURIComponent(cleanKey)}${normalizedPath}`;
}

export interface PreviewAuthEntry {
  name: string;
  value: string;
  storage: 'localStorage' | 'sessionStorage';
}

export function extractStorageAuthEntries(auth: PreviewAuthData): PreviewAuthEntry[] {
  const parsed = storageStateLocalSchema.safeParse(auth.storage_state);
  if (!parsed.success) return [];
  const entries: PreviewAuthEntry[] = [];
  for (const storage of ['localStorage', 'sessionStorage'] as const) {
    for (const entry of parsed.data[storage] ?? []) {
      if (!entry.name) return [];
      entries.push({ storage, name: entry.name, value: auth.authenticated ? entry.value : '' });
    }
  }
  return entries.length ? entries : [{
    storage: 'localStorage', name: 'access_token', value: auth.authenticated ? auth.access_token ?? '' : '',
  }];
}

export function currentDecisionScope(targetDir: string, sliceId: string) {
  const studio = useAppStudioStore.getState();
  const project = useProjectsStore.getState().projects.find((item) => item.id === studio.activeProjectId);
  const projectDir = normalizeStudioDirectory(project?.path);
  const tree = studio.requirementsByProject[projectDir];
  if (!tree || studio.requirementsLoadingByProject[projectDir] || studio.requirementsErrorByProject[projectDir] != null) {
    return null;
  }
  const target = normalizeStudioDirectory(targetDir);
  const matches = (item: (typeof tree.active)[number]) =>
    item.slice_id === sliceId && normalizeStudioDirectory(item.worktree_dir) === target;
  const requirement = tree.active.find(matches) ?? tree.archived.find(matches);
  if (!requirement || requirement.preview_dirty) return null;
  return { projectDir: tree.project_dir, archived: requirement.archived || requirement.status === 'finalized' };
}

export function findProjectDirForTarget(targetDir: string | null): string | null {
  const studio = useAppStudioStore.getState();
  const normalizedTarget = normalizeStudioDirectory(targetDir);
  for (const [projectDir, tree] of Object.entries(studio.requirementsByProject)) {
    if (normalizeStudioDirectory(projectDir) === normalizedTarget) {
      return projectDir;
    }
    if (
      [...tree.active, ...tree.archived].some(
        (item) => normalizeStudioDirectory(item.worktree_dir) === normalizedTarget,
      )
    ) {
      return projectDir;
    }
  }
  const activeProjectPath = useProjectsStore
    .getState()
    .projects.find((item) => item.id === studio.activeProjectId)?.path;
  return activeProjectPath ?? (studio.activeProjectId ? normalizedTarget || null : null);
}

export function parseLineNumberFromFileLine(fileLine: string | null): number {
  if (!fileLine) return 0;
  const match = /:(\d+)$/.exec(fileLine);
  if (!match) return 0;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function buildAiFixPromptText(error: PreviewRuntimeErrorState): string {
  const headline = error.status ? `HTTP ${error.status} ${error.url ?? ''}`.trim() : error.kind;
  return [
    `请修复实时预览中的运行时报错（${headline}）：`,
    `- 路由：${error.previewPath || '/'}`,
    `- 错误详情：${error.message}`,
    error.filename ? `- 源码位置：${error.filename}${error.lineno ? `:${error.lineno}` : ''}` : null,
    error.url ? `- 请求地址：${error.url}` : null,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export function reduceBuildStreamEvent(
  prev: SliceBuildProgressState | undefined,
  event: AppStudioSseEvent,
): SliceBuildProgressState {
  const base: SliceBuildProgressState = prev ?? {
    status: 'building',
    stages: [],
    summary: '',
    blockingStep: null,
    errors: [],
  };
  let { stages, status, summary, blockingStep, errors } = base;

  const checkMap = z.record(z.string(), z.string());
  const baseline = checkMap.safeParse(event.data.quality_baseline_progress).data;
  const baselineChecks = baseline ? { ...base.baselineChecks, ...baseline } : base.baselineChecks;
  const checks = checkMap.safeParse(event.data.preview_checks).data;
  if (checks) {
    for (const [stage, result] of Object.entries(checks)) {
      const status = z.enum(['passed', 'failed', 'running', 'pending', 'skipped']).safeParse(result).data;
      stages = upsertStage(stages, stage, status ?? 'waiting', result);
    }
  }
  if (event.event === 'stage_started') {
    const stage = readSseString(event.data, 'stage');
    if (stage) stages = upsertStage(stages, stage, 'running');
  } else if (event.event === 'stage_finished') {
    const stage = readSseString(event.data, 'stage');
    const outcome = resolveStageFinishedOutcome(event.data);
    const stageErrors = readSseErrors(event.data);
    const detail = readSseString(event.data, 'detail') || readSseString(event.data, 'summary') || (outcome === 'failed' ? stageErrors[0] ?? '' : '');
    if (stage) {
      stages = upsertStage(stages, stage, outcome, detail || undefined);
    }
    if (outcome === 'failed' && stageErrors.length > 0) {
      errors = stageErrors;
    }
  } else if (event.event === 'stage_progress') {
    const blocking = readSseString(event.data, 'blocking_step');
    if (blocking) {
      blockingStep = blocking;
      stages = upsertStage(stages, blocking, 'waiting');
    }
  } else if (event.event === 'build_finished') {
    const finishStatus = readSseString(event.data, 'status');
    const previewReady = readSseBool(event.data, 'preview_ready');
    const hasPassed = hasSseKey(event.data, 'passed');
    const passed = readSseBool(event.data, 'passed');
    const finishSummary = readSseString(event.data, 'summary');
    const finishErrors = readSseErrors(event.data);
    if (finishErrors.length > 0) errors = finishErrors;
    if (finishSummary) {
      summary = finishSummary;
    } else if (finishErrors.length > 0) {
      summary = finishErrors.join('；');
    }
    if ((previewReady || (!hasSseKey(event.data, 'preview_ready') && finishStatus === 'preview_ready')) && (!hasPassed || passed)) {
      status = 'preview_ready';
      stages = upsertStage(stages, 'fast_api', 'passed');
    } else if (finishStatus === 'awaiting_agent_stage') {
      status = 'awaiting_agent_stage';
      blockingStep = readSseString(event.data, 'blocking_step') || blockingStep || 'implement';
      stages = upsertStage(stages, blockingStep, 'waiting');
    } else if (finishStatus === 'failed' || finishStatus === 'error' || (hasPassed && !passed)) {
      status = 'failed';
    }
  }

  return { status, stages, summary, blockingStep, errors, baselineChecks };
}

export function reduceDeepAcceptanceEvent(
  prev: DeepAcceptanceProgressState | undefined,
  event: AppStudioSseEvent,
): DeepAcceptanceProgressState {
  const base: DeepAcceptanceProgressState = prev ?? {
    status: 'running',
    stages: [],
    summary: '',
    errors: [],
  };
  let { stages, status, summary, errors } = base;

  if (event.event === 'stage_started') {
    const stage = readSseString(event.data, 'stage');
    if (stage) stages = upsertStage(stages, stage, 'running');
  } else if (event.event === 'stage_finished') {
    const stage = readSseString(event.data, 'stage');
    const outcome = resolveStageFinishedOutcome(event.data);
    const stageErrors = readSseErrors(event.data);
    if (stage) {
      stages = upsertStage(stages, stage, outcome, stageErrors[0] || undefined);
    }
    if (outcome === 'failed' && stageErrors.length > 0) {
      errors = stageErrors;
    }
  } else if (event.event === 'deep_acceptance_finished') {
    const passed =
      readSseBool(event.data, 'passed') || readSseBool(event.data, 'deep_acceptance_passed');
    const finishSummary = readSseString(event.data, 'summary');
    const finishErrors = readSseErrors(event.data);
    if (finishErrors.length > 0) errors = finishErrors;
    if (finishSummary) {
      summary = finishSummary;
    } else if (!passed && finishErrors.length > 0) {
      summary = finishErrors.join('；');
    }
    if (event.data.awaiting_exploration === true || event.data.next_role_brief != null) {
      return { status: 'running', stages, summary: '', errors: [] };
    }
    status = passed ? 'passed' : 'failed';
    stages = stages.map((entry) =>
      entry.status === 'running' ? { ...entry, status: passed ? 'passed' : 'failed' } : entry,
    );
  }

  return { status, stages, summary, errors };
}

export function initialBuildProgress(): SliceBuildProgressState {
  return {
    status: 'building',
    stages: [
      { stage: 'ignite', status: 'pending' },
      { stage: 'clarify', status: 'pending' },
      { stage: 'implement', status: 'pending' },
      { stage: 'fast_api', status: 'pending' },
    ],
    summary: '正在构建 Worktree 与契约骨架...',
    blockingStep: null,
    errors: [],
  };
}

export function verifiedPreviewTarget(workspaceKey: string, address: string) {
  const url = new URL(address);
  const protocol = z.enum(['http', 'https']).parse(url.protocol.slice(0, -1));
  return { workspaceKey, host: url.hostname, protocol, port: Number(url.port || (protocol === 'https' ? 443 : 80)) };
}

export function markActivePreviewReady(sliceId: string, targetDir: string, projectDir: string | null) {
  const studio = useAppStudioStore.getState();
  const project = useProjectsStore.getState().projects.find((item) => item.id === studio.activeProjectId);
  if (studio.activeSliceId === sliceId &&
      normalizeStudioDirectory(studio.activeTargetDirectory) === normalizeStudioDirectory(targetDir) &&
      normalizeStudioDirectory(project?.path ?? null) === normalizeStudioDirectory(projectDir)) {
    useAppStudioStore.setState({ activeRequirementStatus: 'preview_ready' });
  }
}
