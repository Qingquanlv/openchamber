import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import type { InlineCommentDraft } from '@/stores/useInlineCommentDraftStore';

function basename(path: string): string {
  const segments = path.split('/').filter(Boolean);
  return segments[segments.length - 1] ?? path;
}

function formatDraftLocation(draft: InlineCommentDraft): string {
  const label = draft.source === 'plan' ? draft.fileLabel : basename(draft.fileLabel);
  if (draft.startLine <= 0) return label;
  return draft.startLine === draft.endLine
    ? `${label}:${draft.startLine}`
    : `${label}:${draft.startLine}-${draft.endLine}`;
}

export interface HostedComposerContextChipsProps {
  inlineDrafts: readonly InlineCommentDraft[];
  attachedFiles: readonly AttachedFile[];
  onRemoveInlineDraft: (draftId: string) => void;
  onRemoveAttachment: (id: string) => void;
}

export const HostedComposerContextChips: React.FC<HostedComposerContextChipsProps> = ({
  inlineDrafts,
  attachedFiles,
  onRemoveInlineDraft,
  onRemoveAttachment,
}) => {
  const { t } = useI18n();

  if (inlineDrafts.length === 0 && attachedFiles.length === 0) {
    return null;
  }

  return (
    <div
      data-studio-composer-chips="true"
      className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5"
    >
      {inlineDrafts.map((draft) => {
        const locationLabel = formatDraftLocation(draft);
        return (
          <div
            key={draft.id}
            data-inline-comment-chip={draft.source}
            title={draft.text || locationLabel}
            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border/70 bg-muted/60 px-2 py-1 text-xs text-foreground"
          >
            <Icon
              name={draft.source === 'plan' ? 'file-text' : 'code-sslash'}
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="max-w-[240px] truncate font-mono">{locationLabel}</span>
            {draft.text.trim() ? (
              <span className="max-w-[140px] truncate text-muted-foreground">{draft.text.trim()}</span>
            ) : null}
            <button
              type="button"
              onClick={() => onRemoveInlineDraft(draft.id)}
              aria-label={t('chat.chatInput.contextPreview.remove')}
              className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground"
            >
              <Icon name="close" className="size-3" />
            </button>
          </div>
        );
      })}

      {attachedFiles.map((file) => {
        const isImage = file.mimeType.startsWith('image/') && Boolean(file.dataUrl);
        return (
          <div
            key={file.id}
            data-attachment-chip={file.filename}
            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border/70 bg-muted/60 px-2 py-1 text-xs text-foreground"
          >
            {isImage ? (
              <img
                src={file.dataUrl}
                alt={file.filename}
                className="size-4 shrink-0 rounded object-cover"
              />
            ) : (
              <Icon name="attachment-2" className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="max-w-[200px] truncate">{file.filename}</span>
            <button
              type="button"
              onClick={() => onRemoveAttachment(file.id)}
              aria-label={t('chat.chatInput.contextPreview.remove')}
              className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground"
            >
              <Icon name="close" className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
