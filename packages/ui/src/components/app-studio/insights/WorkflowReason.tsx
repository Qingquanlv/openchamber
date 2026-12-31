import React from 'react';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import { useI18n } from '@/lib/i18n';

export function WorkflowReason({ reason }: { reason: string }) {
  const { t } = useI18n();
  const gap = /(?:^|;\s*)requirement_gap:/.test(reason);
  const missingSource = reason.match(/reviewed_source_files omits referenced source '([^']+)'/)?.[1];
  const compact = reason.length > 180 || reason.includes('\n');
  if (!compact && !gap) return <p dir="auto">{reason}</p>;
  return (
    <>
      {gap ? <p>{t('studio.workflow.gap')}</p> : <p dir="auto" className="line-clamp-2">{reason}</p>}
      {gap && missingSource ? (
        <p>{t('studio.workflow.missingSource')} <bdi className="font-mono">{missingSource}</bdi></p>
      ) : null}
      <details>
        <DisclosureSummary className="text-muted-foreground hover:text-foreground">
          {t('chat.permissionCard.showDetails')}
        </DisclosureSummary>
        <p dir="auto" className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap">{reason}</p>
      </details>
    </>
  );
}
