
import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import type { IconName } from '@/components/icon/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { PermissionMode } from '@/stores/utils/permissionAutoAccept';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { useUIStore } from '@/stores/useUIStore';
import { permissionModesLockLabelKey, type PermissionModesLock } from '@/stores/usePermissionHookStore';

type PermissionAutoAcceptButtonProps = {
    footerIconButtonClass: string;
    iconSizeClass: string;
    isInteractive: boolean;
    permissionMode: PermissionMode;
    modesLock?: PermissionModesLock | null;
    handlePermissionModeCycle: () => void;
    withTooltip?: boolean;
    inMenu?: boolean;
};

const MODE_ICON = {
    ask: { icon: 'shield-user', color: undefined },
    safety: { icon: 'shield-star', color: 'var(--status-success)' },
    auto: { icon: 'shield-check', color: 'var(--status-info)' },
} satisfies Record<PermissionMode, { icon: IconName; color: string | undefined }>;

export const PermissionAutoAcceptButton = React.memo(function PermissionAutoAcceptButton(props: PermissionAutoAcceptButtonProps) {
    const { t } = useI18n();
    const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
    const {
        footerIconButtonClass,
        iconSizeClass,
        isInteractive,
        permissionMode,
        modesLock = null,
        handlePermissionModeCycle,
        withTooltip = false,
    } = props;

    const label = modesLock
        ? t(permissionModesLockLabelKey(modesLock))
        : permissionMode === 'safety'
        ? t('chat.chatInput.permissionMode.safety')
        : permissionMode === 'auto'
            ? t('chat.chatInput.permissionMode.auto')
            : t('chat.chatInput.permissionMode.ask');
    const { icon, color } = MODE_ICON[permissionMode];
    const shortcut = formatShortcutForDisplay(getEffectiveShortcutCombo('toggle_permission_auto_accept', shortcutOverrides), '');

    if (props.inMenu && modesLock) {
        return (
            <DropdownMenuItem onSelect={handlePermissionModeCycle}>
                <Icon name={icon} />
                <span className="min-w-0 text-wrap typography-meta text-muted-foreground">{label}</span>
            </DropdownMenuItem>
        );
    }

    if (props.inMenu) {
        return (
            <DropdownMenuItem onSelect={handlePermissionModeCycle} title={label} aria-description={label}>
                <Icon name={icon} style={color ? { color } : undefined} />
                <span className="min-w-0 flex-1">
                    <span className="block">{t('settings.openchamber.keyboardShortcuts.action.toggle_permission_auto_accept.label')}</span>
                    <span className="block typography-meta text-muted-foreground">{t(`settings.sessions.permissions.mode.${permissionMode}`)}</span>
                </span>
                {shortcut ? <span className="shrink-0 typography-meta text-muted-foreground">{shortcut}</span> : null}
            </DropdownMenuItem>
        );
    }

    const button = (
        <button
            type="button"
            onClick={handlePermissionModeCycle}
            className={cn(
                footerIconButtonClass,
                'rounded-md hover:bg-transparent',
                (!isInteractive || Boolean(modesLock)) && 'opacity-30',
            )}
            onMouseDown={(event) => {
                event.preventDefault();
            }}
            onPointerDownCapture={(event) => {
                if (event.pointerType === 'touch') {
                    event.preventDefault();
                    event.stopPropagation();
                }
            }}
            aria-label={label}
            {...(withTooltip ? {} : { title: label })}
        >
            <Icon name={icon} className={cn(iconSizeClass)} style={color ? { color } : undefined} />
        </button>
    );

    if (!withTooltip) {
        return button;
    }

    return (
        <Tooltip>
            <TooltipTrigger asChild>
                {button}
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={8}>
                <TooltipLabelWithShortcut label={label} shortcut={shortcut} />
            </TooltipContent>
        </Tooltip>
    );
});
