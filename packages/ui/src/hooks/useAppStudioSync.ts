import React from 'react';
import {
  buildProjectRequirementTree,
  isExternalWorktreePath,
  normalizeStudioDirectory,
  type ProjectRequirementGroup,
} from '@/components/app-studio/sidebar/projectRequirementModel';
import type { ProjectEntry } from '@/lib/api/types';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import {
  recoverHostedStudioMissingDirectory,
  relocateHostedStudioSessionIfDirectoryMissing,
} from '@/lib/app-studio/hostedStudioSessionRecovery';
import { isChatDirectoryPath } from '@/lib/chatDirectories';
import { probeFolder, useFolderGone } from '@/lib/locations/folderPresence';
import { normalizePath } from '@/lib/pathNormalization';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { scopeKeyFor } from '@/stores/appStudioScope';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { useSessionUIStore } from '@/sync/session-ui-store';

function useResolvedActiveProject(): ProjectEntry | null {
  const projects = useProjectsStore((state) => state.projects);
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);

  return React.useMemo(() => {
    const active = activeProjectId
      ? projects.find((project) => project.id === activeProjectId) ?? null
      : null;
    if (active && !isExternalWorktreePath(active.path)) {
      return active;
    }
    return projects.find((project) => !isExternalWorktreePath(project.path)) ?? active ?? projects[0] ?? null;
  }, [activeProjectId, projects]);
}

export interface ActiveProjectLayoutState {
  activeProject: ProjectEntry | null;
  isAppStudioMode: boolean;
}

export function useActiveProjectLayoutMode(): ActiveProjectLayoutState {
  const activeProject = useResolvedActiveProject();

  return {
    activeProject,
    isAppStudioMode: true,
  };
}

export function usePreviewScope() {
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const draft = useSessionUIStore((state) => Boolean(state.newSessionDraft?.open));
  const selection = useAppStudioStore((state) => state.selectedRequirement);
  const directory = useProjectsStore((state) => normalizeStudioDirectory(
    state.projects.find((project) => project.id === selection?.projectId)?.path,
  ));
  const status = useAppStudioStore((state) => {
    if (!state.activeChatScopeKind && !state.activeTargetDirectory) return 'pending';
    if (draft || !selection || !directory || (sessionId && selection.sessionId !== sessionId)) return 'ready';
    if (scopeKeyFor(state.activeTargetDirectory, state.activeSliceId) === selection.scope) return 'ready';
    const tree = state.requirementsByProject[directory];
    if (!tree) return state.requirementsErrorByProject[directory] ? 'failed' : 'pending';
    const waitingForSync = [...tree.active, ...tree.archived].some((item) =>
      item.main_session_id === selection.sessionId && scopeKeyFor(item.worktree_dir, item.slice_id) === selection.scope,
    );
    return waitingForSync ? 'pending' : 'ready';
  });
  const retry = () => {
    if (directory) void useAppStudioStore.getState().loadProjectRequirements(directory, { force: true });
  };
  return { status, retry };
}

export function useProjectRequirementGroups(): ProjectRequirementGroup[] {
  const projects = useProjectsStore((state) => state.projects);
  const activeSessions = useGlobalSessionsStore((state) => state.activeSessions);
  const archivedSessions = useGlobalSessionsStore((state) => state.archivedSessions);
  const requirementsByProject = useAppStudioStore((state) => state.requirementsByProject);

  const allSessions = React.useMemo(
    () => [...activeSessions, ...archivedSessions],
    [activeSessions, archivedSessions],
  );

  return React.useMemo(
    () => buildProjectRequirementTree(projects, allSessions, requirementsByProject),
    [allSessions, projects, requirementsByProject],
  );
}

export const AppStudioSyncHostContext = React.createContext(false);

