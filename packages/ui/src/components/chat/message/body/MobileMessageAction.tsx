import { useContext, type ReactNode } from 'react';

import { MobileStudioChatContext } from '@/components/app-studio/host/mobileStudio';
import { MobileSheetRow } from '@/components/ui/MobileSheetList';

const studioActions = new Set([
    'copy', 'select-messages', 'share-image', 'revert',
    'chat.revert.actions.conversationOnly', 'chat.revert.actions.conversationAndFiles',
    'steer-edit', 'steer-queue', 'steer-delete',
]);

type Props = {
    action: { id: string; label: string; disabled?: boolean };
    icon: ReactNode;
    onClick: () => void;
};

export function MobileMessageAction({ action, icon, onClick }: Props) {
    const studio = useContext(MobileStudioChatContext);
    if (studio && !studioActions.has(action.id)) return null;

    return (
        <MobileSheetRow
            disabled={action.disabled}
            leading={<span className="flex size-4 flex-shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4">{icon}</span>}
            onClick={onClick}
        >
            {action.label}
        </MobileSheetRow>
    );
}
