import React from 'react';
import { isExternalWorktreePath } from '@/components/app-studio/sidebar/projectRequirementModel';
import type { ProjectEntry } from '@/lib/api/types';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { probeFolder } from '@/lib/locations/folderPresence';
import type { Session } from '@/lib/opencode/model';
import { isOpencodeNotFound, opencodeClient } from '@/lib/opencode/client';
import { normalizePath } from '@/lib/pathNormalization';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { createSessionLineage } from '@/stores/sessionLineage';
import { areChildSessionsWindowed } from '@/stores/childSessionsWindow';
import {
  refreshGlobalSessionsForDirectories,
  resolveGlobalSessionDirectory,
  useGlobalSessionsStore,
} from '@/stores/useGlobalSessionsStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { readLastActiveSession } from '@/sync/last-session-cache';
import { isSessionDirectoryAdmitted } from '@/sync/session-admission-rule';
import { isSessionBusyNow, moveSessionToDirectory } from '@/sync/session-actions';
import { ensureLineageLoaded } from '@/sync/session-children-window';
import { useSessionUIStore, type SessionUIState } from '@/sync/session-ui-store';

export function resolveHostedStudioProjectRoot(
  projects: readonly ProjectEntry[],
  activeProjectId: string | null,
): string | null {
  const active = activeProjectId
    ? projects.find((project) => project.id === activeProjectId) ?? null
    : null;
  const candidate =
    (active && !isExternalWorktreePath(active.path) ? active : null) ??
    projects.find((project) => !isExternalWorktreePath(project.path)) ??
    active ??
    projects[0] ??
    null;
  return normalizePath(candidate?.path ?? null);
}

export type HostedStudioSessionRelocation =
  | { outcome: 'kept' }
  | { outcome: 'unknown' }
  | { outcome: 'busy' }
  | { outcome: 'moved'; directory: string }
  | { outcome: 'failed'; error: Error };

export type HostedStudioRelocationDeps = {
  getActiveSessions: () => readonly Session[];
  getDirectoryAvailability: (directory: string) => Promise<'available' | 'missing' | 'unknown'>;
  areChildrenWindowed: () => boolean;
  ensureLineageLoaded: (rootIds: Iterable<string>) => Promise<boolean>;
  isSessionBusy: (sessionId: string) => boolean;
  moveSession: (
    session: Session,
    sourceDirectory: string,
    destinationDirectory: string,
    isCurrent?: () => boolean,
  ) => Promise<string>;
  getCurrentDirectory: () => string;
  setCurrentDirectory: (directory: string) => void;
  refreshMovedDirectory: (directory: string) => Promise<void>;
  captureRuntime: () => () => boolean;
  getRuntimeKey: () => string;
};

const defaultDeps: HostedStudioRelocationDeps = {
  getActiveSessions: () => useGlobalSessionsStore.getState().activeSessions,
  getDirectoryAvailability: (directory) => opencodeClient.getDirectoryAvailability(directory),
  areChildrenWindowed: areChildSessionsWindowed,
  ensureLineageLoaded,
  isSessionBusy: isSessionBusyNow,
  moveSession: moveSessionToDirectory,
  getCurrentDirectory: () => useDirectoryStore.getState().currentDirectory,
  setCurrentDirectory: (directory) => {
    useDirectoryStore.getState().setDirectory(directory, { showOverlay: false });
  },
  refreshMovedDirectory: async (directory) => {
    try {
      await refreshGlobalSessionsForDirectories([directory]);
    } catch (error) {
      console.warn('[hosted-studio-recovery] Failed to refresh moved directory sessions:', error);
    }
  },
  captureRuntime: captureRuntimeInstance,
  getRuntimeKey,
};

const inFlightRelocations = new Map<string, Promise<HostedStudioSessionRelocation>>();
const inFlightDirectoryChecks = new Map<string, Promise<boolean>>();

const collectDescendantsInDirectory = (
  root: Session,
  sessions: readonly Session[],
  directory: string,
): Session[] =>
  createSessionLineage(sessions)
    .descendantsOf(root.id, 'active')
    .filter((descendant) => normalizePath(resolveGlobalSessionDirectory(descendant)) === directory)
    .reverse();

