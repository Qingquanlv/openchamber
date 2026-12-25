import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { create } from 'zustand';
import type { InsightsSectionId } from '@/components/app-studio/insights/insightsModel';
import { devtools, persist } from 'zustand/middleware';
import { z } from 'zod';
import {
  appStudioApi,
  type ProjectRequirementTreeV1,
  type RequirementStatus,
} from '@/lib/app-studio/apiClient';
import {
  normalizeStudioDirectory,
  resolveEffectiveWorkspaceLayoutMode,
  type ActiveStageTab,
  type ProjectLayoutSignals,
  type ProjectRequirementGroup,
  type RequirementRowNode,
  type WorkspaceLayoutMode,
} from '@/components/app-studio/sidebar/projectRequirementModel';
import { opencodeClient } from '@/lib/opencode/client';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { createDeferredSafeJSONStorage } from '@/stores/utils/safeStorage';
import { useSessionUIStore } from '@/sync/session-ui-store';

function parseStageTab(value: unknown, fallback: ActiveStageTab): ActiveStageTab {
  switch (value) {
    case 'spec':
    case 'preview':
    case 'insights':
    case 'data-backend':
    case 'code':
      return value;
    default:
      return fallback;
  }
}

interface DirectoryProbeEntry {
  name: string;
  isDirectory?: boolean;
  isFile?: boolean;
}

interface DirectoryProbeResult {
  entries: DirectoryProbeEntry[];
}

type DirectoryProbeFn = (path: string) => Promise<DirectoryProbeResult>;

interface AppStudioState {
  layoutModeByProject: { [projectId: string]: WorkspaceLayoutMode };
  detectedSignalsByProject: { [projectId: string]: ProjectLayoutSignals };
  activeStageTab: ActiveStageTab;
  activeInsightsSection: InsightsSectionId;
  activeProjectId: string | null;
  activeTargetDirectory: string | null;
  activeSliceId: string | null;
  activeRequirementTitle: string | null;
  activeRequirementStatus: RequirementStatus | null;
  activeChatScopeKind: 'global-chat' | 'requirement' | null;
  previewPath: string;
  previewPathByScope: { [scopeKey: string]: string };
  selectedRequirement: { projectId: string; sessionId: string; scope: string } | null;
  requirementsByProject: { [projectDir: string]: ProjectRequirementTreeV1 };
  requirementsLoadingByProject: { [projectDir: string]: boolean };
  requirementsErrorByProject: { [projectDir: string]: string | null };
  warmedProjectDirs: { [projectDir: string]: boolean };
  collapsedProjectIds: { [projectId: string]: boolean };
  archivedExpandedByProject: { [projectId: string]: boolean };
  newRequirementProjectDir: string | null;
  creatingRequirement: boolean;
  createRequirementError: string | null;

  getProjectLayoutMode: (projectId: string) => WorkspaceLayoutMode;
  setProjectLayoutMode: (projectId: string, mode: WorkspaceLayoutMode) => void;
  toggleProjectLayoutMode: (projectId: string) => void;
  setProjectLayoutSignals: (projectId: string, signals: ProjectLayoutSignals) => void;
  setActiveStageTab: (tab: ActiveStageTab) => void;
  setActiveInsightsSection: (section: InsightsSectionId) => void;
  setPreviewPath: (path: string) => void;
  probeProjectLayoutSignals: (
    projectId: string,
    projectDir: string,
    listDirectory?: DirectoryProbeFn,
  ) => Promise<ProjectLayoutSignals>;
  loadProjectRequirements: (
    projectDir: string,
    options?: { force?: boolean },
  ) => Promise<ProjectRequirementTreeV1 | null>;
  warmupProjectSilent: (projectDir: string) => Promise<void>;
  selectGlobalChat: (input: {
    projectId: string;
    projectDirectory: string;
    sessionId: string | null;
  }) => void;
  selectRequirement: (req: RequirementRowNode, options?: { initialPrompt?: string }) => void;
  syncScopeFromDirectory: (
    targetDir: string | null | undefined,
    groups: readonly ProjectRequirementGroup[],
    options?: { currentSessionId?: string | null },
  ) => void;
  createRequirementFromMessage: (input: {
    projectId: string;
    projectDirectory: string;
    firstMessage: string;
    selectOnCreate?: boolean;
  }) => Promise<RequirementRowNode | null>;
  toggleProjectCollapsed: (projectId: string) => void;
  toggleArchivedExpanded: (projectId: string) => void;
  setNewRequirementProjectDir: (
    projectDir: string | null,
    options?: { projectId?: string },
  ) => void;
  resetStudioStateForTests: () => void;
}

