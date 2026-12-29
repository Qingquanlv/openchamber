import type { useI18n } from '@/lib/i18n';

export type TurnTranslate = ReturnType<typeof useI18n>['t'];

export const turnActionStyles = {
  button: {
    variant: 'ghost',
    size: 'sm',
    className: 'oc-recessed rounded-lg typography-micro text-muted-foreground',
  },
  icon: 'size-3 shrink-0',
  error: 'typography-micro text-[var(--status-error-text)]',
} as const;

export function turnRevertLabel(t: TurnTranslate, pending: boolean) {
  return pending ? t('studio.turn.reverting') : t('studio.turn.revert');
}

export function turnChangesLabel(t: TurnTranslate, count: number) {
  const files = t(count === 1 ? 'multirun.overview.card.filesSingle' : 'multirun.overview.card.filesPlural', { count });
  return `${t('studio.preview.changes')} (${files})`;
}