export function useAppStudioSync(options?: { enabled?: boolean; hostManaged?: boolean }): void {
  const managedByHost = React.useContext(AppStudioSyncHostContext);
  const enabled = (options?.enabled ?? true) && (options?.hostManaged === true || !managedByHost);
  const { isHostedStudio } = useHostCapabilities();
  const projects = useProjectsStore((state) => state.projects);
  const activeProject = useResolvedActiveProject();
  const { isAppStudioMode } = useActiveProjectLayoutMode();
  const groups = useProjectRequirementGroups();
  const loadProjectRequirements = useAppStudioStore((state) => state.loadProjectRequirements);
  const warmupProjectSilent = useAppStudioStore((state) => state.warmupProjectSilent);
  const syncScopeFromDirectory = useAppStudioStore((state) => state.syncScopeFromDirectory);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const newSessionDraftOpen = useSessionUIStore((state) => Boolean(state.newSessionDraft?.open));
  const newSessionDraftDir = useSessionUIStore((state) => state.newSessionDraft?.directoryOverride ?? null);
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const currentSessionRecord = useGlobalSessionsStore((state) => (
    currentSessionId ? state.entityById.get(currentSessionId) ?? null : null
  ));
  const currentSessionDir = currentSessionRecord ? resolveGlobalSessionDirectory(currentSessionRecord) : null;
  const currentSessionOwnDir = currentSessionDir ?? currentSessionDirectory;
  const currentSessionFolderGone = useFolderGone(
    isHostedStudio && currentSessionId ? currentSessionOwnDir : null,
  );
  const currentSessionBusy = useGlobalSessionStatusStore((state) =>
    Boolean(currentSessionId && state.activeSessionIds.has(currentSessionId)),
  );
  const activeSessionStatusCount = useGlobalSessionStatusStore((state) => state.activeSessionIds.size);
  const wasCurrentSessionBusyRef = React.useRef(false);
  const failedHostedRelocationsRef = React.useRef<Set<string>>(new Set());

  const projectEntries = React.useMemo(() => {
    const seen = new Set<string>();
    const entries: Array<{ id: string; dir: string }> = [];
    for (const project of projects) {
      const normalized = normalizeStudioDirectory(project.path);
      if (!normalized || isExternalWorktreePath(normalized) || seen.has(normalized)) continue;
      seen.add(normalized);
      entries.push({ id: project.id, dir: normalized });
    }
    return entries;
  }, [projects]);

  const projectsSignature = React.useMemo(
    () => projectEntries.map((entry) => `${entry.id}:${entry.dir}`).join('\n'),
    [projectEntries],
  );
  const projectEntriesRef = React.useRef(projectEntries);
  projectEntriesRef.current = projectEntries;

  React.useEffect(() => {
    if (!enabled || !projectsSignature) return;

    for (const entry of projectEntriesRef.current) {
      void loadProjectRequirements(entry.dir);
    }
  }, [enabled, loadProjectRequirements, projectsSignature]);

  const activeProjectDir = normalizeStudioDirectory(activeProject?.path);
  React.useEffect(() => {
    if (!enabled || !isAppStudioMode || !activeProjectDir) return;
    if (isExternalWorktreePath(activeProjectDir)) return;
    void warmupProjectSilent(activeProjectDir);
  }, [activeProjectDir, enabled, isAppStudioMode, warmupProjectSilent]);

  React.useEffect(() => {
    if (!enabled || !isHostedStudio || !activeProjectDir || !currentDirectory) return;
    const normalizedCurrent = normalizePath(currentDirectory);
    if (!normalizedCurrent || normalizedCurrent === activeProjectDir || isChatDirectoryPath(normalizedCurrent)) return;
    void recoverHostedStudioMissingDirectory(normalizedCurrent, activeProjectDir);
  }, [
    activeProjectDir,
    currentDirectory,
    enabled,
    isHostedStudio,
  ]);

  const activeProjectRequirements = useAppStudioStore((state) => (
    activeProjectDir ? state.requirementsByProject[activeProjectDir] ?? null : null
  ));

  React.useEffect(() => {
    const wasBusy = wasCurrentSessionBusyRef.current;
    wasCurrentSessionBusyRef.current = currentSessionBusy;
    if (!enabled || !isHostedStudio || !activeProjectDir || !currentSessionId || !currentSessionOwnDir) return;
    if (currentSessionBusy) return;
    const normalizedOwnDir = normalizePath(currentSessionOwnDir);
    if (!normalizedOwnDir || normalizedOwnDir === activeProjectDir || isChatDirectoryPath(normalizedOwnDir)) return;
    const listedActive = activeProjectRequirements?.active.some(
      (item) => normalizePath(item.worktree_dir) === normalizedOwnDir,
    ) ?? false;
    if (wasBusy || (activeProjectRequirements !== null && !listedActive)) {
      void probeFolder(normalizedOwnDir);
    }
  }, [
    activeProjectDir,
    activeProjectRequirements,
    currentSessionBusy,
    currentSessionId,
    currentSessionOwnDir,
    enabled,
    isHostedStudio,
  ]);

  React.useEffect(() => {
    if (
      !enabled ||
      !isHostedStudio ||
      !activeProjectDir ||
      !currentSessionId ||
      !currentSessionRecord ||
      currentSessionRecord.parentID ||
      !currentSessionOwnDir ||
      !currentSessionFolderGone ||
      currentSessionBusy
    ) {
      return;
    }
    const normalizedOwnDir = normalizePath(currentSessionOwnDir);
    if (!normalizedOwnDir || normalizedOwnDir === activeProjectDir) return;
    const attemptKey = `${getRuntimeKey()}:${currentSessionId}:${normalizedOwnDir}`;
    if (failedHostedRelocationsRef.current.has(attemptKey)) return;
    let cancelled = false;
    void relocateHostedStudioSessionIfDirectoryMissing(currentSessionRecord, activeProjectDir).then((result) => {
      if (cancelled) return;
      if (result.outcome === 'failed') {
        failedHostedRelocationsRef.current.add(attemptKey);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeProjectDir,
    activeSessionStatusCount,
    currentSessionBusy,
    currentSessionFolderGone,
    currentSessionId,
    currentSessionOwnDir,
    currentSessionRecord,
    enabled,
    isHostedStudio,
  ]);

  React.useEffect(() => {
    if (!enabled || !isAppStudioMode) return;
    const targetDir = newSessionDraftOpen
      ? newSessionDraftDir || currentDirectory || activeProjectDir
      : currentSessionDirectory || currentSessionDir || currentDirectory || activeProjectDir;
    syncScopeFromDirectory(targetDir, groups, { currentSessionId: newSessionDraftOpen ? null : currentSessionId });
  }, [
    activeProjectDir,
    currentDirectory,
    currentSessionDir,
    currentSessionDirectory,
    currentSessionId,
    enabled,
    groups,
    isAppStudioMode,
    newSessionDraftDir,
    newSessionDraftOpen,
    syncScopeFromDirectory,
  ]);
}

export function usePreviewRequirementsSync(options: {
  enabled: boolean;
  workspaceKey: string;
  projectDir: string | null;
  previewReloadNonce: number;
  prototypeReady: boolean;
}): void {
  const { enabled, workspaceKey, projectDir, previewReloadNonce, prototypeReady } = options;
  const loadProjectRequirements = useAppStudioStore((state) => state.loadProjectRequirements);
  const lastHandledReloadNonceRef = React.useRef<{ workspaceKey: string; nonce: number }>({
    workspaceKey,
    nonce: previewReloadNonce,
  });

  React.useEffect(() => {
    if (lastHandledReloadNonceRef.current.workspaceKey !== workspaceKey) {
      lastHandledReloadNonceRef.current = { workspaceKey, nonce: previewReloadNonce };
      return;
    }
    if (!enabled || !projectDir || previewReloadNonce <= lastHandledReloadNonceRef.current.nonce) {
      return;
    }
    lastHandledReloadNonceRef.current = { workspaceKey, nonce: previewReloadNonce };
    void loadProjectRequirements(projectDir, { force: true });
  }, [enabled, loadProjectRequirements, previewReloadNonce, projectDir, workspaceKey]);

  React.useEffect(() => {
    if (!enabled || !projectDir || prototypeReady) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadProjectRequirements(projectDir, { force: true });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [enabled, loadProjectRequirements, projectDir, prototypeReady]);
}