const fsListSchema = z.object({
  entries: z
    .array(
      z.object({
        name: z.string(),
        isDirectory: z.boolean().optional(),
        isFile: z.boolean().optional(),
      }),
    )
    .default([]),
});

const AUTO_REQUIREMENTS_TTL_MS = 15_000;
const inFlightRequirements = new Map<string, Promise<ProjectRequirementTreeV1 | null>>();
const lastLoadedRequirementsAt = new Map<string, number>();
const inFlightWarmups = new Map<string, Promise<void>>();
const inFlightProbes = new Map<string, Promise<ProjectLayoutSignals>>();

function scopeKeyFor(targetDirectory: string | null, sliceId: string | null): string {
  const normalizedDir = targetDirectory ? normalizeStudioDirectory(targetDirectory) || targetDirectory : '';
  if (sliceId) {
    return normalizedDir ? `${normalizedDir}::slice:${sliceId}` : `slice:${sliceId}`;
  }
  return normalizedDir ? `dir:${normalizedDir}` : 'global';
}

function normalizePreviewPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

async function defaultListDirectory(dirPath: string): Promise<DirectoryProbeResult> {
  const response = await runtimeFetch('/api/fs/list', {
    query: { path: dirPath },
  });
  if (!response.ok) {
    return { entries: [] };
  }
  return fsListSchema.parse(await response.json());
}

function registerFdaWorktreeInSessionUI(
  projectDir: string,
  worktreeDir: string,
  sliceId: string,
  branch: string,
  title?: string,
): void {
  const normProject = normalizeStudioDirectory(projectDir);
  const normWorktree = normalizeStudioDirectory(worktreeDir);
  if (!normProject || !normWorktree || normProject === normWorktree) return;
  useSessionUIStore.setState((state) => {
    const existingList = state.availableWorktreesByProject.get(normProject) ?? [];
    if (existingList.some((wt) => normalizeStudioDirectory(wt.path) === normWorktree)) {
      return state;
    }
    const nextByProject = new Map(state.availableWorktreesByProject);
    nextByProject.set(normProject, [
      ...existingList,
      {
        path: normWorktree,
        projectDirectory: normProject,
        branch: branch || `slice/${sliceId}`,
        label: title || sliceId,
        name: sliceId,
        worktreeStatus: 'ready',
      },
    ]);
    return { availableWorktreesByProject: nextByProject };
  });
}

function syncHostNavigation(
  projectId: string,
  projectDir: string,
  targetDir: string,
  sessionId: string | null,
  worktreeMeta?: { sliceId: string; branch: string; title?: string },
  draftOptions?: { title?: string; initialPrompt?: string },
): void {
  if (worktreeMeta && normalizeStudioDirectory(targetDir) !== normalizeStudioDirectory(projectDir)) {
    registerFdaWorktreeInSessionUI(
      projectDir,
      targetDir,
      worktreeMeta.sliceId,
      worktreeMeta.branch,
      worktreeMeta.title,
    );
  }
  useProjectsStore.getState().setActiveProjectIdOnly(projectId);
  opencodeClient.setDirectory(targetDir);
  useDirectoryStore.getState().setDirectory(targetDir, { showOverlay: false });
  useUIStore.getState().closeMainSurfaces();
  if (sessionId) {
    useSessionUIStore.getState().setCurrentSession(sessionId, targetDir);
  } else {
    useSessionUIStore.getState().openNewSessionDraft({
      selectedProjectId: projectId,
      directoryOverride: targetDir,
      preserveDirectoryOverride: true,
      target: 'project',
      title: draftOptions?.title,
      initialPrompt: draftOptions?.initialPrompt,
      beforeFirstPrompt: worktreeMeta ? async (createdId, directory) => {
        if (!directory || normalizeStudioDirectory(directory) !== normalizeStudioDirectory(targetDir)) {
          throw new Error('主会话目录与需求工作树不一致');
        }
        await appStudioApi.bindMainSession(projectDir, targetDir, worktreeMeta.sliceId, createdId);
      } : undefined,
    });
  }
}

