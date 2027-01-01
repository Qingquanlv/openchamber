import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { StopIcon } from '@/components/icons/StopIcon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface HostedComposerToolbarProps {
  isMobile: boolean;
  offline: boolean;
  hasContent: boolean;
  isQueuedAction: boolean;
  canSend: boolean;
  canStop: boolean;
  onPickFiles: () => void;
  onSubmit: () => void;
  onStop: () => void;
}

export const HostedComposerToolbar: React.FC<HostedComposerToolbarProps> = ({
  isMobile,
  offline,
  hasContent,
  isQueuedAction,
  canSend,
  canStop,
  onPickFiles,
  onSubmit,
  onStop,
}) => {
  const { t } = useI18n();
  const stopAriaLabel = t(
    offline ? 'connection.unavailable.reconnectToStop' : 'chat.chatInput.actions.stopGeneratingAria',
  );
  const sendAriaLabel = t(
    offline
      ? 'connection.unavailable.reconnectToSend'
      : isQueuedAction
        ? 'chat.chatInput.actions.queueMessageAria'
        : 'chat.chatInput.actions.sendMessageAria',
  );
  const buttonClass = cn(
    'inline-flex shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-50',
    isMobile ? 'h-9 w-9' : 'h-7 w-7',
  );
  const discClass = cn('oc-action-disc', isMobile ? 'size-7' : 'size-full');
  const iconSizeClass = isMobile ? 'size-4.5' : 'size-4';
  const stopIconSizeClass = isMobile ? 'size-4' : 'size-3.5';

  const showStopOnly = isQueuedAction && !hasContent;

  return (
    <div
      data-chat-input-footer="true"
      className={cn(
        'flex shrink-0 items-center justify-between gap-2 bg-transparent',
        isMobile ? 'h-12 px-2.5' : 'px-2.5 pb-2 pt-1',
      )}
    >
      <button
        type="button"
        onClick={onPickFiles}
        aria-label={t('chat.chatInput.actions.attachFiles')}
        title={t('chat.chatInput.actions.attachFiles')}
        className={buttonClass}
      >
        <Icon name="attachment-2" className={iconSizeClass} />
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
        {isQueuedAction ? (
          <button
            type="button"
            disabled={!canStop}
            onClick={onStop}
            aria-label={stopAriaLabel}
            className={buttonClass}
          >
            {showStopOnly ? (
              <span className={discClass} data-idle="">
                <StopIcon className={cn(stopIconSizeClass, 'text-[var(--status-error)]')} />
              </span>
            ) : (
              <StopIcon className={cn(stopIconSizeClass, 'text-[var(--status-error)]')} />
            )}
          </button>
        ) : null}

        {!showStopOnly ? (
          <button
            type="button"
            disabled={!canSend}
            onClick={onSubmit}
            aria-label={sendAriaLabel}
            className={buttonClass}
          >
            <span className={discClass} data-idle={canSend ? undefined : ''}>
              <Icon
                name={!offline && isQueuedAction ? 'time' : 'arrow-up'}
                className={iconSizeClass}
              />
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
};
