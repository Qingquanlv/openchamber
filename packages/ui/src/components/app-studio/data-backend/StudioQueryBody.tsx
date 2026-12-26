import type { ReactNode } from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { statusFill, statusText } from '../studioStatus';

interface StudioQueryBodyProps {
  error: string | null;
  hasData: boolean;
  className?: string;
  children: ReactNode;
}

export function StudioQueryBody({ error, hasData, className, children }: StudioQueryBodyProps) {
  return (
    <>
      {error && (
        <div role="alert" className={cn('m-3 flex max-h-40 items-start gap-2 overflow-y-auto rounded-lg p-3 typography-meta', statusText.error, statusFill.error)}>
          <Icon name="error-warning" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>
        </div>
      )}
      {(!error || hasData) && (
        <div className={cn('flex min-h-0 min-w-0 flex-1 overflow-hidden', className)}>
          {children}
        </div>
      )}
    </>
  );
}

interface StudioSettingsSectionProps {
  kind: 'env' | 'mock';
  targetDirectory: string;
  children: ReactNode;
}

export function StudioSettingsSection({ kind, targetDirectory, children }: StudioSettingsSectionProps) {
  const { t } = useI18n();
  const hasData = useAppStudioStageStore((state) => Boolean(state.settingsByDir[targetDirectory]));
  const failed = useAppStudioStageStore((state) => state.settingsStatusByDir[targetDirectory] === 'error');
  const load = useAppStudioStageStore((state) => state.loadSettings);
  return (
    <section
      data-settings-env-section={kind === 'env' || undefined}
      data-settings-mock-section={kind === 'mock' || undefined}
      className="oc-tile space-y-3 rounded-xl p-4 [overflow-wrap:anywhere]"
    >
      {failed && (
        <div role="alert" className={cn('flex items-center gap-2 typography-meta', statusText.error)}>
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{t(hasData ? 'studio.settings.stale' : 'studio.settings.unavailable')}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void load(targetDirectory, { force: true })}>
            <Icon name="refresh" className="size-3.5" />
            {t('walkthrough.action.refresh')}
          </Button>
        </div>
      )}
      {hasData ? children : !failed && (
        <div role="status" className="flex items-center gap-2 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-4 animate-spin" />
          {t('common.loading')}
        </div>
      )}
    </section>
  );
}
