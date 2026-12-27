import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppSettingsRuntime } from '@/hooks/useAppStudioDataBackend';
import { useI18n } from '@/lib/i18n';
import { resolvePreviewWorkspaceKey } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { SettingsDevServerSection } from './SettingsDevServerSection';

export interface AppSettingsViewProps {
  targetDirectory: string;
  sliceId: string | null;
  onOpenEnv?: () => void;
}

const AppSettingsContent: React.FC<AppSettingsViewProps> = ({
  targetDirectory,
  sliceId,
  onOpenEnv,
}) => {
  const { t } = useI18n();
  const { discovery, refreshDevServers } = useAppSettingsRuntime({
    enabled: true,
    targetDirectory,
  });
  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, targetDirectory);

  return (
    <div
      data-app-settings-view="true"
      className="flex h-full min-h-0 min-w-0 flex-col overflow-y-auto bg-background p-4 [overflow-wrap:anywhere]"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        {onOpenEnv ? (
          <Button
            type="button"
            variant="ghost"
            data-settings-open-env="true"
            onClick={onOpenEnv}
            className="oc-tile oc-tile-hover h-auto w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-start whitespace-normal"
          >
            <div className="flex min-w-0 flex-col gap-0.5 text-start">
              <span className="flex items-center gap-2 typography-ui-label font-semibold text-foreground">
                <Icon name="lock" className="size-4 shrink-0 text-muted-foreground" />
                <span>{t('studio.appMgmt.settings.envShortcutTitle')}</span>
              </span>
              <span className="typography-meta font-normal text-muted-foreground">
                {t('studio.appMgmt.settings.envShortcutDescription')}
              </span>
            </div>
            <Icon name="arrow-right" className="size-4 shrink-0 text-muted-foreground" />
          </Button>
        ) : null}

        <SettingsDevServerSection
          key={workspaceKey}
          workspaceKey={workspaceKey}
          discovery={discovery}
          refreshDevServers={refreshDevServers}
        />
      </div>
    </div>
  );
};

export const AppSettingsView: React.FC<AppSettingsViewProps> = ({
  targetDirectory,
  sliceId,
  onOpenEnv,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <AppSettingsContent
      key={normalizedTargetDirectory}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
      onOpenEnv={onOpenEnv}
    />
  );
};
