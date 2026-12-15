import { useContext, useMemo } from 'react';
import type { Theme } from '@/types/theme';
import { useGuestActions } from '@/hooks/useGuestSurfaces';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { usePlayMessageTTS } from '@/hooks/useMessageTTS';
import { useActiveReadingKey } from '@/lib/voice/activeReading';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { getContextObligatoryMessages } from '@/lib/contextObligatoryMessages';
import { compileGuestProviderLogos } from '@/lib/guests/provider-logos';
import { useGuestsStore } from '@/lib/guests/store';
import { guestMessageActionsFor } from '@/lib/guests/actions';
import { isVSCodeRuntime } from '@/lib/desktop';
import { filterVisibleAgents } from '@/stores/useAgentsStore';
import { createAgentColorResolver } from '@/lib/agentColors';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useChatColumnActions, useChatSessionSelection } from '../../../chatColumnSession';
import { useSessionProjectRef } from '../../../message/body/useSessionProjectRef';
import { useOptionalThemeSystem } from '@/contexts/useThemeSystem';
import { useGuestLinkRules } from '@/lib/guests/links';
import { useRepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { useSourceControlDescriptorOf } from '@/lib/source-control/providers/registry';
import { useConfigStore } from '@/stores/useConfigStore';
import { useContextStore } from '@/stores/contextStore';
import { useUIStore } from '@/stores/useUIStore';
import { useChatSurfaceMode } from '../../../useChatSurfaceMode';
import { useOpenChatLink } from '../../../useOpenChatLink';
import { useOpenAttachment } from '../../../message/useOpenAttachment';
import { useOpenTurnDiff } from '../../../message/useOpenTurnDiff';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

export function useNativeAssistantEnvironment(sessionId: string) {
    const providers = useConfigStore((state) => state.providers);
    const currentAgent = useContextStore((state) => state.currentAgentContext.get(sessionId));
    const savedAgent = useContextStore((state) => state.sessionAgentSelections.get(sessionId));
    const surface = useChatSurfaceMode();
    const theme = useOptionalThemeSystem()?.currentTheme;
    const guestLinks = useGuestLinkRules();
    const openTurnDiff = useOpenTurnDiff();
    const expandReasoningWhileStreaming = useUIStore((state) => state.expandReasoningWhileStreaming);
    const repositoryUrls = useRepositoryUrlMatcher();
    const openNoticeLink = useOpenChatLink(useEffectiveDirectory() ?? '');
    const openAttachment = useOpenAttachment(undefined);
    const sourceControlDescriptorOf = useSourceControlDescriptorOf();
    const controls = useAssistantActionsEnvironment(sessionId, theme);
    const { activeProject, isAppStudioMode } = useActiveProjectLayoutMode();
    const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
    const activeTargetDirectory = useAppStudioStore((state) => state.activeTargetDirectory);
    const appStudio = useMemo(() => ({
        isAppStudioMode,
        activeSliceId,
        activeTargetDirectory,
        activeProjectDirectory: activeProject?.path ?? null,
        openWalkthrough: (targetDir: string | null) => {
            useAppStudioStageStore.getState().openCodeDrawer({
                mode: 'walkthrough',
                targetDirectory: targetDir,
            });
        },
        revertTurn: (input: {
            targetDir: string | null;
            sessionId: string | null;
            messageId: string;
            turnId?: string;
            commitSha?: string;
            paths?: string[];
        }) => useAppStudioStageStore.getState().revertTurn({
            sliceId: activeSliceId,
            targetDir: input.targetDir ?? activeTargetDirectory,
            projectDir: activeProject?.path ?? null,
            sessionId: input.sessionId,
            messageId: input.messageId,
            turnId: input.turnId,
            commitSha: input.commitSha,
            paths: input.paths,
        }),
        subscribeRevertState: (
            key: string,
            onChange: (state: { pending: boolean; error: string | null }) => void,
        ) => {
            const emit = () => {
                const state = useAppStudioStageStore.getState();
                onChange({
                    pending: Boolean(state.revertPendingByKey[key]),
                    error: state.revertErrorByKey[key] ?? null,
                });
            };
            emit();
            return useAppStudioStageStore.subscribe((next, prev) => {
                if (
                    next.revertPendingByKey[key] !== prev.revertPendingByKey[key] ||
                    next.revertErrorByKey[key] !== prev.revertErrorByKey[key]
                ) {
                    onChange({
                        pending: Boolean(next.revertPendingByKey[key]),
                        error: next.revertErrorByKey[key] ?? null,
                    });
                }
            });
        },
    }), [activeProject?.path, activeSliceId, activeTargetDirectory, isAppStudioMode]);
    return useMemo(() => ({ providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff, expandReasoningWhileStreaming,
        repositoryUrls, openNoticeLink, openAttachment, sourceControlDescriptorOf, controls, appStudio }),
        [providers, currentAgent, savedAgent, surface, theme, guestLinks, openTurnDiff, expandReasoningWhileStreaming,
            repositoryUrls, openNoticeLink, openAttachment, sourceControlDescriptorOf, controls, appStudio]);
}

function useAssistantActionsEnvironment(sessionId: string, theme: Theme | undefined) {
    const session = useGlobalSessionsStore((state) => state.entityById.get(sessionId));
    const pins = useMemo(() => new Set(getContextObligatoryMessages(session).map(({ id }) => id)), [session]);
    const guests = useGuestActions();
    const guestActions = useMemo(() => guestMessageActionsFor(guests, 'assistant'), [guests]);
    const installedGuests = useGuestsStore((state) => state.guests);
    const guestLogos = useMemo(() => compileGuestProviderLogos(installedGuests), [installedGuests]);
    const customIcons = useUIStore((state) => state.customProviderIcons);
    const uploadedLogos = useUIStore((state) => state.customProviderLogos);
    const agents = useConfigStore((state) => state.agents);
    const agentColor = useMemo(() => theme ? createAgentColorResolver(theme, filterVisibleAgents(agents)) : undefined, [theme, agents]);
    const { focusInput } = useChatColumnActions();
    const { sessionId: columnSessionId } = useChatSessionSelection();
    const effectiveDirectory = useEffectiveDirectory();
    const { sessionProjectRef } = useSessionProjectRef({ effectiveDirectory, canUseProjectPlanActions: true });
    const vscode = useContext(RuntimeAPIContext)?.vscode;
    const isVSCode = isVSCodeRuntime();
    const showTTS = useConfigStore((state) => state.showMessageTTSButtons);
    const voiceProvider = useConfigStore((state) => state.voiceProvider);
    const activeReadingKey = useActiveReadingKey();
    const playTTS = usePlayMessageTTS();
    return useMemo(() => ({ pins, guestActions, guestLogos, customIcons, uploadedLogos, agentColor, focusInput, columnSessionId,
        effectiveDirectory, sessionProjectRef, vscode, isVSCode, showTTS, voiceProvider, activeReadingKey, playTTS }),
    [pins, guestActions, guestLogos, customIcons, uploadedLogos, agentColor, focusInput, columnSessionId,
        effectiveDirectory, sessionProjectRef, vscode, isVSCode, showTTS, voiceProvider, activeReadingKey, playTTS]);
}

export type NativeAssistantEnvironment = ReturnType<typeof useNativeAssistantEnvironment>;
