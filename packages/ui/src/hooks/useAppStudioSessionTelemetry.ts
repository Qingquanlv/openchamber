import React from 'react';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import type { Message, Session } from '@/lib/opencode/model';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { computeCacheHitRate } from '@/stores/utils/tokenUtils';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncRuntimeContext, type SyncRuntime } from '@/sync/sync-runtime-context';
import type { State as DirectorySyncState } from '@/sync/types';

export interface LiveSessionTelemetry {
  sessionCount: number;
  totalTokens: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  cacheHitPercent: number | null;
  costUsd: number | null;
}

interface ChildTelemetrySnapshotEntry {
  dir: string;
  session: DirectorySyncState['session'];
  message: DirectorySyncState['message'];
}

function areChildTelemetryEntriesEqual(
  left: ReadonlyArray<ChildTelemetrySnapshotEntry>,
  right: ReadonlyArray<ChildTelemetrySnapshotEntry>,
): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (!a || !b) return false;
    if (a.dir !== b.dir || a.session !== b.session || a.message !== b.message) {
      return false;
    }
  }
  return true;
}

function useLiveChildStoreTelemetryRevision(syncRuntime: SyncRuntime | null): number {
  const cacheRef = React.useRef<{
    syncRuntime: SyncRuntime | null;
    entries: ChildTelemetrySnapshotEntry[];
    version: number;
  }>({ syncRuntime: null, entries: [], version: 0 });

  const subscribe = React.useCallback(
    (notify: () => void) => {
      if (!syncRuntime) return () => {};
      const stopSessions = syncRuntime.childStores.subscribeAllSelected(
        (state) => state.session,
        notify,
      );
      const stopMessages = syncRuntime.childStores.subscribeAllSelected(
        (state) => state.message,
        notify,
      );
      return () => {
        stopSessions();
        stopMessages();
      };
    },
    [syncRuntime],
  );

  const getSnapshot = React.useCallback((): number => {
    const prev = cacheRef.current;
    if (!syncRuntime) {
      if (prev.syncRuntime !== null) {
        const nextVersion = prev.version + 1;
        cacheRef.current = { syncRuntime: null, entries: [], version: nextVersion };
        return nextVersion;
      }
      return prev.version;
    }

    const nextEntries: ChildTelemetrySnapshotEntry[] = [];
    for (const [dir, store] of syncRuntime.childStores.children.entries()) {
      const dirState = store.getState();
      nextEntries.push({ dir, session: dirState.session, message: dirState.message });
    }

    if (
      prev.syncRuntime === syncRuntime &&
      areChildTelemetryEntriesEqual(prev.entries, nextEntries)
    ) {
      return prev.version;
    }

    const nextVersion = prev.version + 1;
    cacheRef.current = { syncRuntime, entries: nextEntries, version: nextVersion };
    return nextVersion;
  }, [syncRuntime]);

  return React.useSyncExternalStore(subscribe, getSnapshot, () => 0);
}

function summarizeAssistantMessages(messages: readonly Message[]) {
  let input = 0;
  let output = 0;
  let reasoning = 0;
  let cacheRead = 0;
  let cacheWrite = 0;
  let cost = 0;
  let hasTokens = false;
  let hasCost = false;

  for (const msg of messages) {
    if (msg.role !== 'assistant') continue;
    if (msg.tokens) {
      hasTokens = true;
      input += msg.tokens.input ?? 0;
      output += msg.tokens.output ?? 0;
      reasoning += msg.tokens.reasoning ?? 0;
      cacheRead += msg.tokens.cache?.read ?? 0;
      cacheWrite += msg.tokens.cache?.write ?? 0;
    }
    if (msg.cost !== undefined && Number.isFinite(msg.cost) && msg.cost >= 0) {
      hasCost = true;
      cost += msg.cost;
    }
  }

  return { input, output, reasoning, cacheRead, cacheWrite, cost, hasTokens, hasCost };
}

