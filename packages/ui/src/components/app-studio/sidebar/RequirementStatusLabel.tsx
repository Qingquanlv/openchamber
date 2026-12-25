import { useI18n, type I18nKey } from '@/lib/i18n';
import type { RequirementStatus } from '@/lib/app-studio/apiClient';
import { cn } from '@/lib/utils';
import type { RequirementRowNode } from './projectRequirementModel';

interface StatusMetaItem {
  dotClass: string;
  badge: I18nKey;
  title: I18nKey;
}

const STATUS_META = {
  clarifying: {
    dotClass: 'bg-status-info',
    badge: 'studio.start.clarify',
    title: 'studio.start.clarifyTitle',
  },
  building: {
    dotClass: 'bg-status-info',
    badge: 'studio.start.build',
    title: 'studio.start.buildTitle',
  },
  preview_ready: {
    dotClass: 'bg-status-success',
    badge: 'studio.start.ready',
    title: 'studio.start.readyTitle',
  },
  needs_attention: {
    dotClass: 'bg-status-warning',
    badge: 'studio.start.attention',
    title: 'studio.start.attentionTitle',
  },
  finalized: {
    dotClass: 'bg-muted-foreground/50',
    badge: 'sessions.sidebar.grouping.archived',
    title: 'studio.start.archivedTitle',
  },
} satisfies Record<RequirementStatus, StatusMetaItem>;

export function RequirementStatusLabel({ item, isSelected = false }: {
  item: RequirementRowNode;
  isSelected?: boolean;
}): React.ReactElement {
  const { t } = useI18n();
  const meta = STATUS_META[item.status];
  const merging = item.status === 'finalized' && !item.archived;
  const badge = merging ? t('studio.quality.merge') : t(meta.badge);
  const statusLabel = item.previewDirty && !item.archived ? t('studio.workflow.stale') : badge;
  return (
    <span
      title={merging || item.previewDirty ? statusLabel : t(meta.title)}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 typography-micro',
        !isSelected && 'text-muted-foreground',
      )}
    >
      {!item.archived && (
        <span
          className={cn(
            'size-1.5 rounded-full',
            meta.dotClass,
            item.previewDirty && 'ring-2 ring-status-warning/70',
          )}
        />
      )}
      {statusLabel}
    </span>
  );
}
