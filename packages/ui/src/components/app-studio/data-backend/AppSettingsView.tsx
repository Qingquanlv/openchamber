import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { StudioSettingsSection } from './StudioQueryBody';
import { useAppSettingsRuntime } from '@/hooks/useAppStudioDataBackend';
import { cn } from '@/lib/utils';
import {
  resolvePreviewWorkspaceKey,
  useAppStudioStageStore,
} from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { SettingsDevServerSection } from './SettingsDevServerSection';

interface AppSettingsViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

const AppSettingsContent: React.FC<AppSettingsViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const settings = useAppStudioStageStore((state) => state.settingsByDir[targetDirectory]);
  const settingsStatus = useAppStudioStageStore(
    (state) => state.settingsStatusByDir[targetDirectory],
  );
  const settingsSaving = useAppStudioStageStore((state) => state.settingsSaving);
  const saveEnvUpdates = useAppStudioStageStore((state) => state.saveEnvUpdates);

  const { discovery, refreshDevServers } = useAppSettingsRuntime({
    enabled: true,
    targetDirectory,
  });

  const [envDrafts, setEnvDrafts] = React.useState<{ [key: string]: string }>({});
  const [revealedSecrets, setRevealedSecrets] = React.useState<{ [key: string]: boolean }>({});
  const [newEnvKey, setNewEnvKey] = React.useState('');
  const [newEnvValue, setNewEnvValue] = React.useState('');
  const [envNotice, setEnvNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const missingSet = React.useMemo(
    () => new Set(settings?.missing_env_keys ?? []),
    [settings?.missing_env_keys],
  );

  const mergedEnvRows = React.useMemo(() => {
    const seen = new Set<string>();
    const rows: Array<{ key: string; value: string; isSecret: boolean; missing: boolean }> = [];
    for (const missingKey of settings?.missing_env_keys ?? []) {
      if (seen.has(missingKey)) continue;
      seen.add(missingKey);
      rows.push({
        key: missingKey,
        value: settings?.env_vars[missingKey] ?? '',
        isSecret: /(SECRET|PASSWORD|TOKEN|KEY)/i.test(missingKey),
        missing: true,
      });
    }
    for (const entry of settings?.env_entries ?? []) {
      if (seen.has(entry.key)) continue;
      seen.add(entry.key);
      rows.push({
        key: entry.key,
        value: entry.value,
        isSecret: entry.is_secret,
        missing: missingSet.has(entry.key),
      });
    }
    return rows;
  }, [missingSet, settings]);

  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, targetDirectory);

  const handleSaveEnv = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings || settingsStatus !== 'loaded') return;
    setEnvNotice(null);
    const updates: { [key: string]: string } = {};
    for (const row of mergedEnvRows) {
      if (Object.prototype.hasOwnProperty.call(envDrafts, row.key)) {
        updates[row.key] = envDrafts[row.key];
      }
    }
    if (newEnvKey.trim()) {
      updates[newEnvKey.trim()] = newEnvValue;
    }
    if (Object.keys(updates).length === 0) {
      setEnvNotice({ ok: true, text: '没有需要保存的环境变量变更。' });
      return;
    }
    const updated = await saveEnvUpdates(targetDirectory, updates);
    if (updated) {
      setEnvDrafts({});
      setNewEnvKey('');
      setNewEnvValue('');
      setEnvNotice({ ok: true, text: `已保存到 ${updated.env_path}` });
    } else {
      setEnvNotice({ ok: false, text: '保存 .env 失败，请检查键名与权限。' });
    }
  };

  return (
    <div
      data-app-settings-view="true"
      className="flex h-full min-h-0 flex-col overflow-y-auto bg-background p-4 [overflow-wrap:anywhere]"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        <StudioSettingsSection kind="env" targetDirectory={targetDirectory}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted pb-2.5">
            <div className="flex items-center gap-2">
              <Icon name="lock" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="typography-ui-label font-semibold text-foreground">
                环境变量配置（{settings?.env_path ?? '.env'}）
              </h3>
              {(settings?.missing_env_keys.length ?? 0) > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 typography-micro font-medium text-foreground">
                  <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]" />
                  <span>缺失 {settings?.missing_env_keys.length} 项</span>
                </span>
              ) : null}
            </div>
            {settingsStatus === 'loading' ? (
              <Icon name="loader-4" className="size-4 animate-spin text-muted-foreground" />
            ) : null}
          </div>

          <form
            onSubmit={(event) => void handleSaveEnv(event)}
            className="mt-3 flex flex-col gap-2.5"
          >
            {mergedEnvRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                当前工作区 .env 暂无配置项，可在下方新增。
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {mergedEnvRows.map((entry) => {
                  const val = envDrafts[entry.key] ?? entry.value;
                  const revealed = Boolean(revealedSecrets[entry.key]);
                  return (
                    <div
                      key={entry.key}
                      data-env-missing-key={entry.missing ? entry.key : undefined}
                      className={cn(
                        'flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5',
                        entry.missing
                          ? 'border-amber-500/50 bg-amber-500/5'
                          : 'border-border/60 bg-background',
                      )}
                    >
                      <div className="flex min-w-0 flex-[1_1_11rem] items-center gap-1.5">
                        <span
                          title={entry.key}
                          className="truncate font-mono typography-micro font-medium text-foreground"
                        >
                          {entry.key}
                        </span>
                        {entry.missing ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 typography-micro font-medium text-foreground">
                            <span className="size-1.5 rounded-full bg-[var(--status-warning)]" />
                            <span>缺失</span>
                          </span>
                        ) : null}
                      </div>
                      <div className="flex min-w-0 flex-[2_1_12rem] items-center gap-1.5">
                        <input
                          type={entry.isSecret && !revealed ? 'password' : 'text'}
                          value={val}
                          data-env-input={entry.key}
                          placeholder={entry.missing ? `请填写 ${entry.key}` : ''}
                          onChange={(event) => {
                            const next = event.target.value;
                            setEnvDrafts((prev) => ({ ...prev, [entry.key]: next }));
                          }}
                          className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 font-mono text-xs text-foreground"
                        />
                        {entry.isSecret ? (
                          <button
                            type="button"
                            aria-label={revealed ? `隐藏 ${entry.key}` : `显示 ${entry.key}`}
                            onClick={() =>
                              setRevealedSecrets((prev) => ({
                                ...prev,
                                [entry.key]: !prev[entry.key],
                              }))
                            }
                            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted"
                          >
                            <Icon name={revealed ? 'eye-off' : 'eye'} className="size-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={newEnvKey}
                onChange={(event) => setNewEnvKey(event.target.value)}
                placeholder="新增变量名 (如 REDIS_URL)"
                aria-label="新增环境变量名"
                className="h-7 min-w-0 flex-[1_1_10rem] rounded border border-border bg-background px-2 font-mono text-xs"
              />
              <input
                type="text"
                value={newEnvValue}
                onChange={(event) => setNewEnvValue(event.target.value)}
                placeholder="变量值"
                aria-label="新增环境变量值"
                className="h-7 min-w-0 flex-[1_1_10rem] rounded border border-border bg-background px-2 font-mono text-xs"
              />
              <Button
                type="submit"
                size="sm"
                disabled={settingsSaving || settingsStatus !== 'loaded'}
                data-settings-save-env="true"
                className="h-7 shrink-0 gap-1 whitespace-nowrap px-3 text-xs"
              >
                <Icon name="check" className="size-3.5" />
                <span>保存 .env</span>
              </Button>
            </div>

            {envNotice ? (
              <p
                role={envNotice.ok ? 'status' : 'alert'}
                className={cn(
                  'text-xs',
                  envNotice.ok ? 'text-[var(--status-success-text)]' : 'text-[var(--status-error-text)]',
                )}
              >
                {envNotice.text}
              </p>
            ) : null}
          </form>
        </StudioSettingsSection>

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
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <AppSettingsContent
      key={normalizedTargetDirectory}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
