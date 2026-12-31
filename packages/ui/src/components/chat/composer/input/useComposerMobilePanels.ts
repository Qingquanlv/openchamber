import React from 'react';
import { MobileStudioChatContext } from '@/components/app-studio/host/mobileStudio';
import { type MobileControlsPanel } from '../../mobileControlsUtils';

export function useComposerMobilePanels() {
    const filesOnly = Boolean(React.useContext(MobileStudioChatContext));
    const [mobileControlsPanel, setMobileControlsPanel] = React.useState<MobileControlsPanel>(null);

    const [mobileAttachMenuOpen, setMobileAttachMenuOpen] = React.useState(false);

    const [mobileDraftPicker, setMobileDraftPicker] = React.useState<'machine' | 'project' | 'branch' | null>(null);

    return {
        mobileControlsPanel, setMobileControlsPanel, mobileAttachMenuOpen, setMobileAttachMenuOpen,
        mobileDraftPicker, setMobileDraftPicker, filesOnly,
    };
}
