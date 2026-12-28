import type {
  ProjectRequirementTreeV1,
  RequirementSliceItemV1,
  RequirementStatus,
  ScopeKind,
  TrackKind,
} from '@/lib/app-studio/apiClient';
import type { Metadata } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';

export type ActiveStageTab = 'preview' | 'spec' | 'insights' | 'data-backend' | 'code';

export interface ProjectInput {
  id: string;
  path?: string;
  directory?: string;
  label?: string;
}

export interface RequirementSessionInput {
  id: string;
  parentID?: string;
  parentId?: string;
  directory?: string | null;
  title?: string;
  agent?: string;
  metadata?: Metadata;
  time?: {
    created?: number;
    updated?: number;
    archived?: number;
  };
}

export interface GlobalChatNode {
  kind: 'global-chat';
  id: string;
  label: string;
  projectId: string;
  directory: string;
  sessionId: string | null;
  sessions: RequirementSessionInput[];
}

export interface NewRequirementActionNode {
  kind: 'new-requirement';
  projectId: string;
  directory: string;
}

export interface RequirementRowNode {
  kind: 'requirement';
  sliceId: string;
  title: string;
  requirement: string;
  track: TrackKind;
  scope: ScopeKind;
  status: RequirementStatus;
  lifecycle: string;
  projectId: string;
  projectDirectory: string;
  worktreeDir: string;
  branch: string;
  sessionId: string | null;
  prototypeReady?: boolean;
  previewReady: boolean;
  previewDirty: boolean;
  fastVerifyPassed: boolean;
  deliveryGate?: 'ready'|'approval'|'blocked'|null;
  primaryCta?: string | null;
  deepAcceptancePassed: boolean;
  startedAt: string | null;
  terminalAt: string | null;
  archived: boolean;
}

export interface ProjectRequirementGroup {
  projectId: string;
  projectName: string;
  directory: string;
  globalChat: GlobalChatNode;
  newRequirementAction: NewRequirementActionNode;
  activeRequirements: RequirementRowNode[];
  archivedRequirements: RequirementRowNode[];
}

export type FdaTreesLookup =
  | ReadonlyMap<string, ProjectRequirementTreeV1>
  | { [projectDir: string]: ProjectRequirementTreeV1 };

const EXTERNAL_WORKTREE_PATTERN = /(?:^|\/)\.worktrees\/([^/]+)\/([^/]+)(?:\/|$)/;
const OPENCHAMBER_WORKTREE_PATTERN = /(?:^|\/)\.openchamber\/worktrees\/([^/]+)(?:\/|$)/;
const FDA_WORKTREE_PATTERN = /(?:^|\/)fda\/worktrees\/([^/]+)\/([^/]+)(?:\/|$)/;

const FDA_SPECIALIST_AGENT_PREFIXES = ['fda-v1-', 'fda-task-runner'] as const;
const SPECIALIST_METADATA_KEYS = [
  'fda_role',
  'fdaRole',
  'fda_subagent',
  'fdaSubagent',
  'subagent',
  'parentSessionId',
  'parent_session_id',
] as const;

export function normalizeStudioDirectory(rawPath: string | null | undefined): string {
  if (!rawPath) return '';
  return normalizePath(rawPath) ?? '';
}

function pathBasename(dirPath: string): string {
  const normalized = normalizeStudioDirectory(dirPath);
  if (!normalized || normalized === '/') return normalized || 'project';
  const segments = normalized.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? normalized;
}

function pathDirname(dirPath: string): string {
  const normalized = normalizeStudioDirectory(dirPath);
  const idx = normalized.lastIndexOf('/');
  if (idx <= 0) return idx === 0 ? '/' : '';
  return normalized.slice(0, idx);
}

export function isExternalWorktreePath(
  dirPath: string,
  knownWorktreeDirs?: ReadonlySet<string>,
  knownBuckets?: readonly string[],
): boolean {
  const normalized = normalizeStudioDirectory(dirPath);
  if (!normalized) return false;
  if (knownWorktreeDirs?.has(normalized)) return true;
  if (knownBuckets) {
    for (const bucket of knownBuckets) {
      if (bucket && (normalized === bucket || normalized.startsWith(`${bucket}/`))) {
        return true;
      }
    }
  }
  return (
    EXTERNAL_WORKTREE_PATTERN.test(normalized) ||
    OPENCHAMBER_WORKTREE_PATTERN.test(normalized) ||
    FDA_WORKTREE_PATTERN.test(normalized)
  );
}

