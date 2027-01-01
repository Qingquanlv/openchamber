import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { HostedComposerContextChips } from './HostedComposerContextChips';
import { HostedComposerToolbar } from './HostedComposerToolbar';
import { useHostedComposerModel } from './useHostedComposerModel';

export interface HostedComposerProps {
  active: boolean;
  isMobile: boolean;
  sessionId: string | null;
  directory: string | undefined;
  sessionIsWorking: boolean;
  scrollToBottom: () => void;
  suggestions?: React.ReactNode;
}

export const HostedComposer: React.FC<HostedComposerProps> = ({
  active,
  isMobile,
  sessionId,
  directory,
  sessionIsWorking,
  scrollToBottom,
  suggestions,
}) => {
  const { t } = useI18n();
  const model = useHostedComposerModel({
    active,
    isMobile,
    sessionId,
    directory,
    sessionIsWorking,
    scrollToBottom,
  });

  const showSuggestions = Boolean(suggestions) && !sessionIsWorking && !model.hasDraftText;

  return (
    <div
      className={cn(
        'chat-input-column w-full',
        isMobile
          ? 'px-2.5 pb-[max(0.5rem,var(--oc-safe-area-bottom,env(safe-area-inset-bottom,0px)))]'
          : 'pb-3',
      )}
    >
      {showSuggestions ? <div className="mb-1.5 w-full">{suggestions}</div> : null}

      <div
        data-theme-part="composer"
        data-studio-composer="true"
        data-has-draft={model.hasContent ? 'true' : 'false'}
        onDragEnter={model.onDragEnter}
        onDragOver={model.onDragOver}
        onDragLeave={model.onDragLeave}
        onDrop={model.onDrop}
        className={cn(
          'relative flex flex-col overflow-hidden oc-surface-floating oc-composer-surface',
          isMobile ? 'rounded-[20px]' : 'rounded-[var(--radius-xl)]',
          model.isDragging
            ? 'ring-2 ring-primary ring-offset-2'
            : 'oc-glass-floating oc-composer-sheen focus-within:outline focus-within:outline-ring/40',
        )}
      >
        {model.isDragging ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 bg-background/90">
            <Icon name="attachment-2" className="size-5 text-muted-foreground" />
            <p className="typography-ui-label text-muted-foreground">
              {t('chat.chatInput.drop.attachFiles')}
            </p>
          </div>
        ) : null}

        <input
          ref={model.fileInputRef}
          type="file"
          multiple
          tabIndex={-1}
          onChange={model.onFileInputChange}
          className="hidden"
          aria-hidden="true"
        />

        <HostedComposerContextChips
          inlineDrafts={model.inlineDrafts}
          attachedFiles={model.attachedFiles}
          onRemoveInlineDraft={model.onRemoveInlineDraft}
          onRemoveAttachment={model.onRemoveAttachment}
        />

        <textarea
          ref={model.textareaRef}
          data-chat-input="true"
          rows={1}
          value={model.text}
          placeholder={model.placeholder}
          onChange={(event) => model.onTextChange(event.target.value)}
          onKeyDown={model.onKeyDown}
          onPaste={model.onPaste}
          className={cn(
            'w-full resize-none overflow-y-auto bg-transparent text-foreground outline-none placeholder:text-muted-foreground',
            isMobile
              ? 'max-h-32 min-h-[44px] px-3.5 pt-3 pb-1 text-[16px] leading-6'
              : 'max-h-40 min-h-[48px] px-3.5 pt-3 pb-1 text-sm leading-6',
          )}
        />

        <HostedComposerToolbar
          isMobile={isMobile}
          offline={model.offline}
          hasContent={model.hasContent}
          isQueuedAction={model.isQueuedAction}
          canSend={model.canSend}
          canStop={model.canStop}
          onPickFiles={model.onPickFiles}
          onSubmit={model.onSubmit}
          onStop={model.onStop}
        />
      </div>
    </div>
  );
};