export const useAppStudioStore = create<AppStudioState>()(
  devtools(
    persist(
      (set, get) => ({
        layoutModeByProject: {},
        detectedSignalsByProject: {},
        activeStageTab: 'preview',
        activeInsightsSection: 'workflow',
        activeProjectId: null,
        activeTargetDirectory: null,
        activeSliceId: null,
        activeRequirementTitle: null,
        activeRequirementStatus: null,
        activeChatScopeKind: null,
        selectedRequirement: null,
        previewPath: '/',
        previewPathByScope: {},
        requirementsByProject: {},
        requirementsLoadingByProject: {},
        requirementsErrorByProject: {},
        warmedProjectDirs: {},
        collapsedProjectIds: {},
        archivedExpandedByProject: {},
        newRequirementProjectDir: null,
        creatingRequirement: false,
        createRequirementError: null,

        getProjectLayoutMode: (projectId) => {
          const state = get();
          return resolveEffectiveWorkspaceLayoutMode(
            projectId,
            state.detectedSignalsByProject[projectId],
            state.layoutModeByProject,
          );
        },

        setProjectLayoutMode: (projectId, mode) => {
          if (!projectId) return;
          set((state) => ({
            layoutModeByProject: {
              ...state.layoutModeByProject,
              [projectId]: mode,
            },
          }));
        },

        toggleProjectLayoutMode: (projectId) => {
          if (!projectId) return;
          const current = get().getProjectLayoutMode(projectId);
          const next: WorkspaceLayoutMode = current === 'app-studio' ? 'standard-ide' : 'app-studio';
          get().setProjectLayoutMode(projectId, next);
        },

        setProjectLayoutSignals: (projectId, signals) => {
          if (!projectId) return;
          set((state) => {
            const prev = state.detectedSignalsByProject[projectId];
            const hasFdaMetadata =
              prev?.hasFdaMetadata === true || signals.hasFdaMetadata === true
                ? true
                : (signals.hasFdaMetadata ?? prev?.hasFdaMetadata);
            const next: ProjectLayoutSignals = {
              hasFrontendPackageJson: signals.hasFrontendPackageJson ?? prev?.hasFrontendPackageJson,
              hasPackageJson: signals.hasPackageJson ?? prev?.hasPackageJson,
              hasFdaMetadata,
            };
            if (
              prev &&
              prev.hasFrontendPackageJson === next.hasFrontendPackageJson &&
              prev.hasPackageJson === next.hasPackageJson &&
              prev.hasFdaMetadata === next.hasFdaMetadata
            ) {
              return state;
            }
            return {
              detectedSignalsByProject: {
                ...state.detectedSignalsByProject,
                [projectId]: next,
              },
            };
          });
        },

        setActiveStageTab: (tab) => {
          set({ activeStageTab: parseStageTab(tab, 'preview') });
        },

        setActiveInsightsSection: (section) => {
          set({ activeStageTab: 'insights', activeInsightsSection: section });
        },

        setPreviewPath: (path) => {
          const normalized = normalizePreviewPath(path);
          set((state) => {
            const key = scopeKeyFor(state.activeTargetDirectory, state.activeSliceId);
            return {
              previewPath: normalized,
              previewPathByScope: {
                ...state.previewPathByScope,
                [key]: normalized,
              },
            };
          });
        },

        probeProjectLayoutSignals: async (projectId, projectDir, listDirectory = defaultListDirectory) => {
          const dir = normalizeStudioDirectory(projectDir);
          if (!projectId || !dir) return {};
          const existing = get().detectedSignalsByProject[projectId];
          if (existing && existing.hasFrontendPackageJson !== undefined) return existing;

          const pending = inFlightProbes.get(projectId);
          if (pending) return pending;

          const task = (async (): Promise<ProjectLayoutSignals> => {
            try {
              const listing = await listDirectory(dir);
              const hasFdaFromFs = listing.entries.some(
                (entry) => entry.name === '.fda' && entry.isDirectory !== false,
              );
              const hasPackageJson = listing.entries.some(
                (entry) => entry.name === 'package.json' && entry.isFile !== false,
              );
              let hasFrontendPackageJson = false;
              const hasFrontendDir = listing.entries.some(
                (entry) => entry.name === 'frontend' && entry.isDirectory !== false,
              );
              if (hasFrontendDir) {
                try {
                  const feListing = await listDirectory(`${dir}/frontend`);
                  hasFrontendPackageJson = feListing.entries.some(
                    (entry) => entry.name === 'package.json' && entry.isFile !== false,
                  );
                } catch {
                  hasFrontendPackageJson = false;
                }
              }
              const prev = get().detectedSignalsByProject[projectId];
              const signals: ProjectLayoutSignals = {
                hasFdaMetadata: Boolean(prev?.hasFdaMetadata || hasFdaFromFs),
                hasPackageJson,
                hasFrontendPackageJson,
              };
              get().setProjectLayoutSignals(projectId, signals);
              return get().detectedSignalsByProject[projectId] ?? signals;
            } catch {
              const prev = get().detectedSignalsByProject[projectId];
              const fallback: ProjectLayoutSignals = {
                hasFdaMetadata: prev?.hasFdaMetadata ?? false,
                hasPackageJson: prev?.hasPackageJson ?? false,
                hasFrontendPackageJson: prev?.hasFrontendPackageJson ?? false,
              };
              get().setProjectLayoutSignals(projectId, fallback);
              return get().detectedSignalsByProject[projectId] ?? fallback;
            } finally {
              inFlightProbes.delete(projectId);
            }
          })();

          inFlightProbes.set(projectId, task);
          return task;
        },

        loadProjectRequirements: async (projectDir, options) => {
          const dir = normalizeStudioDirectory(projectDir);
          if (!dir) return null;
          if (!options?.force) {
            const pending = inFlightRequirements.get(dir);
            if (pending) return pending;
            const cachedTree = get().requirementsByProject[dir];
            const loadedAt = lastLoadedRequirementsAt.get(dir);
            if (cachedTree && loadedAt !== undefined && Date.now() - loadedAt < AUTO_REQUIREMENTS_TTL_MS) {
              return cachedTree;
            }
          }

          set((state) => ({
            requirementsLoadingByProject: { ...state.requirementsLoadingByProject, [dir]: true },
            requirementsErrorByProject: { ...state.requirementsErrorByProject, [dir]: null },
          }));

          const current = captureRuntimeInstance();
          const task = (async (): Promise<ProjectRequirementTreeV1 | null> => {
            try {
              const tree = await appStudioApi.getProjectRequirements(dir);
              if (!current()) return null;
              const normTreeDir = normalizeStudioDirectory(tree.project_dir) || dir;
              const now = Date.now();
              lastLoadedRequirementsAt.set(dir, now);
              lastLoadedRequirementsAt.set(normTreeDir, now);
              for (const slice of [...tree.active, ...tree.archived]) {
                registerFdaWorktreeInSessionUI(
                  normTreeDir,
                  slice.worktree_dir,
                  slice.slice_id,
                  slice.branch,
                  slice.title,
                );
              }
              set((state) => ({
                requirementsByProject: {
                  ...state.requirementsByProject,
                  [dir]: tree,
                  [normTreeDir]: tree,
                },
                requirementsLoadingByProject: { ...state.requirementsLoadingByProject, [dir]: false },
                requirementsErrorByProject: { ...state.requirementsErrorByProject, [dir]: null },
              }));
              if (tree.active.length > 0 || tree.archived.length > 0) {
                const matchedProject = useProjectsStore
                  .getState()
                  .projects.find((proj) => normalizeStudioDirectory(proj.path) === dir);
                if (matchedProject) {
                  get().setProjectLayoutSignals(matchedProject.id, { hasFdaMetadata: true });
                }
              }
              return tree;
            } catch (error) {
              if (!current()) return null;
              const msg = error instanceof Error ? error.message : String(error);
              set((state) => ({
                requirementsLoadingByProject: { ...state.requirementsLoadingByProject, [dir]: false },
                requirementsErrorByProject: { ...state.requirementsErrorByProject, [dir]: msg },
              }));
              return null;
            }
          })();

          const unsubscribe = subscribeRuntimeEndpointChanged(() => {
            if (!current() && inFlightRequirements.get(dir) === tracked) {
              inFlightRequirements.delete(dir);
              set((state) => ({ requirementsLoadingByProject: { ...state.requirementsLoadingByProject, [dir]: false } }));
            }
          });
          const tracked = task.finally(() => {
            unsubscribe();
            if (inFlightRequirements.get(dir) === tracked) {
              inFlightRequirements.delete(dir);
            }
          });
          inFlightRequirements.set(dir, tracked);
          return tracked;
        },

        warmupProjectSilent: async (projectDir) => {
          const dir = normalizeStudioDirectory(projectDir);
          if (!dir || get().warmedProjectDirs[dir]) return;
          const pending = inFlightWarmups.get(dir);
          if (pending) return pending;

          const task = (async () => {
            try {
              await appStudioApi.warmupProject(dir, { background: true });
            } catch {
              void 0;
            } finally {
              set((state) => ({
                warmedProjectDirs: { ...state.warmedProjectDirs, [dir]: true },
              }));
              inFlightWarmups.delete(dir);
            }
          })();

          inFlightWarmups.set(dir, task);
          return task;
        },

        selectGlobalChat: ({ projectId, projectDirectory, sessionId }) => {
          const dir = normalizeStudioDirectory(projectDirectory) || projectDirectory;
          const key = scopeKeyFor(dir, null);
          set((state) => ({
            activeProjectId: projectId,
            activeTargetDirectory: dir,
            activeSliceId: null,
            activeRequirementTitle: '全局对话（快速微调）',
            activeRequirementStatus: null,
            activeChatScopeKind: 'global-chat',
            selectedRequirement: null,
            previewPath: state.previewPathByScope[key] ?? '/',
          }));
          syncHostNavigation(projectId, dir, dir, sessionId);
        },

        selectRequirement: (req, options) => {
          const targetDir = normalizeStudioDirectory(req.worktreeDir) || req.worktreeDir;
          const key = scopeKeyFor(targetDir, req.sliceId);
          set((state) => ({
            activeProjectId: req.projectId,
            activeTargetDirectory: targetDir,
            activeSliceId: req.sliceId,
            activeRequirementTitle: req.title,
            activeRequirementStatus: req.status,
            activeChatScopeKind: 'requirement',
            selectedRequirement: req.sessionId ? { projectId: req.projectId, sessionId: req.sessionId, scope: key } : null,
            previewPath: state.previewPathByScope[key] ?? '/',
          }));
          syncHostNavigation(
            req.projectId,
            req.projectDirectory,
            targetDir,
            req.sessionId,
            { sliceId: req.sliceId, branch: req.branch, title: req.title },
            { title: req.title, initialPrompt: options?.initialPrompt },
          );
        },

        syncScopeFromDirectory: (targetDir, groups, options) => {
          const dir = normalizeStudioDirectory(targetDir);
          if (!dir) return;
          const current = get();
          const currentSessionId = options?.currentSessionId ?? null;

          const applyGlobalScope = (projectId: string | null, scopedDir: string) => {
            const nextTitle = projectId ? '全局对话（快速微调）' : null;
            if (
              current.activeChatScopeKind === 'global-chat' &&
              current.activeProjectId === projectId &&
              current.activeTargetDirectory === scopedDir &&
              current.activeSliceId === null &&
              current.activeRequirementTitle === nextTitle &&
              current.activeRequirementStatus === null
            ) {
              return;
            }
            const key = scopeKeyFor(scopedDir, null);
            set((state) => ({
              activeProjectId: projectId,
              activeTargetDirectory: scopedDir,
              activeSliceId: null,
              activeRequirementTitle: nextTitle,
              activeRequirementStatus: null,
              activeChatScopeKind: 'global-chat',
              previewPath: state.previewPathByScope[key] ?? '/',
            }));
          };

          const applyRequirementScope = (req: RequirementRowNode, scopedDir: string) => {
            if (
              current.activeChatScopeKind === 'requirement' &&
              current.activeProjectId === req.projectId &&
              current.activeSliceId === req.sliceId &&
              current.activeTargetDirectory === scopedDir &&
              current.activeRequirementStatus === req.status &&
              current.activeRequirementTitle === req.title
            ) {
              return;
            }
            const key = scopeKeyFor(scopedDir, req.sliceId);
            set((state) => ({
              activeProjectId: req.projectId,
              activeTargetDirectory: scopedDir,
              activeSliceId: req.sliceId,
              activeRequirementTitle: req.title,
              activeRequirementStatus: req.status,
              activeChatScopeKind: 'requirement',
              previewPath: state.previewPathByScope[key] ?? '/',
            }));
          };

          // A single conversation can drive several FDA worktrees. Its original directory
          // does not identify which requirement the user selected in App Studio.
          const selection = current.selectedRequirement;
          if (selection && currentSessionId === selection.sessionId) {
            const group = groups.find((item) => item.projectId === selection.projectId);
            const selected = group && [...group.activeRequirements, ...group.archivedRequirements].find((item) =>
              item.sessionId === currentSessionId && scopeKeyFor(item.worktreeDir, item.sliceId) === selection.scope,
            );
            if (selected) {
              applyRequirementScope(selected, normalizeStudioDirectory(selected.worktreeDir));
              return;
            }
          }

          for (const group of groups) {
            const groupDir = normalizeStudioDirectory(group.directory);
            const matchingReqs = [
              ...group.activeRequirements,
              ...group.archivedRequirements,
            ].filter((item) => normalizeStudioDirectory(item.worktreeDir) === dir);

            if (groupDir === dir) {
              if (currentSessionId) {
                const sessionMatchedReq = matchingReqs.find(
                  (item) =>
                    item.sessionId === currentSessionId &&
                    !group.globalChat.sessions.some((s) => s.id === currentSessionId),
                );
                if (sessionMatchedReq) {
                  applyRequirementScope(sessionMatchedReq, dir);
                  return;
                }
              }
              if (
                current.activeChatScopeKind === 'requirement' &&
                current.activeProjectId === group.projectId &&
                current.activeSliceId
              ) {
                const preservedReq = matchingReqs.find(
                  (item) => item.sliceId === current.activeSliceId,
                );
                if (preservedReq) {
                  applyRequirementScope(preservedReq, dir);
                  return;
                }
              }
              applyGlobalScope(group.projectId, dir);
              return;
            }

            if (matchingReqs.length > 0) {
              const preferred =
                (current.activeSliceId
                  ? matchingReqs.find((item) => item.sliceId === current.activeSliceId)
                  : undefined) ?? matchingReqs[0];
              applyRequirementScope(preferred, dir);
              return;
            }
          }

          if (
            current.activeChatScopeKind === 'requirement' &&
            current.activeTargetDirectory === dir &&
            Boolean(current.activeSliceId)
          ) {
            return;
          }
          applyGlobalScope(null, dir);
        },

        createRequirementFromMessage: async ({ projectId, projectDirectory, firstMessage, selectOnCreate = true }) => {
          const dir = normalizeStudioDirectory(projectDirectory) || projectDirectory;
          const trimmed = firstMessage.trim();
          if (!dir || !trimmed) return null;

          set({ creatingRequirement: true, createRequirementError: null });
          try {
            const intake = await appStudioApi.intakeSlice({
              projectDir: dir,
              firstMessage: trimmed,
            });
            await get().loadProjectRequirements(dir, { force: true });
            const wtDir = normalizeStudioDirectory(intake.worktree_dir) || intake.worktree_dir;
            const node: RequirementRowNode = {
              kind: 'requirement',
              sliceId: intake.slice_id,
              title: intake.title,
              requirement: trimmed,
              track: intake.track,
              scope: intake.scope,
              status: 'clarifying',
              lifecycle: 'clarifying',
              projectId,
              projectDirectory: dir,
              worktreeDir: wtDir,
              branch: `slice/${intake.slice_id}`,
              sessionId: null,
              previewReady: false,
              previewDirty: false,
              fastVerifyPassed: false,
              deepAcceptancePassed: false,
              startedAt: null,
              terminalAt: null,
              archived: false,
            };
            get().setProjectLayoutSignals(projectId, { hasFdaMetadata: true });
            set({ creatingRequirement: false, newRequirementProjectDir: null });
            if (selectOnCreate) get().selectRequirement(node, { initialPrompt: trimmed });
            return node;
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            set({ creatingRequirement: false, createRequirementError: msg });
            return null;
          }
        },

        toggleProjectCollapsed: (projectId) => {
          set((state) => ({
            collapsedProjectIds: {
              ...state.collapsedProjectIds,
              [projectId]: !state.collapsedProjectIds[projectId],
            },
          }));
        },

        toggleArchivedExpanded: (projectId) => {
          set((state) => ({
            archivedExpandedByProject: {
              ...state.archivedExpandedByProject,
              [projectId]: !state.archivedExpandedByProject[projectId],
            },
          }));
        },

        setNewRequirementProjectDir: (projectDir, options) => {
          const normalized = projectDir ? normalizeStudioDirectory(projectDir) || projectDir : null;
          set((state) => {
            if (!normalized) {
              return { newRequirementProjectDir: null, createRequirementError: null };
            }
            const nextCollapsed = { ...state.collapsedProjectIds };
            if (options?.projectId) {
              delete nextCollapsed[options.projectId];
            }
            for (const proj of useProjectsStore.getState().projects) {
              if (normalizeStudioDirectory(proj.path) === normalized) {
                delete nextCollapsed[proj.id];
              }
            }
            return {
              newRequirementProjectDir: normalized,
              createRequirementError: null,
              collapsedProjectIds: nextCollapsed,
            };
          });
        },

        resetStudioStateForTests: () => {
          inFlightRequirements.clear();
          lastLoadedRequirementsAt.clear();
          inFlightWarmups.clear();
          inFlightProbes.clear();
          set({
            layoutModeByProject: {},
            detectedSignalsByProject: {},
            activeStageTab: 'preview',
            activeInsightsSection: 'workflow',
            activeProjectId: null,
            activeTargetDirectory: null,
            activeSliceId: null,
            activeRequirementTitle: null,
            activeRequirementStatus: null,
            activeChatScopeKind: null,
            selectedRequirement: null,
            previewPath: '/',
            previewPathByScope: {},
            requirementsByProject: {},
            requirementsLoadingByProject: {},
            requirementsErrorByProject: {},
            warmedProjectDirs: {},
            collapsedProjectIds: {},
            archivedExpandedByProject: {},
            newRequirementProjectDir: null,
            creatingRequirement: false,
            createRequirementError: null,
          });
        },
      }),
      {
        name: 'oc.appStudio.store.v1',
        storage: createDeferredSafeJSONStorage(),
        merge: (persistedState, currentState) => {
          if (!persistedState || typeof persistedState !== 'object') {
            return currentState;
          }
          const rawTab = 'activeStageTab' in persistedState ? persistedState.activeStageTab : undefined;
          return {
            ...currentState,
            ...persistedState,
            activeStageTab: rawTab === 'tests' ? 'insights' : parseStageTab(rawTab, currentState.activeStageTab),
            activeInsightsSection: rawTab === 'tests' ? 'tests' : currentState.activeInsightsSection,
          };
        },
        partialize: (state) => ({
          layoutModeByProject: state.layoutModeByProject,
          // Keep the stored destination compatible with sessions saved before tests moved into Insights.
          activeStageTab: state.activeStageTab === 'insights' && state.activeInsightsSection === 'tests'
            ? 'tests'
            : state.activeStageTab,
          previewPathByScope: state.previewPathByScope,
          selectedRequirement: state.selectedRequirement,
          collapsedProjectIds: state.collapsedProjectIds,
          archivedExpandedByProject: state.archivedExpandedByProject,
        }),
      },
    ),
    { name: 'app-studio-store' },
  ),
);