export async function relocateHostedStudioSessionIfDirectoryMissing(
  session: Session,
  projectRoot: string,
  deps: HostedStudioRelocationDeps = defaultDeps,
): Promise<HostedStudioSessionRelocation> {
  const sourceDirectory = normalizePath(resolveGlobalSessionDirectory(session));
  const targetRoot = normalizePath(projectRoot);
  if (!sourceDirectory || !targetRoot || sourceDirectory === targetRoot) {
    return { outcome: 'kept' };
  }
  if (deps.isSessionBusy(session.id)) {
    return { outcome: 'busy' };
  }

  const key = `${deps.getRuntimeKey()}:${session.id}:${sourceDirectory}->${targetRoot}`;
  const existing = inFlightRelocations.get(key);
  if (existing) {
    return existing;
  }

  const isCurrent = deps.captureRuntime();
  const task = (async (): Promise<HostedStudioSessionRelocation> => {
    const sourceAvailability = await deps.getDirectoryAvailability(sourceDirectory);
    if (!isCurrent()) return { outcome: 'kept' };
    if (sourceAvailability === 'unknown') return { outcome: 'unknown' };
    if (sourceAvailability !== 'missing') return { outcome: 'kept' };

    const targetAvailability = await deps.getDirectoryAvailability(targetRoot);
    if (!isCurrent()) return { outcome: 'kept' };
    if (targetAvailability === 'unknown') return { outcome: 'unknown' };
    if (targetAvailability !== 'available') return { outcome: 'kept' };

    if (deps.areChildrenWindowed()) {
      await deps.ensureLineageLoaded([session.id]).catch(() => false);
      if (!isCurrent()) return { outcome: 'kept' };
    }

    const descendants = collectDescendantsInDirectory(
      session,
      deps.getActiveSessions(),
      sourceDirectory,
    );
    const tree = [...descendants, session];
    if (tree.some((member) => deps.isSessionBusy(member.id))) {
      return { outcome: 'busy' };
    }

    let movedRootDirectory = targetRoot;
    try {
      for (const member of tree) {
        if (!isCurrent()) return { outcome: 'kept' };
        if (deps.isSessionBusy(member.id)) return { outcome: 'busy' };
        try {
          const placed = await deps.moveSession(member, sourceDirectory, targetRoot, isCurrent);
          if (member.id === session.id) {
            movedRootDirectory = normalizePath(placed) ?? targetRoot;
          }
        } catch (error) {
          if (member.id !== session.id && isOpencodeNotFound(error)) {
            continue;
          }
          throw error;
        }
      }
    } catch (error) {
      return {
        outcome: 'failed',
        error: error instanceof Error ? error : new Error(String(error)),
      };
    }

    if (!isCurrent()) return { outcome: 'kept' };

    if (normalizePath(deps.getCurrentDirectory()) === sourceDirectory) {
      deps.setCurrentDirectory(movedRootDirectory);
    }
    void deps.refreshMovedDirectory(movedRootDirectory);
    return { outcome: 'moved', directory: movedRootDirectory };
  })().finally(() => {
    if (inFlightRelocations.get(key) === task) {
      inFlightRelocations.delete(key);
    }
  });

  inFlightRelocations.set(key, task);
  return task;
}

export async function recoverHostedStudioMissingDirectory(
  currentDirectory: string,
  projectRoot: string,
  deps: Pick<
    HostedStudioRelocationDeps,
    'getDirectoryAvailability' | 'getCurrentDirectory' | 'setCurrentDirectory' | 'captureRuntime' | 'getRuntimeKey'
  > = defaultDeps,
): Promise<boolean> {
  const sourceDirectory = normalizePath(currentDirectory);
  const targetRoot = normalizePath(projectRoot);
  if (!sourceDirectory || !targetRoot || sourceDirectory === targetRoot) {
    return false;
  }

  const key = `${deps.getRuntimeKey()}:${sourceDirectory}->${targetRoot}`;
  const existing = inFlightDirectoryChecks.get(key);
  if (existing) {
    return existing;
  }

  const isCurrent = deps.captureRuntime();
  const task = (async (): Promise<boolean> => {
    if ((await deps.getDirectoryAvailability(sourceDirectory)) !== 'missing') {
      return false;
    }
    if (!isCurrent()) return false;
    if ((await deps.getDirectoryAvailability(targetRoot)) !== 'available') {
      return false;
    }
    if (!isCurrent() || normalizePath(deps.getCurrentDirectory()) !== sourceDirectory) {
      return false;
    }
    deps.setCurrentDirectory(targetRoot);
    return true;
  })().finally(() => {
    if (inFlightDirectoryChecks.get(key) === task) {
      inFlightDirectoryChecks.delete(key);
    }
  });

  inFlightDirectoryChecks.set(key, task);
  return task;
}