export function isHiddenChildOrSpecialistSession(session: RequirementSessionInput): boolean {
  if (Boolean(session.parentID) || Boolean(session.parentId)) {
    return true;
  }
  const agent = session.agent?.trim().toLowerCase() ?? '';
  if (agent && FDA_SPECIALIST_AGENT_PREFIXES.some((prefix) => agent.startsWith(prefix))) {
    return true;
  }
  const meta = session.metadata;
  if (meta) {
    for (const key of SPECIALIST_METADATA_KEYS) {
      const value = meta[key];
      if (value !== undefined && value !== null && value !== false && value !== '') {
        return true;
      }
    }
  }
  return false;
}

function parseExternalWorktreeBinding(
  worktreePath: string,
): { sutParent: string; sutName: string; sliceId: string } | null {
  const normalized = normalizeStudioDirectory(worktreePath);
  if (!normalized) return null;
  const marker = '/.worktrees/';
  const markerIdx = normalized.lastIndexOf(marker);
  if (markerIdx < 0) return null;
  const sutParent = normalized.slice(0, markerIdx);
  const rest = normalized.slice(markerIdx + marker.length);
  const segments = rest.split('/').filter(Boolean);
  if (segments.length < 2) return null;
  return {
    sutParent,
    sutName: segments[0],
    sliceId: segments[1],
  };
}

function toNormalizedFdaTreesMap(
  lookup?: FdaTreesLookup,
): Map<string, ProjectRequirementTreeV1> {
  const map = new Map<string, ProjectRequirementTreeV1>();
  if (!lookup) return map;
  const entries = lookup instanceof Map ? Array.from(lookup.entries()) : Object.entries(lookup);
  for (const [rawKey, tree] of entries) {
    const key = normalizeStudioDirectory(tree.project_dir || rawKey);
    if (key) map.set(key, tree);
  }
  return map;
}

function sessionSortTime(session: RequirementSessionInput): number {
  return session.time?.updated ?? session.time?.created ?? 0;
}

function pickPrimarySessionId(
  sessions: readonly RequirementSessionInput[],
  preferredSessionId: string | null | undefined,
  hiddenSessionIds: ReadonlySet<string>,
): string | null {
  if (preferredSessionId && !hiddenSessionIds.has(preferredSessionId)) {
    return preferredSessionId;
  }
  const active = sessions.find((s) => !s.time?.archived);
  return active?.id ?? sessions[0]?.id ?? null;
}

export function mapSliceToRequirementNode(
  slice: RequirementSliceItemV1,
  projectId: string,
  projectDir: string,
  sessionsByDir: ReadonlyMap<string, RequirementSessionInput[]>,
  hiddenSessionIds: ReadonlySet<string>,
): RequirementRowNode {
  const wtDir = normalizeStudioDirectory(slice.worktree_dir);
  const matchedSessions = wtDir ? (sessionsByDir.get(wtDir) ?? []) : [];
  const sessionId = pickPrimarySessionId(matchedSessions, slice.main_session_id, hiddenSessionIds);
  return {
    kind: 'requirement',
    sliceId: slice.slice_id,
    title: slice.title || slice.slice_id,
    requirement: slice.requirement,
    track: slice.track,
    scope: slice.scope,
    status: slice.status,
    lifecycle: slice.lifecycle,
    projectId,
    projectDirectory: projectDir,
    worktreeDir: wtDir || slice.worktree_dir,
    branch: slice.branch,
    sessionId,
    prototypeReady: slice.prototype_ready ?? false,
    previewReady: slice.preview_ready,
    previewDirty: slice.preview_dirty,
    fastVerifyPassed: slice.fast_verify_passed,
    deliveryGate: slice.delivery_gate,
    primaryCta: slice.primary_cta ?? null,
    deepAcceptancePassed: slice.deep_acceptance_passed,
    startedAt: slice.started_at ?? null,
    terminalAt: slice.terminal_at ?? null,
    archived: slice.archived,
  };
}

const EMPTY_SESSION_LOOKUP: ReadonlyMap<string, RequirementSessionInput[]> = new Map();
const EMPTY_HIDDEN_SESSION_IDS: ReadonlySet<string> = new Set();

