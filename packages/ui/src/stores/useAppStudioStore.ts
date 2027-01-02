import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { create } from 'zustand';
import { findSelectedRequirement, normalizePreviewPath, scopeKeyFor, type StudioRequirementSelection } from './appStudioScope';
import { devtools, persist } from 'zustand/middleware';
import {
  appStudioApi,
  type ProjectRequirementTreeV1,
  type RequirementStatus,
  type TrackKind,
} from '@/lib/app-studio/apiClient';
import { classifyRequirement } from '@/lib/app-studio/requirementTrack';
import {
  normalizeStudioDirectory,
  type ActiveStageTab,
  type ProjectRequirementGroup,
  type RequirementRowNode,
} from '@/components/app-studio/sidebar/projectRequirementModel';
import type { InsightsSectionId } from '@/components/app-studio/insights/insightsModel';
import { opencodeClient } from '@/lib/opencode/client';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { createDeferredSafeJSONStorage } from '@/stores/utils/safeStorage';
import { useInputStore } from '@/sync/input-store';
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

interface AppStudioState {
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
  selectedRequirement: StudioRequirementSelection | null;
  requirementsByProject: { [projectDir: string]: ProjectRequirementTreeV1 };
  requirementsLoadingByProject: { [projectDir: string]: boolean };
  requirementsErrorByProject: { [projectDir: string]: string | null };
  warmedProjectDirs: { [projectDir: string]: boolean };
  collapsedProjectIds: { [projectId: string]: boolean };
  archivedExpandedByProject: { [projectId: string]: boolean };
  newRequirementProjectDir: string | null;
  creatingRequirement: boolean;
  createRequirementError: string | null;

  setActiveStageTab: (tab: ActiveStageTab) => void;
  setActiveInsightsSection: (section: InsightsSectionId) => void;
  setPreviewPath: (path: string) => void;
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
  selectRequirement: (
    req: RequirementRowNode,
    options?: { initialPrompt?: string; autoSubmitPrompt?: string },
  ) => void;
  syncScopeFromDirectory: (
    targetDir: string | null | undefined,
    groups: readonly ProjectRequirementGroup[],
    options?: { currentSessionId?: string | null },
  ) => void;
  createRequirementFromMessage: (input: {
    projectId: string;
    projectDirectory: string;
    firstMessage: string;
    track?: TrackKind;
    sourceSessionId?: string;
  }) => Promise<RequirementRowNode | null>;
  toggleProjectCollapsed: (projectId: string) => void;
  toggleArchivedExpanded: (projectId: string) => void;
  setNewRequirementProjectDir: (
    projectDir: string | null,
    options?: { projectId?: string },
  ) => void;
  resetStudioStateForTests: () => void;
}

const AUTO_REQUIREMENTS_TTL_MS = 15_000;
const inFlightRequirements = new Map<string, Promise<ProjectRequirementTreeV1 | null>>();
const lastLoadedRequirementsAt = new Map<string, number>();
const requirementsLoadGeneration = new Map<string, number>();
const inFlightWarmups = new Map<string, Promise<void>>();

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
  draftOptions?: { title?: string; initialPrompt?: string; autoSubmitPrompt?: string },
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
    const autoSubmitPrompt = draftOptions?.autoSubmitPrompt?.trim() || undefined;
    useSessionUIStore.getState().openNewSessionDraft({
      selectedProjectId: projectId,
      directoryOverride: targetDir,
      preserveDirectoryOverride: true,
      target: 'project',
      title: draftOptions?.title,
      initialPrompt: autoSubmitPrompt ? undefined : draftOptions?.initialPrompt,
      beforeFirstPrompt: worktreeMeta ? async (createdId, directory) => {
        if (!directory || normalizeStudioDirectory(directory) !== normalizeStudioDirectory(targetDir)) {
          throw new Error('主会话目录与需求工作树不一致');
        }
        await appStudioApi.bindMainSession(projectDir, targetDir, worktreeMeta.sliceId, createdId);
      } : undefined,
    });
    if (autoSubmitPrompt) {
      const draftId = useSessionUIStore.getState().newSessionDraft.draftId;
      useInputStore.getState().setPendingInputText(null);
      useInputStore.getState().requestDraftSubmit(draftId, autoSubmitPrompt);
    }
  }
}