export function useHostedStudioAutoOpenDraft({
  autoOpenDraft,
  liveSessionId,
  openNewSessionDraft,
}: {
  autoOpenDraft: boolean;
  liveSessionId: string | null;
  openNewSessionDraft: SessionUIState['openNewSessionDraft'];
}): boolean {
  const { isHostedStudio } = useHostCapabilities();
  const hasLoadedSessions = useGlobalSessionsStore((s) => s.hasLoaded && s.status !== 'error');
  const activeSessions = useGlobalSessionsStore((s) => s.activeSessions);
  const projects = useProjectsStore((s) => s.projects);
  const activeProjectId = useProjectsStore((s) => s.activeProjectId);
  const projectsReady = useProjectsStore(
    (s) => s.projects.length > 0 || s.hasServerSnapshot || s.serverSnapshotFailed,
  );
  const hostedProjectRoot = React.useMemo(
    () => (isHostedStudio ? resolveHostedStudioProjectRoot(projects, activeProjectId) : null),
    [activeProjectId, isHostedStudio, projects],
  );

  React.useEffect(() => {
    if (!isHostedStudio || !autoOpenDraft || liveSessionId) return;
    if (!hasLoadedSessions || !projectsReady) return;
    const live = useSessionUIStore.getState();
    if (live.currentSessionId || live.newSessionDraft.open) return;
    const savedId = readLastActiveSession(getRuntimeKey())?.sessionId;
    const saved = savedId ? activeSessions.find((session) => session.id === savedId) : null;
    const primarySession = saved ?? activeSessions.find((session) => !session.parentID) ?? activeSessions[0];
    if (!primarySession) {
      if (hostedProjectRoot) {
        openNewSessionDraft({ automatic: true, directoryOverride: hostedProjectRoot });
      }
      return;
    }
    const primaryDirectory = resolveGlobalSessionDirectory(primarySession);
    const primaryAdmittedAsLiveFolder = primaryDirectory
      ? isSessionDirectoryAdmitted(
        primaryDirectory,
        useProjectsStore.getState().projects,
        live.availableWorktreesByProject,
      )
      : false;
    if (!primaryDirectory || primaryAdmittedAsLiveFolder || !hostedProjectRoot) {
      void live.setCurrentSession(
        primarySession.id,
        primaryDirectory ?? undefined,
        { keepSingleProject: true },
      );
      return;
    }
    let cancelled = false;
    let cancelRetry: (() => void) | null = null;
    const retryDelaysMs = [1_000, 2_000, 4_000];
    const attemptOpen = async (attemptIndex: number): Promise<void> => {
      const result = await relocateHostedStudioSessionIfDirectoryMissing(
        primarySession,
        hostedProjectRoot,
      );
      if (cancelled) return;
      const current = useSessionUIStore.getState();
      if (current.currentSessionId || current.newSessionDraft.open) return;
      if (result.outcome === 'moved') {
        void current.setCurrentSession(primarySession.id, result.directory, {
          keepSingleProject: true,
          confirmedDirectory: true,
        });
        return;
      }
      if (result.outcome === 'unknown') {
        const delay = retryDelaysMs[attemptIndex];
        if (delay !== undefined) {
          cancelRetry = afterDelay(delay, () => {
            cancelRetry = null;
            if (!cancelled) void attemptOpen(attemptIndex + 1);
          });
          return;
        }
      }
      if (result.outcome === 'failed' || result.outcome === 'busy' || result.outcome === 'unknown') {
        await probeFolder(primaryDirectory);
        if (cancelled) return;
        const afterProbe = useSessionUIStore.getState();
        if (afterProbe.currentSessionId || afterProbe.newSessionDraft.open) return;
        void afterProbe.setCurrentSession(primarySession.id, primaryDirectory, {
          keepSingleProject: true,
        });
        return;
      }
      void current.setCurrentSession(primarySession.id, primaryDirectory, {
        keepSingleProject: true,
      });
    };
    void attemptOpen(0);
    return () => {
      cancelled = true;
      cancelRetry?.();
    };
  }, [
    isHostedStudio,
    autoOpenDraft,
    liveSessionId,
    hasLoadedSessions,
    projectsReady,
    hostedProjectRoot,
    activeSessions,
    openNewSessionDraft,
  ]);

  return isHostedStudio;
}