export function findRequirementNode(
  requirementsByProject: Record<string, ProjectRequirementTreeV1>,
  activeSliceId: string | null,
  activeTargetDir: string | null,
): RequirementRowNode | null {
  if (!activeSliceId) return null;
  const normTarget = normalizeStudioDirectory(activeTargetDir);
  for (const tree of Object.values(requirementsByProject)) {
    for (const item of [...tree.active, ...tree.archived]) {
      if (item.slice_id !== activeSliceId) continue;
      if (!normTarget || normalizeStudioDirectory(item.worktree_dir) === normTarget) {
        return mapSliceToRequirementNode(
          item,
          '',
          tree.project_dir,
          EMPTY_SESSION_LOOKUP,
          EMPTY_HIDDEN_SESSION_IDS,
        );
      }
    }
  }
  return null;
}

export function buildProjectRequirementTree(
  projects: readonly ProjectInput[],
  sessions: readonly RequirementSessionInput[],
  fdaTreesByProject?: FdaTreesLookup,
): ProjectRequirementGroup[] {
  const treesByDir = toNormalizedFdaTreesMap(fdaTreesByProject);
  const knownWorktreeDirs = new Set<string>();
  const knownBuckets: string[] = [];

  for (const [rawProjDir, tree] of treesByDir.entries()) {
    const projDir = normalizeStudioDirectory(tree.project_dir || rawProjDir);
    const bucket = normalizeStudioDirectory(tree.worktrees_bucket);
    if (bucket && bucket !== projDir) knownBuckets.push(bucket);
    for (const item of [...tree.active, ...tree.archived]) {
      const wtDir = normalizeStudioDirectory(item.worktree_dir);
      if (wtDir && wtDir !== projDir) knownWorktreeDirs.add(wtDir);
    }
  }

  const hiddenSessionIds = new Set<string>();
  const visibleSessions: RequirementSessionInput[] = [];
  for (const session of sessions) {
    if (isHiddenChildOrSpecialistSession(session)) {
      hiddenSessionIds.add(session.id);
    } else {
      visibleSessions.push(session);
    }
  }

  const sessionsByDir = new Map<string, RequirementSessionInput[]>();
  for (const session of visibleSessions) {
    const dir = normalizeStudioDirectory(session.directory);
    if (!dir) continue;
    const list = sessionsByDir.get(dir);
    if (list) list.push(session);
    else sessionsByDir.set(dir, [session]);
  }
  for (const list of sessionsByDir.values()) {
    list.sort((left, right) => sessionSortTime(right) - sessionSortTime(left));
  }

  const seenProjectDirs = new Set<string>();
  const rootProjects: Array<{ id: string; dir: string; name: string }> = [];
  for (const project of projects) {
    const dir = normalizeStudioDirectory(project.path ?? project.directory);
    if (!dir || seenProjectDirs.has(dir)) continue;
    if (isExternalWorktreePath(dir, knownWorktreeDirs, knownBuckets)) continue;
    seenProjectDirs.add(dir);
    rootProjects.push({
      id: project.id,
      dir,
      name: project.label?.trim() || pathBasename(dir),
    });
  }

  const projectByDir = new Map(rootProjects.map((proj) => [proj.dir, proj]));
  const unlinkedWorktreeSlicesByProject = new Map<string, RequirementRowNode[]>();

  for (const [dir, dirSessions] of sessionsByDir.entries()) {
    if (knownWorktreeDirs.has(dir) || projectByDir.has(dir)) continue;
    let ownerProject: { id: string; dir: string; name: string } | undefined;
    let fallbackSliceId = '';
    for (const [projDir, tree] of treesByDir.entries()) {
      const bucket = normalizeStudioDirectory(tree.worktrees_bucket);
      if (bucket && dir.startsWith(`${bucket}/`)) {
        ownerProject = projectByDir.get(projDir);
        fallbackSliceId = dir.slice(bucket.length + 1).split('/')[0] ?? '';
        break;
      }
    }
    if (!ownerProject) {
      const binding = parseExternalWorktreeBinding(dir);
      if (binding) {
        const candidateDir =
          binding.sutParent === '/'
            ? `/${binding.sutName}`
            : binding.sutParent
              ? `${binding.sutParent}/${binding.sutName}`
              : binding.sutName;
        const matched = projectByDir.get(normalizeStudioDirectory(candidateDir));
        if (matched && pathDirname(matched.dir) === binding.sutParent) {
          ownerProject = matched;
          fallbackSliceId = binding.sliceId;
        }
      }
    }
    if (!ownerProject || !fallbackSliceId) continue;

    const primarySession = dirSessions.find((s) => !s.time?.archived) ?? dirSessions[0];
    if (!primarySession) continue;
    const synthNode: RequirementRowNode = {
      kind: 'requirement',
      sliceId: fallbackSliceId,
      title: primarySession.title?.trim() || fallbackSliceId,
      requirement: primarySession.title?.trim() || '',
      track: 'feature',
      scope: 'fullstack',
      status: 'clarifying',
      lifecycle: 'clarifying',
      projectId: ownerProject.id,
      projectDirectory: ownerProject.dir,
      worktreeDir: dir,
      branch: `slice/${fallbackSliceId}`,
      sessionId: primarySession.id,
      previewReady: false,
      previewDirty: false,
      fastVerifyPassed: false,
      deepAcceptancePassed: false,
      startedAt: null,
      terminalAt: null,
      archived: false,
    };
    const existing = unlinkedWorktreeSlicesByProject.get(ownerProject.dir);
    if (existing) existing.push(synthNode);
    else unlinkedWorktreeSlicesByProject.set(ownerProject.dir, [synthNode]);
  }

  return rootProjects.map((project) => {
    const fdaTree = treesByDir.get(project.dir);
    const activeFromFda = (fdaTree?.active ?? []).map((slice) =>
      mapSliceToRequirementNode(slice, project.id, project.dir, sessionsByDir, hiddenSessionIds),
    );
    const archivedRequirements = (fdaTree?.archived ?? []).map((slice) =>
      mapSliceToRequirementNode(slice, project.id, project.dir, sessionsByDir, hiddenSessionIds),
    );

    const knownSliceIds = new Set<string>([
      ...activeFromFda.map((r) => r.sliceId),
      ...archivedRequirements.map((r) => r.sliceId),
    ]);
    const extraSlices = (unlinkedWorktreeSlicesByProject.get(project.dir) ?? []).filter(
      (node) => !knownSliceIds.has(node.sliceId),
    );
    const activeRequirements = [...activeFromFda, ...extraSlices];

    const linkedSliceSessionIds = new Set<string>(
      [...activeRequirements, ...archivedRequirements]
        .map((r) => r.sessionId)
        .filter((id): id is string => Boolean(id)),
    );
    const globalSessions = (sessionsByDir.get(project.dir) ?? []).filter(
      (session) => !linkedSliceSessionIds.has(session.id),
    );

    return {
      projectId: project.id,
      projectName: fdaTree?.project_name?.trim() || project.name,
      directory: project.dir,
      globalChat: {
        kind: 'global-chat',
        id: `global:${project.id}`,
        label: '全局对话（快速微调）',
        projectId: project.id,
        directory: project.dir,
        sessionId: pickPrimarySessionId(globalSessions, null, hiddenSessionIds),
        sessions: globalSessions,
      },
      newRequirementAction: {
        kind: 'new-requirement',
        projectId: project.id,
        directory: project.dir,
      },
      activeRequirements,
      archivedRequirements,
    };
  });
}

export function filterProjectRequirementTree(
  groups: readonly ProjectRequirementGroup[],
  rawQuery: string,
): ProjectRequirementGroup[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [...groups];

  const filtered: ProjectRequirementGroup[] = [];
  for (const group of groups) {
    const projectMatches =
      group.projectName.toLowerCase().includes(query) ||
      group.directory.toLowerCase().includes(query);
    if (projectMatches) {
      filtered.push(group);
      continue;
    }
    const matchesItem = (item: RequirementRowNode) =>
      item.title.toLowerCase().includes(query) ||
      item.sliceId.toLowerCase().includes(query) ||
      item.requirement.toLowerCase().includes(query);
    const activeRequirements = group.activeRequirements.filter(matchesItem);
    const archivedRequirements = group.archivedRequirements.filter(matchesItem);
    const globalMatches = group.globalChat.label.toLowerCase().includes(query);
    if (activeRequirements.length > 0 || archivedRequirements.length > 0 || globalMatches) {
      filtered.push({
        ...group,
        activeRequirements,
        archivedRequirements,
      });
    }
  }
  return filtered;
}