export function useAppStudioSessionTelemetry(options: {
  targetDirectory: string | null;
  sliceId: string | null;
  attemptSessionIds: readonly string[];
}): LiveSessionTelemetry {
  const { targetDirectory, sliceId, attemptSessionIds } = options;
  const normalizedDir = targetDirectory
    ? normalizeStudioDirectory(targetDirectory) || targetDirectory
    : '';

  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const requirementsByProject = useAppStudioStore((state) => state.requirementsByProject);
  const entityById = useGlobalSessionsStore((state) => state.entityById);
  const sessionsByDirectory = useGlobalSessionsStore((state) => state.sessionsByDirectory);
  const mutationRevision = useGlobalSessionsStore((state) => state.mutationRevision);
  const activeChildrenByParentId = useGlobalSessionsStore(
    (state) => state.structure.activeChildrenByParentId,
  );
  const syncRuntime = React.useContext(SyncRuntimeContext);
  const liveChildStoreRevision = useLiveChildStoreTelemetryRevision(syncRuntime);

  const attemptIdsKey = attemptSessionIds.join('\0');

  return React.useMemo(() => {
    void mutationRevision;
    void liveChildStoreRevision;
    const liveSessionsById = new Map<string, Session>();
    const liveMessagesBySession = new Map<string, readonly Message[]>();

    if (syncRuntime) {
      for (const [, store] of syncRuntime.childStores.children) {
        const dirState = store.getState();
        for (const session of dirState.session) {
          if (session?.id) {
            liveSessionsById.set(session.id, session);
          }
        }
        for (const [sid, msgs] of Object.entries(dirState.message)) {
          if (msgs && msgs.length > 0) {
            liveMessagesBySession.set(sid, msgs);
          }
        }
      }
    }

    const seedIds = new Set<string>();
    const currentSessionRecord = currentSessionId
      ? liveSessionsById.get(currentSessionId) ?? entityById.get(currentSessionId)
      : undefined;
    const normCurrentDir = normalizeStudioDirectory(
      currentSessionDirectory || currentSessionRecord?.directory,
    );
    if (currentSessionId && (!normalizedDir || !normCurrentDir || normCurrentDir === normalizedDir)) {
      seedIds.add(currentSessionId);
    }

    for (const sid of attemptIdsKey ? attemptIdsKey.split('\0') : []) {
      if (sid.trim()) seedIds.add(sid.trim());
    }

    for (const tree of Object.values(requirementsByProject)) {
      const treeProjectDir = normalizeStudioDirectory(tree.project_dir);
      for (const item of [...tree.active, ...tree.archived]) {
        const itemWorktreeDir = normalizeStudioDirectory(item.worktree_dir);
        const matchesWorktree = Boolean(normalizedDir && itemWorktreeDir === normalizedDir);
        const matchesProjectSlice = Boolean(
          normalizedDir &&
            treeProjectDir === normalizedDir &&
            (!sliceId || item.slice_id === sliceId),
        );
        const matchesUnscopedSlice = Boolean(!normalizedDir && sliceId && item.slice_id === sliceId);
        if (
          (matchesWorktree || matchesProjectSlice || matchesUnscopedSlice) &&
          item.main_session_id
        ) {
          seedIds.add(item.main_session_id);
        }
      }
    }

    if (normalizedDir) {
      for (const session of sessionsByDirectory.get(normalizedDir) ?? []) {
        seedIds.add(session.id);
      }
      for (const session of liveSessionsById.values()) {
        if (normalizeStudioDirectory(session.directory) === normalizedDir) {
          seedIds.add(session.id);
        }
      }
    }

    const childByParent = new Map<string, Set<string>>();
    for (const [parentId, children] of activeChildrenByParentId) {
      const next = childByParent.get(parentId) ?? new Set<string>();
      for (const childId of children) next.add(childId);
      childByParent.set(parentId, next);
    }
    for (const session of entityById.values()) {
      if (session.parentID) {
        const next = childByParent.get(session.parentID) ?? new Set<string>();
        next.add(session.id);
        childByParent.set(session.parentID, next);
      }
    }
    for (const session of liveSessionsById.values()) {
      if (session.parentID) {
        const next = childByParent.get(session.parentID) ?? new Set<string>();
        next.add(session.id);
        childByParent.set(session.parentID, next);
      }
    }

    const collectedIds = new Set<string>();
    const queue = Array.from(seedIds);
    while (queue.length > 0) {
      const id = queue.shift();
      if (!id || collectedIds.has(id)) continue;
      collectedIds.add(id);
      for (const childId of childByParent.get(id) ?? []) {
        if (!collectedIds.has(childId)) {
          queue.push(childId);
        }
      }
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let reasoningTokens = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;
    let totalCost = 0;
    let hasTokens = false;
    let hasCost = false;
    let measuredSessions = 0;

    for (const sid of collectedIds) {
      const session = liveSessionsById.get(sid) ?? entityById.get(sid);
      const msgs = liveMessagesBySession.get(sid);
      const sessionTokens = session?.tokens;
      const sessionTokenSum = sessionTokens
        ? (sessionTokens.input ?? 0) +
          (sessionTokens.output ?? 0) +
          (sessionTokens.reasoning ?? 0) +
          (sessionTokens.cache?.read ?? 0) +
          (sessionTokens.cache?.write ?? 0)
        : 0;

      if (sessionTokens && sessionTokenSum > 0) {
        hasTokens = true;
        measuredSessions += 1;
        inputTokens += sessionTokens.input ?? 0;
        outputTokens += sessionTokens.output ?? 0;
        reasoningTokens += sessionTokens.reasoning ?? 0;
        cacheReadTokens += sessionTokens.cache?.read ?? 0;
        cacheWriteTokens += sessionTokens.cache?.write ?? 0;
        if (session?.cost !== undefined && Number.isFinite(session.cost) && session.cost >= 0) {
          hasCost = true;
          totalCost += session.cost;
        }
      } else if (msgs && msgs.length > 0) {
        const msgSummary = summarizeAssistantMessages(msgs);
        if (msgSummary.hasTokens || msgSummary.hasCost) {
          measuredSessions += 1;
        }
        if (msgSummary.hasTokens) {
          hasTokens = true;
          inputTokens += msgSummary.input;
          outputTokens += msgSummary.output;
          reasoningTokens += msgSummary.reasoning;
          cacheReadTokens += msgSummary.cacheRead;
          cacheWriteTokens += msgSummary.cacheWrite;
        }
        if (msgSummary.hasCost) {
          hasCost = true;
          totalCost += msgSummary.cost;
        } else if (session?.cost !== undefined && Number.isFinite(session.cost) && session.cost >= 0) {
          hasCost = true;
          totalCost += session.cost;
        }
      } else if (session?.cost !== undefined && Number.isFinite(session.cost) && session.cost > 0) {
        hasCost = true;
        measuredSessions += 1;
        totalCost += session.cost;
      }
    }

    const totalTokens = hasTokens
      ? inputTokens + outputTokens + reasoningTokens + cacheReadTokens + cacheWriteTokens
      : null;
    const cacheRate = hasTokens
      ? computeCacheHitRate({
          input: inputTokens,
          cache: { read: cacheReadTokens, write: cacheWriteTokens },
        })
      : { percent: 0, hasInput: false };

    return {
      sessionCount: measuredSessions,
      totalTokens,
      inputTokens: hasTokens ? inputTokens : null,
      outputTokens: hasTokens ? outputTokens : null,
      reasoningTokens: hasTokens ? reasoningTokens : null,
      cacheReadTokens: hasTokens ? cacheReadTokens : null,
      cacheWriteTokens: hasTokens ? cacheWriteTokens : null,
      cacheHitPercent: cacheRate.hasInput ? Math.round(cacheRate.percent * 10) / 10 : null,
      costUsd: hasCost ? totalCost : null,
    };
  }, [
    activeChildrenByParentId,
    attemptIdsKey,
    currentSessionDirectory,
    currentSessionId,
    entityById,
    liveChildStoreRevision,
    mutationRevision,
    normalizedDir,
    requirementsByProject,
    sessionsByDirectory,
    sliceId,
    syncRuntime,
  ]);
}
