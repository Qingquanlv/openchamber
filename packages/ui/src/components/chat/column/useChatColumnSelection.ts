import React from 'react';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import {
    relocateHostedStudioSessionIfDirectoryMissing,
    resolveHostedStudioProjectRoot,
} from '@/lib/app-studio/hostedStudioSessionRecovery';
import { probeFolder } from '@/lib/locations/folderPresence';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { readLastActiveSession } from '@/sync/last-session-cache';
import { isSessionDirectoryAdmitted } from '@/sync/session-admission-rule';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { Message } from '@/lib/opencode/model';
import { useSessionMessagesSelector, useSessionRenderable } from '@/sync/sync-context';
import { isCachedTranscriptRecord } from '@/sync/transcript-cache';
import { useShownSessionSelection } from '../useShownSessionSelection';
import { usePinnedSessionDirectory } from '../usePinnedSessionDirectory';

const SESSION_SWITCH_HOLD_MS = 400;

const hasCachedTranscript = (messages: Message[]): boolean => messages.some(isCachedTranscriptRecord);

export type PinnedSelection = { sessionId: string; directory: string | null };

export const useChatColumnSelection = ({
    pinnedSession,
    autoOpenDraft: autoOpenDraftProp,
}: {
    pinnedSession: PinnedSelection | undefined;
    autoOpenDraft: boolean;
}) => {
    const pinned = pinnedSession !== undefined;
    const autoOpenDraft = autoOpenDraftProp && !pinned;
    const [pinnedOrigin, setPinnedOrigin] = React.useState<PinnedSelection | null>(pinnedSession ?? null);
    const [pinnedSelection, setPinnedSelection] = React.useState<PinnedSelection | null>(pinnedSession ?? null);
    if (pinnedSession && (pinnedSession.sessionId !== pinnedOrigin?.sessionId || pinnedSession.directory !== pinnedOrigin?.directory)) {
        setPinnedOrigin(pinnedSession);
        setPinnedSelection(pinnedSession);
    }
    const globalSessionId = useSessionUIStore((s) => (pinned ? null : s.currentSessionId));
    const globalSessionDirectory = useSessionUIStore((s) => (pinned ? null : s.currentSessionDirectory));
    const pinnedSessionDirectory = usePinnedSessionDirectory(pinned ? pinnedSelection : null);
    const liveSessionId = pinned ? (pinnedSessionDirectory ? pinnedSelection?.sessionId ?? null : null) : globalSessionId;
    const liveSessionDirectory = pinned ? pinnedSessionDirectory : globalSessionDirectory;
    const materializedDraftSessionId = useSessionUIStore((s) => (pinned ? null : s.materializedDraftSessionId));
    const draftOpen = useSessionUIStore((s) => !pinned && s.newSessionDraft.open);
    const liveSelection = React.useMemo(
        () => ({ sessionId: liveSessionId, directory: liveSessionDirectory }),
        [liveSessionId, liveSessionDirectory],
    );
    const liveSessionRenderable = useSessionRenderable(liveSessionId ?? '', liveSessionDirectory ?? undefined);
    const liveSessionCached = useSessionMessagesSelector(
        liveSessionId ?? '',
        liveSessionDirectory ?? undefined,
        hasCachedTranscript,
    );
    const shownSelectionRef = React.useRef(liveSelection);
    const [expiredHoldSessionId, setExpiredHoldSessionId] = React.useState<string | null>(null);
    const holdPreviousTimeline = Boolean(liveSessionId)
        && !liveSessionRenderable
        && !liveSessionCached
        && liveSessionId !== materializedDraftSessionId
        && shownSelectionRef.current.sessionId !== null
        && shownSelectionRef.current.sessionId !== liveSessionId
        && expiredHoldSessionId !== liveSessionId;
    React.useEffect(() => {
        if (!holdPreviousTimeline || !liveSessionId) return;
        const timer = window.setTimeout(() => setExpiredHoldSessionId(liveSessionId), SESSION_SWITCH_HOLD_MS);
        return () => window.clearTimeout(timer);
    }, [holdPreviousTimeline, liveSessionId]);
    const targetSelection = holdPreviousTimeline ? shownSelectionRef.current : liveSelection;
    const { sessionId: currentSessionId, directory: currentSessionDirectory } = useShownSessionSelection(targetSelection, draftOpen);
    shownSelectionRef.current = { sessionId: currentSessionId, directory: currentSessionDirectory };

    return {
        pinned,
        autoOpenDraft,
        pinnedOrigin,
        setPinnedSelection,
        liveSessionId,
        materializedDraftSessionId,
        currentSessionId,
        currentSessionDirectory,
    };
};

export const useAutoOpenDraft = ({
    autoOpenDraft,
    liveSessionId,
    draftOpen,
}: {
    autoOpenDraft: boolean;
    liveSessionId: string | null;
    draftOpen: boolean;
}): void => {
    const { isHostedStudio } = useHostCapabilities();
    const openNewSessionDraft = useSessionUIStore((s) => s.openNewSessionDraft);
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

    React.useEffect(() => {
        if (isHostedStudio || !autoOpenDraft || liveSessionId || draftOpen) return;
        const live = useSessionUIStore.getState();
        if (live.currentSessionId || live.newSessionDraft.open) return;
        openNewSessionDraft({ automatic: true });
    }, [isHostedStudio, autoOpenDraft, liveSessionId, draftOpen, openNewSessionDraft]);
};
