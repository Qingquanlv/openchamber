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
  const listDirectoryRef = React.useRef(files?.listDirectory);
  listDirectoryRef.current = files?.listDirectory;

  React.useEffect(() => {
    if (!enabled || !projectsSignature) return;
    const rawListDir = listDirectoryRef.current;
    const listDirectory = rawListDir ? (dirPath: string) => rawListDir(dirPath) : undefined;

    for (const entry of projectEntriesRef.current) {
      void probeProjectLayoutSignals(entry.id, entry.dir, listDirectory);
      void loadProjectRequirements(entry.dir);
    }
  }, [enabled, loadProjectRequirements, probeProjectLayoutSignals, projectsSignature]);

  const activeProjectDir = normalizeStudioDirectory(activeProject?.path);
  React.useEffect(() => {
    if (!enabled || !isAppStudioMode || !activeProjectDir) return;
    if (isExternalWorktreePath(activeProjectDir)) return;
    void warmupProjectSilent(activeProjectDir);
  }, [activeProjectDir, enabled, isAppStudioMode, warmupProjectSilent]);

  React.useEffect(() => {
    if (!enabled || !isAppStudioMode) return;
    const targetDir = newSessionDraftOpen
      ? newSessionDraftDir || currentDirectory
      : currentSessionDir || currentDirectory;
    syncScopeFromDirectory(targetDir, groups, { currentSessionId });
  }, [
    currentDirectory,
    currentSessionDir,
    currentSessionId,
    enabled,
    groups,
    isAppStudioMode,
    newSessionDraftDir,
    newSessionDraftOpen,
    syncScopeFromDirectory,
  ]);
}
