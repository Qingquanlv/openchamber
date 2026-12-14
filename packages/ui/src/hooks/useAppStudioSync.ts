import React from 'react';
import {
  buildProjectRequirementTree,
  isExternalWorktreePath,
  normalizeStudioDirectory,
  resolveEffectiveWorkspaceLayoutMode,
  type ProjectRequirementGroup,
  type WorkspaceLayoutMode,
} from '@/components/app-studio/sidebar/projectRequirementModel';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { ProjectEntry } from '@/lib/api/types';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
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
  layoutMode: WorkspaceLayoutMode;
  isAppStudioMode: boolean;
}

export function useActiveProjectLayoutMode(): ActiveProjectLayoutState {
  const activeProject = useResolvedActiveProject();
  const projectId = activeProject?.id ?? null;
  const override = useAppStudioStore((state) =>
    projectId ? state.layoutModeByProject[projectId] : undefined,
  );
  const signals = useAppStudioStore((state) =>
    projectId ? state.detectedSignalsByProject[projectId] : undefined,
  );

  const layoutMode: WorkspaceLayoutMode = projectId
    ? resolveEffectiveWorkspaceLayoutMode(projectId, signals, override ? { [projectId]: override } : {})
    : 'standard-ide';

  return {
    activeProject,
    layoutMode,
    isAppStudioMode: Boolean(projectId && layoutMode === 'app-studio'),
  };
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

export function useAppStudioSync(options?: { enabled?: boolean }): void {
  const enabled = options?.enabled ?? true;
  const projects = useProjectsStore((state) => state.projects);
  const activeProject = useResolvedActiveProject();
  const { isAppStudioMode } = useActiveProjectLayoutMode();
  const groups = useProjectRequirementGroups();
  const runtimeApis = React.useContext(RuntimeAPIContext);
  const files = runtimeApis?.files;
  const probeProjectLayoutSignals = useAppStudioStore((state) => state.probeProjectLayoutSignals);
  const loadProjectRequirements = useAppStudioStore((state) => state.loadProjectRequirements);
  const warmupProjectSilent = useAppStudioStore((state) => state.warmupProjectSilent);
  const syncScopeFromDirectory = useAppStudioStore((state) => state.syncScopeFromDirectory);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const newSessionDraftOpen = useSessionUIStore((state) => Boolean(state.newSessionDraft?.open));
  const newSessionDraftDir = useSessionUIStore((state) => state.newSessionDraft?.directoryOverride ?? null);
  const currentDirectory = useDirectoryStore((state) => state.currentDirectory);
  const currentSessionDir = useGlobalSessionsStore((state) => {
    if (!currentSessionId) return null;
    return state.entityById.get(currentSessionId)?.directory ?? null;
  });

  React.useEffect(() => {
    if (!enabled) return;
    const listDirectory = files?.listDirectory
      ? (dirPath: string) => files.listDirectory(dirPath)
      : undefined;

    for (const project of projects) {
      const normalized = normalizeStudioDirectory(project.path);
      if (!normalized || isExternalWorktreePath(normalized)) continue;
      void probeProjectLayoutSignals(project.id, normalized, listDirectory);
      void loadProjectRequirements(normalized);
    }
  }, [enabled, files, loadProjectRequirements, probeProjectLayoutSignals, projects]);

  React.useEffect(() => {
    if (!enabled || !isAppStudioMode || !activeProject) return;
    const normalized = normalizeStudioDirectory(activeProject.path);
    if (!normalized || isExternalWorktreePath(normalized)) return;
    void warmupProjectSilent(normalized);
  }, [activeProject, enabled, isAppStudioMode, warmupProjectSilent]);

  React.useEffect(() => {
    if (!enabled || !isAppStudioMode) return;
    const targetDir = newSessionDraftOpen
      ? newSessionDraftDir || currentDirectory
      : currentSessionDir || currentDirectory;
    syncScopeFromDirectory(targetDir, groups);
  }, [
    currentDirectory,
    currentSessionDir,
    enabled,
    groups,
    isAppStudioMode,
    newSessionDraftDir,
    newSessionDraftOpen,
    syncScopeFromDirectory,
  ]);
}
