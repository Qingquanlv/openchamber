import React from 'react';
import { notifyAppStudioComposerSubmitted } from '@/components/app-studio/host/composerSubmitHooks';
import { useHostedNewViewStore } from '@/components/app-studio/portal/hostedNewViewState';
import { studioHostApi } from '@/lib/app-studio/studioHostApi';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useUIStore } from '@/stores/useUIStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';

export function useConsumeHostedInitialPrompt(
  hostedAppId: string | null,
  activeProject: { id: string; path: string } | null | undefined,
): void {
  const completedPromptAppIdRef = React.useRef<string | null>(null);
  const inFlightPromptAppIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!hostedAppId || !activeProject?.id || !activeProject.path) return;
    if (
      completedPromptAppIdRef.current === hostedAppId ||
      inFlightPromptAppIdRef.current === hostedAppId
    ) {
      return;
    }

    let cancelled = false;
    inFlightPromptAppIdRef.current = hostedAppId;
    void studioHostApi
      .getApp(hostedAppId)
      .then(async (app) => {
        if (cancelled) return;
        const promptText = app.initial_prompt?.trim() ?? '';
        if (!promptText || app.initial_prompt_consumed) {
          completedPromptAppIdRef.current = hostedAppId;
          inFlightPromptAppIdRef.current = null;
          return;
        }
        await studioHostApi.consumeInitialPrompt(hostedAppId);
        completedPromptAppIdRef.current = hostedAppId;
        inFlightPromptAppIdRef.current = null;
        if (cancelled) return;
        useHostedNewViewStore.getState().closeHostedNewView();
        notifyAppStudioComposerSubmitted();
        useUIStore.getState().setSidebarOpen(false);
        const createdReq = await useAppStudioStore.getState().createRequirementFromMessage({
          projectId: activeProject.id,
          projectDirectory: activeProject.path,
          firstMessage: promptText,
        });
        if (!createdReq) {
          const sessionUi = useSessionUIStore.getState();
          sessionUi.openNewSessionDraft({ directoryOverride: activeProject.path });
          const draftId = useSessionUIStore.getState().newSessionDraft.draftId;
          useInputStore.getState().setPendingInputText(null);
          useInputStore.getState().requestDraftSubmit(draftId, promptText);
        }
      })
      .catch(() => {
        if (inFlightPromptAppIdRef.current === hostedAppId) {
          inFlightPromptAppIdRef.current = null;
        }
      });

    return () => {
      cancelled = true;
      if (inFlightPromptAppIdRef.current === hostedAppId) {
        inFlightPromptAppIdRef.current = null;
      }
    };
  }, [activeProject?.id, activeProject?.path, hostedAppId]);
}