export const useAppStudioStore = create<AppStudioState>()(
  devtools(
    persist(
      (set, get) => ({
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
          const generation = (requirementsLoadGeneration.get(dir) ?? 0) + 1;
          requirementsLoadGeneration.set(dir, generation);
          const isLatest = () => current() && requirementsLoadGeneration.get(dir) === generation;

          const task = (async (): Promise<ProjectRequirementTreeV1 | null> => {
            try {
              const tree = await appStudioApi.getProjectRequirements(dir);
              if (!isLatest()) return null;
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
              return tree;
            } catch (error) {
              if (!isLatest()) return null;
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

          const current = captureRuntimeInstance();
          const task = (async () => {
            try {
              await appStudioApi.warmupProject(dir, { background: true });
              if (!current()) return;
              set((state) => ({
                warmedProjectDirs: { ...state.warmedProjectDirs, [dir]: true },
              }));
            } catch {
              void 0;
            }
          })();

          const tracked = task.finally(() => {
            if (inFlightWarmups.get(dir) === tracked) {
              inFlightWarmups.delete(dir);
            }
          });
          inFlightWarmups.set(dir, tracked);
          return tracked;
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
            {
              title: req.title,
              initialPrompt: options?.initialPrompt,
              autoSubmitPrompt: options?.autoSubmitPrompt,
            },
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

          const selected = findSelectedRequirement(current.selectedRequirement, currentSessionId, groups);
          if (selected) {
            applyRequirementScope(selected, normalizeStudioDirectory(selected.worktreeDir));
            return;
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

        createRequirementFromMessage: async ({ projectId, projectDirectory, firstMessage, track, sourceSessionId }) => {
          const dir = normalizeStudioDirectory(projectDirectory) || projectDirectory;
          const trimmed = firstMessage.trim();
          if (!dir || !trimmed) return null;

          const current = captureRuntimeInstance();
          set({ creatingRequirement: true, createRequirementError: null });
          try {
            if (track === undefined) {
              const history = await get().loadProjectRequirements(dir);
              if (!current()) return null;
              if (!history) throw new Error(get().requirementsErrorByProject[dir] || '无法读取项目需求，请重试。');
              track = await classifyRequirement(dir, history, trimmed, sourceSessionId);
              if (!current()) return null;
            }
            const intake = await appStudioApi.intakeSlice({
              track,
              projectDir: dir,
              firstMessage: trimmed,
            });
            if (!current()) return null;
            const tree = await get().loadProjectRequirements(dir, { force: true });
            if (!current()) return null;
            const loadedSlice = tree?.active.find((item) => item.slice_id === intake.slice_id);
            const wtDir =
              normalizeStudioDirectory(loadedSlice?.worktree_dir || intake.worktree_dir) ||
              loadedSlice?.worktree_dir ||
              intake.worktree_dir;
            const node: RequirementRowNode = {
              kind: 'requirement',
              sliceId: intake.slice_id,
              title: loadedSlice?.title || intake.title,
              requirement: loadedSlice?.requirement || trimmed,
              track: loadedSlice?.track ?? intake.track,
              scope: loadedSlice?.scope ?? intake.scope,
              status: loadedSlice?.status ?? 'clarifying',
              lifecycle: loadedSlice?.lifecycle ?? 'clarifying',
              projectId,
              projectDirectory: dir,
              worktreeDir: wtDir,
              branch: loadedSlice?.branch || `slice/${intake.slice_id}`,
              sessionId: loadedSlice?.main_session_id ?? null,
              prototypeReady: loadedSlice?.prototype_ready ?? false,
              previewReady: loadedSlice?.preview_ready ?? false,
              previewDirty: loadedSlice?.preview_dirty ?? false,
              fastVerifyPassed: loadedSlice?.fast_verify_passed ?? false,
              deliveryGate: loadedSlice?.delivery_gate,
              primaryCta: loadedSlice?.primary_cta ?? null,
              deepAcceptancePassed: loadedSlice?.deep_acceptance_passed ?? false,
              startedAt: loadedSlice?.started_at ?? null,
              terminalAt: loadedSlice?.terminal_at ?? null,
              archived: loadedSlice?.archived ?? false,
            };
            set({ creatingRequirement: false, newRequirementProjectDir: null });
            get().selectRequirement(node, { autoSubmitPrompt: trimmed });
            return node;
          } catch (error) {
            if (!current()) return null;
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
          requirementsLoadGeneration.clear();
          inFlightWarmups.clear();
          set({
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
          const sanitized = { ...(persistedState as Record<string, unknown>) };
          delete sanitized.layoutModeByProject;
          delete sanitized.detectedSignalsByProject;
          const rawTab = 'activeStageTab' in sanitized ? sanitized.activeStageTab : undefined;
          return {
            ...currentState,
            ...sanitized,
            activeStageTab: rawTab === 'tests' ? 'insights' : parseStageTab(rawTab, currentState.activeStageTab),
            activeInsightsSection: rawTab === 'tests' ? 'tests' : currentState.activeInsightsSection,
          };
        },
        partialize: (state) => ({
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

subscribeRuntimeEndpointChanged(() => {
  lastLoadedRequirementsAt.clear();
  requirementsLoadGeneration.clear();
  inFlightWarmups.clear();
  useAppStudioStore.setState((state) => {
    const nextLoading: { [projectDir: string]: boolean } = {};
    const nextErrors: { [projectDir: string]: string | null } = {};
    for (const dir of Object.keys(state.requirementsLoadingByProject)) {
      nextLoading[dir] = false;
    }
    for (const dir of Object.keys(state.requirementsErrorByProject)) {
      nextErrors[dir] = null;
    }
    return {
      requirementsByProject: {},
      requirementsLoadingByProject: nextLoading,
      requirementsErrorByProject: nextErrors,
      warmedProjectDirs: {},
      creatingRequirement: false,
      createRequirementError: null,
    };
  });
});
