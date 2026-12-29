import React from 'react';
import { useI18n } from '@/lib/i18n';
import { HostedDesktop } from '../host/HostedDesktop';

export function IssueCounts({ metrics }: { metrics: Record<string, number | null> }) {
  const { t } = useI18n();
  const desktop = React.useContext(HostedDesktop);
  if (!Object.keys(metrics).length) return null;
  return (
    <dl className="flex flex-wrap gap-4 border-t border-edge-muted pt-2 text-xs tabular-nums">
      {(['new_count', 'existing_count', 'fixed_count', 'incomparable_count'] as const).map((key) => (
        <div key={key}>
          <dt className="typography-micro text-muted-foreground">{desktop ? t(`studio.desktop.${key}`) : key}</dt>
          <dd className="font-mono text-sm font-semibold text-foreground">
            {metrics[key] ?? '—'}
          </dd>
        </div>
      ))}
    </dl>
  );
}
