import { checkGlobalChatEditBeforeSend } from '@/components/app-studio/chat-cards/globalChatGuardCheck';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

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
}
