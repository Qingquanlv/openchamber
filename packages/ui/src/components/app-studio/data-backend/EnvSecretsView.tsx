import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useEnsureStudioSettings, useStudioReadOnly } from '@/hooks/useAppMgmtQueries';
import { appStudioApi, AppStudioApiError } from '@/lib/app-studio/apiClient';
import { formatCaughtError } from '@/lib/app-studio/appStudioUtils';
import { useI18n } from '@/lib/i18n';
import {
  captureRuntimeInstance,
  getRuntimeKey,
  subscribeRuntimeEndpointChanged,
} from '@/lib/runtime-switch';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { statusFill, statusText, studioBadge } from '../studioStatus';
import { StudioSettingsSection } from './StudioQueryBody';

export interface EnvSecretsViewProps {
  targetDirectory: string;
}

const SECRET_KEY_RE = /(SECRET|PASSWORD|TOKEN|KEY)/i;

const EnvSecretsContent: React.FC<EnvSecretsViewProps> = ({ targetDirectory }) => {
  const { t } = useI18n();
  const readOnly = useStudioReadOnly();
  const settings = useAppStudioStageStore((state) => state.settingsByDir[targetDirectory]);
  const settingsStatus = useAppStudioStageStore(
    (state) => state.settingsStatusByDir[targetDirectory],
  );
  const storeSaving = useAppStudioStageStore((state) => state.settingsSaving);

  useEnsureStudioSettings(true, targetDirectory);

  const [envDrafts, setEnvDrafts] = React.useState<Map<string, string>>(() => new Map());
  const [revealedSecrets, setRevealedSecrets] = React.useState<Set<string>>(() => new Set());
  const [newEnvKey, setNewEnvKey] = React.useState('');
  const [newEnvValue, setNewEnvValue] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [envNotice, setEnvNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const missingSet = React.useMemo(
    () => new Set(settings?.missing_env_keys ?? []),
    [settings?.missing_env_keys],
  );
  const protectedSet = React.useMemo(
    () => new Set((settings?.protected_env_keys ?? []).map((key) => key.trim().toUpperCase())),
    [settings?.protected_env_keys],
  );
  const isProtectedKey = React.useCallback(
    (key: string) => protectedSet.has(key.trim().toUpperCase()),
    [protectedSet],
  );

  const mergedEnvRows = React.useMemo(() => {
    const seen = new Set<string>();
    const rows: Array<{
      key: string;
      value: string;
      isSecret: boolean;
      missing: boolean;
      isProtected: boolean;
    }> = [];
    for (const missingKey of settings?.missing_env_keys ?? []) {
      if (seen.has(missingKey)) continue;
      seen.add(missingKey);
      rows.push({
        key: missingKey,
        value: settings?.env_vars[missingKey] ?? '',
        isSecret: SECRET_KEY_RE.test(missingKey),
        missing: true,
        isProtected: isProtectedKey(missingKey),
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
        isProtected: isProtectedKey(entry.key),
      });
    }
    return rows;
  }, [isProtectedKey, missingSet, settings]);

  const handleToggleSecret = (key: string) => {
    setRevealedSecrets((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleDraftChange = (key: string, value: string) => {
    if (isProtectedKey(key)) return;
    setEnvDrafts((prev) => {
      const next = new Map(prev);
      next.set(key, value);
      return next;
    });
  };

  const handleSaveEnv = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!settings || settingsStatus !== 'loaded') return;
    setEnvNotice(null);

    const trimmedNewKey = newEnvKey.trim();
    if (trimmedNewKey && isProtectedKey(trimmedNewKey)) {
      setEnvNotice({
        ok: false,
        text: t('studio.appMgmt.env.protectedKeyError', { key: trimmedNewKey }),
      });
      return;
    }

    const updates: { [key: string]: string } = {};
    for (const row of mergedEnvRows) {
      if (row.isProtected || isProtectedKey(row.key)) continue;
      const draft = envDrafts.get(row.key);
      if (draft !== undefined) {
        updates[row.key] = draft;
      }
    }
    if (trimmedNewKey) {
      updates[trimmedNewKey] = newEnvValue;
    }
    if (Object.keys(updates).length === 0) {
      setEnvNotice({ ok: true, text: t('studio.appMgmt.env.noChanges') });
      return;
    }

    const isCurrentRuntime = captureRuntimeInstance();
    setSaving(true);
    try {
      const updated = await appStudioApi.updateSettings({
        targetDir: targetDirectory,
        envUpdates: updates,
      });
      if (!isCurrentRuntime()) return;
      useAppStudioStageStore.setState((state) => ({
        settingsByDir: {
          ...state.settingsByDir,
          [targetDirectory]: updated,
        },
        settingsStatusByDir: {
          ...state.settingsStatusByDir,
          [targetDirectory]: 'loaded',
        },
      }));
      setEnvDrafts(new Map());
      setNewEnvKey('');
      setNewEnvValue('');
      setEnvNotice({ ok: true, text: t('studio.appMgmt.env.saved', { path: updated.env_path }) });
    } catch (error) {
      if (!isCurrentRuntime()) return;
      if (
        error instanceof AppStudioApiError &&
        error.status === 403 &&
        error.code === 'protected_env_key'
      ) {
        const normalizedErrorMessage = error.message.toUpperCase();
        const matchedKey = Object.keys(updates).find((key) =>
          normalizedErrorMessage.includes(key.toUpperCase()),
        );
        setEnvNotice({
          ok: false,
          text: matchedKey
            ? t('studio.appMgmt.env.protectedKeyError', { key: matchedKey })
            : t('studio.appMgmt.env.protectedKeyRejected'),
        });
      } else {
        setEnvNotice({
          ok: false,
          text: formatCaughtError(error, t('studio.appMgmt.env.saveFailed')),
        });
      }
    } finally {
      if (isCurrentRuntime()) {
        setSaving(false);
      }
    }
  };

  const missingBadge = studioBadge('warning');
  const protectedBadge = studioBadge('neutral');
  const isBusy = saving || storeSaving;
  const inputsDisabled = isBusy || settingsStatus !== 'loaded';

  return (
    <div
      data-env-secrets-view="true"
      className="flex h-full min-h-0 min-w-0 flex-col overflow-y-auto bg-background p-4 [overflow-wrap:anywhere]"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        <StudioSettingsSection kind="env" targetDirectory={targetDirectory}>
          <div className="flex flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted pb-2.5">
            <div className="flex min-w-0 shrink-0 flex-nowrap items-center gap-2">
              <Icon name="lock" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="whitespace-nowrap typography-ui-label font-semibold text-foreground">
                {t('studio.appMgmt.env.title', { path: settings?.env_path ?? '.env' })}
              </h3>
              {(settings?.missing_env_keys.length ?? 0) > 0 ? (
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 typography-micro font-medium',
                    missingBadge.className,
                  )}
                >
                  <span className={cn('size-1.5 shrink-0 rounded-full', missingBadge.dotClassName)} />
                  <span>
                    {t('studio.appMgmt.env.missingCount', {
                      count: settings?.missing_env_keys.length ?? 0,
                    })}
                  </span>
                </span>
              ) : null}
            </div>
            {settingsStatus === 'loading' ? (
              <Icon name="loader-4" className="size-4 shrink-0 animate-spin text-muted-foreground" />
            ) : null}
          </div>

          {readOnly ? (
            <div
              role="status"
              data-env-readonly-hint="true"
              className={cn(
                'flex items-start gap-2 rounded-lg px-3 py-2 typography-meta',
                statusFill.warning,
                statusText.warning,
              )}
            >
              <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
              <span>{t('studio.appMgmt.env.readOnlyHint')}</span>
            </div>
          ) : null}

          <form
            onSubmit={(event) => void handleSaveEnv(event)}
            className="mt-1 flex flex-col gap-2.5"
          >
            {mergedEnvRows.length === 0 ? (
              <p className="typography-meta text-muted-foreground">
                {t('studio.appMgmt.env.empty')}
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {mergedEnvRows.map((entry) => {
                  const val = envDrafts.get(entry.key) ?? entry.value;
                  const revealed = revealedSecrets.has(entry.key);
                  return (
                    <div
                      key={entry.key}
                      data-env-missing-key={entry.missing ? entry.key : undefined}
                      data-env-protected-key={entry.isProtected ? entry.key : undefined}
                      className={cn(
                        'oc-tile-inset flex flex-wrap items-center gap-2 rounded-lg px-2.5 py-2',
                        entry.missing && statusFill.warning,
                      )}
                    >
                      <div className="flex min-w-0 flex-[1_1_11rem] items-center gap-1.5">
                        <code
                          dir="ltr"
                          title={entry.key}
                          className="truncate font-mono typography-micro font-medium text-foreground"
                        >
                          {entry.key}
                        </code>
                        {entry.isProtected ? (
                          <span
                            className={cn(
                              'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 typography-micro font-medium',
                              protectedBadge.className,
                            )}
                          >
                            <Icon name="lock" className="size-3 shrink-0" />
                            <span>{t('studio.appMgmt.env.protectedBadge')}</span>
                          </span>
                        ) : null}
                        {entry.missing ? (
                          <span
                            className={cn(
                              'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 typography-micro font-medium',
                              missingBadge.className,
                            )}
                          >
                            <span className={cn('size-1.5 rounded-full', missingBadge.dotClassName)} />
                            <span>{t('studio.appMgmt.env.missingBadge')}</span>
                          </span>
                        ) : null}
                      </div>

                      <div className="flex min-w-0 flex-[2_1_12rem] items-center gap-1.5">
                        <Input
                          dir="ltr"
                          type={entry.isSecret && !revealed ? 'password' : 'text'}
                          value={val}
                          readOnly={entry.isProtected}
                          disabled={entry.isProtected || inputsDisabled}
                          data-env-input={entry.key}
                          placeholder={
                            entry.missing
                              ? t('studio.appMgmt.env.missingPlaceholder', { key: entry.key })
                              : ''
                          }
                          onChange={(event) => handleDraftChange(entry.key, event.target.value)}
                          className="min-w-0 flex-1 font-mono"
                        />
                        {entry.isSecret ? (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            aria-label={
                              revealed
                                ? t('studio.appMgmt.env.hideSecretAria', { key: entry.key })
                                : t('studio.appMgmt.env.showSecretAria', { key: entry.key })
                            }
                            onClick={() => handleToggleSecret(entry.key)}
                            className="oc-quiet-icon shrink-0"
                          >
                            <Icon name={revealed ? 'eye-off' : 'eye'} className="size-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Input
                dir="ltr"
                type="text"
                value={newEnvKey}
                disabled={inputsDisabled}
                data-env-new-key="true"
                onChange={(event) => setNewEnvKey(event.target.value)}
                placeholder={t('studio.appMgmt.env.newKeyPlaceholder')}
                aria-label={t('studio.appMgmt.env.newKeyAria')}
                className="min-w-0 flex-[1_1_10rem] font-mono"
              />
              <Input
                dir="ltr"
                type="text"
                value={newEnvValue}
                disabled={inputsDisabled}
                data-env-new-value="true"
                onChange={(event) => setNewEnvValue(event.target.value)}
                placeholder={t('studio.appMgmt.env.newValuePlaceholder')}
                aria-label={t('studio.appMgmt.env.newValueAria')}
                className="min-w-0 flex-[1_1_10rem] font-mono"
              />
              <Button
                type="submit"
                size="default"
                disabled={inputsDisabled}
                data-settings-save-env="true"
                className="shrink-0 whitespace-nowrap"
              >
                <Icon name={isBusy ? 'loader-4' : 'check'} className={cn('size-3.5', isBusy && 'animate-spin')} />
                <span>{t('studio.appMgmt.env.save')}</span>
              </Button>
            </div>

            {envNotice ? (
              <p
                role={envNotice.ok ? 'status' : 'alert'}
                className={cn(
                  'typography-meta',
                  envNotice.ok ? statusText.success : statusText.error,
                )}
              >
                {envNotice.text}
              </p>
            ) : null}
          </form>
        </StudioSettingsSection>
      </div>
    </div>
  );
};

export const EnvSecretsView: React.FC<EnvSecretsViewProps> = ({ targetDirectory }) => {
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <EnvSecretsContent
      key={`${runtimeKey}::${normalizedTargetDirectory}`}
      targetDirectory={normalizedTargetDirectory}
    />
  );
};
