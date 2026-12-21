import { checkGlobalChatEditBeforeSend } from '@/components/app-studio/chat-cards/globalChatGuardCheck';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';

const composerSubmittedListeners = new Set<() => void>();

export function subscribeAppStudioComposerSubmitted(listener: () => void): () => void {
  composerSubmittedListeners.add(listener);
  return () => {
    composerSubmittedListeners.delete(listener);
  };
}

export function notifyAppStudioComposerSubmitted(): void {
  for (const listener of composerSubmittedListeners) {
    listener();
  }
}

export async function beforeAppStudioComposerSubmit(input: {
  primaryText: string;
  attachments: readonly AttachedFile[];
}): Promise<boolean> {
  return checkGlobalChatEditBeforeSend({
    primaryText: input.primaryText,
    attachments: input.attachments,
  });
}

export function afterAppStudioComposerSubmit(directory: string | null | undefined): void {
  useAppStudioStageStore.getState().clearPickedElementsForDirectory(directory ?? null);
  const studio = useAppStudioStore.getState();
  if (studio.activeProjectId && studio.getProjectLayoutMode(studio.activeProjectId) === 'app-studio') {
    notifyAppStudioComposerSubmitted();
  }
}
