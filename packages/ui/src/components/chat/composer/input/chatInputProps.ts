import type { ReactNode } from 'react';
import type { SpaceSendModel } from '@/lib/spaces/space-send';
import type { PendingQueueItem, QueuedMessageSendConfig } from '@/stores/messageQueueStore';

export interface ChatInputProps {
    onOpenSettings?: () => void;
    scrollToBottom?: () => void;
    active?: boolean;
    draftPresentationExiting?: boolean;
    suggestions?: ReactNode;
}

export type SubmitOptions = {
    queuedOnly?: boolean;
    spaceSendModel?: SpaceSendModel;
    queuedMessageId?: string;
    pendingQueueItem?: PendingQueueItem & { sendConfig?: QueuedMessageSendConfig };
    delivery?: 'steer';
    presetText?: string;
    startedInDraft?: string | null;
    composerTextAtStart?: string;
};
