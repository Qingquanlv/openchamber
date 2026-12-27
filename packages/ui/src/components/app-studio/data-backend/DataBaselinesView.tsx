import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useStudioBaselines, useStudioReadOnly } from '@/hooks/useAppMgmtQueries';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import type {
  StudioBaselineEntryV1,
  StudioBaselinesProjectionV1,
} from '@/lib/app-studio/apiSchemas';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { type BadgeTone, statusFill, statusText, studioBadge } from '../studioStatus';

export interface DataBaselinesViewProps {
  targetDirectory: string;
  sliceId: string | null;
  readOnly?: boolean;
}

type BaselineCheckItem = StudioBaselineEntryV1['forbidden_checks'][number];

const BaselineCheckList: React.FC<{
  checks: readonly BaselineCheckItem[];
  toneForCheck: (check: BaselineCheckItem) => BadgeTone;
  t: ReturnType<typeof useI18n>['t'];
}> = ({ checks, toneForCheck, t }) => (
  <ul className="space-y-1">
    {checks.map((check, checkIndex) => {
      const badge = studioBadge(toneForCheck(check));
      const checkId = `${check.table}.${check.column}=${check.value}:${check.expect}:${checkIndex}`;
      return (
        <li key={checkId} className="flex flex-wrap items-center gap-1.5">
          <code dir="ltr" className="font-mono text-foreground">
            {check.table}.{check.column} = {check.value}
          </code>
          <span className={cn('rounded px-1.5 py-0.5 font-medium', badge.className)}>
            {t(
              check.expect === 'absent'
                ? 'studio.appMgmt.baselines.checkAbsent'
                : 'studio.appMgmt.baselines.checkPresent',
            )}
          </span>
        </li>
      );
    })}
  </ul>
);

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
};

const baselineKey = (
  entry: Pick<StudioBaselineEntryV1, 'module' | 'baseline_id' | 'version'>,
): string => `${entry.module}/${entry.baseline_id}@${entry.version}`;

const DataBaselinesContent: React.FC<DataBaselinesViewProps> = ({
  targetDirectory,
  sliceId,
  readOnly,
}) => {
  const { t } = useI18n();
  const studioReadOnly = useStudioReadOnly();
  const effectiveReadOnly = readOnly ?? studioReadOnly;
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  const baselinesQuery = useStudioBaselines({
    enabled: true,
    targetDirectory,
    sliceId,
  });
  const [sealedCatalog, setSealedCatalog] = React.useState<StudioBaselinesProjectionV1 | null>(null);
  const catalog = sealedCatalog ?? baselinesQuery.data;
  const loading = baselinesQuery.status === 'loading' || baselinesQuery.status === 'idle';
  const error = baselinesQuery.error;

  const [moduleInput, setModuleInput] = React.useState('base');
  const [baselineIdInput, setBaselineIdInput] = React.useState('seed0');
  const [versionInput, setVersionInput] = React.useState('1');
  const [sourceMode, setSourceMode] = React.useState<'live_db' | 'sql'>('live_db');
  const [dumpSqlInput, setDumpSqlInput] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [createNotice, setCreateNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const [restoringKey, setRestoringKey] = React.useState<string | null>(null);
  const [restoreNotice, setRestoreNotice] = React.useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const handleRefresh = () => {
    setSealedCatalog(null);
    baselinesQuery.refresh();
  };

  const handleOpenFile = (filePath: string) => {
    const cleaned = filePath.trim();
    if (!cleaned) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleaned,
      targetDirectory,
    });
  };

  const handleInitBaseline = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (effectiveReadOnly) return;
    const mod = moduleInput.trim();
    const bid = baselineIdInput.trim();
    const ver = versionInput.trim();
    if (!mod || !bid || !ver) {
      setCreateNotice({ ok: false, text: t('studio.appMgmt.baselines.missingFieldsError') });
      return;
    }
    if (sourceMode === 'sql' && !dumpSqlInput.trim()) {
      setCreateNotice({ ok: false, text: t('studio.appMgmt.baselines.missingSqlError') });
      return;
    }

    setCreating(true);
    setCreateNotice(null);
    try {
      const res = await appStudioApi.initBaseline({
        targetDir: targetDirectory,
        sliceId: sliceId ?? undefined,
        module: mod,
        baselineId: bid,
        version: ver,
        exportLiveDb: sourceMode === 'live_db',
        dumpSql: sourceMode === 'sql' ? dumpSqlInput : undefined,
      });
      setSealedCatalog(res.catalog);
      setCreateNotice({
        ok: true,
        text: t(
          res.exported_live_db
            ? 'studio.appMgmt.baselines.sealedLiveDb'
            : 'studio.appMgmt.baselines.sealedSqlImport',
          { label: `${res.module}/${res.baseline_id}@v${res.version}` },
        ),
      });
      if (sourceMode === 'sql') {
        setDumpSqlInput('');
      }
    } catch (err) {
      setCreateNotice({
        ok: false,
        text: err instanceof Error ? err.message : t('studio.appMgmt.baselines.prepareFailed'),
      });
    } finally {
      setCreating(false);
    }
  };

  const handleRestoreBaseline = async (entry: StudioBaselineEntryV1) => {
    if (effectiveReadOnly) return;
    const key = baselineKey(entry);
    setRestoringKey(key);
    setRestoreNotice(null);
    try {
      const res = await appStudioApi.resetBaseline(targetDirectory, {
        module: entry.module,
        baselineId: entry.baseline_id,
        version: entry.version,
      });
      setRestoreNotice({
        ok: res.ok,
        text: res.ok
          ? t('studio.appMgmt.baselines.restoreSuccess', {
              label: `${entry.module}/${entry.baseline_id}@v${entry.version}`,
              mode: res.mode,
              passed: res.checks_passed,
            })
          : res.errors.join('; ') ||
            t('studio.appMgmt.baselines.restoreFailed', { id: entry.baseline_id }),
      });
    } catch (err) {
      setRestoreNotice({
        ok: false,
        text:
          err instanceof Error
            ? err.message
            : t('studio.appMgmt.baselines.restoreFailed', { id: entry.baseline_id }),
      });
    } finally {
      setRestoringKey(null);
    }
  };

  if (loading && !catalog) {
    return (
      <div
        data-baselines-view="true"
        className="flex h-full items-center justify-center gap-2 p-6 text-xs text-muted-foreground"
      >
        <Icon name="loader-4" className="size-4 animate-spin" />
        <span>{t('studio.appMgmt.baselines.loadingCatalog')}</span>
      </div>
    );
  }

  if (error && !catalog) {
    return (
      <div
        data-baselines-view="true"
        className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground"
      >
        <Icon name="error-warning" className={cn('size-6', statusText.error)} />
        <p className={statusText.error}>{error}</p>
        <Button type="button" size="sm" variant="outline" onClick={handleRefresh}>
          {t('studio.appMgmt.permissions.retry')}
        </Button>
      </div>
    );
  }

  const baselines = catalog?.baselines ?? [];

  return (
    <div
      data-baselines-view="true"
      className="flex h-full min-h-0 flex-col overflow-y-auto bg-background p-4 [overflow-wrap:anywhere]"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        <section data-baselines-catalog-section="true" className="oc-tile rounded-xl p-4">
          <div className="flex flex-nowrap items-center justify-between gap-2 border-b border-edge-muted pb-2.5">
            <div className="flex min-w-0 flex-nowrap items-center gap-2">
              <Icon name="archive-stack" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="truncate typography-ui-label font-semibold text-foreground">
                {t('studio.appMgmt.baselines.catalogTitle', { count: baselines.length })}
              </h3>
              <span className="oc-tile-inset inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 typography-micro font-medium text-foreground">
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    catalog?.database_configured
                      ? 'bg-[var(--status-success)]'
                      : 'bg-[var(--status-warning)]',
                  )}
                />
                <span className="whitespace-nowrap">
                  {t(
                    catalog?.database_configured
                      ? 'studio.appMgmt.baselines.dbConfigured'
                      : 'studio.appMgmt.baselines.dbNotDetected',
                  )}
                </span>
              </span>
            </div>

            <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
              {baselines.length > 0 && catalog?.catalog_path ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenFile(catalog.catalog_path)}
                  className="shrink-0"
                >
                  <Icon name="file-code" className="size-3.5 text-muted-foreground" />
                  <span>catalog.json</span>
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={t('studio.appMgmt.baselines.refreshAria')}
                onClick={handleRefresh}
                className="oc-quiet-icon shrink-0"
              >
                <Icon
                  name={loading ? 'loader-4' : 'refresh'}
                  className={cn('size-3.5', loading && 'animate-spin')}
                />
              </Button>
            </div>
          </div>

          <p
            data-baselines-catalog-note="true"
            className="mt-2.5 typography-micro text-muted-foreground"
          >
            {t('studio.appMgmt.baselines.catalogVsLiveNote')}
          </p>

          {error ? (
            <div
              role="alert"
              data-baselines-refresh-error="true"
              className={cn(
                'mt-2.5 flex items-center gap-2 rounded-lg px-3 py-2 typography-meta',
                statusFill.error,
                statusText.error,
              )}
            >
              <Icon name="error-warning" className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{error}</span>
              <Button type="button" size="sm" variant="outline" onClick={handleRefresh} className="shrink-0">
                {t('studio.appMgmt.permissions.retry')}
              </Button>
            </div>
          ) : null}

          {restoreNotice ? (
            <p
              role={restoreNotice.ok ? 'status' : 'alert'}
              data-baselines-restore-notice="true"
              className={cn(
                'mt-2.5 text-xs',
                restoreNotice.ok ? statusText.success : statusText.error,
              )}
            >
              {restoreNotice.text}
            </p>
          ) : null}

          {baselines.length === 0 ? (
            <div
              data-baselines-empty="true"
              className="mt-3 oc-tile-inset rounded-lg p-4 text-center text-xs text-muted-foreground"
            >
              {effectiveReadOnly ? (
                <p>{t('studio.appMgmt.baselines.readOnlyEmpty')}</p>
              ) : (
                <>
                  <p>{t('studio.appMgmt.baselines.writableEmptyLine1')}</p>
                  <p className="mt-1">{t('studio.appMgmt.baselines.writableEmptyLine2')}</p>
                </>
              )}
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-2.5">
              {baselines.map((entry) => {
                const key = baselineKey(entry);
                const isRestoring = restoringKey === key;
                return (
                  <article
                    key={key}
                    data-baseline-entry={key}
                    className="space-y-2.5 oc-tile-inset rounded-lg p-3"
                  >
                    <div className="flex flex-nowrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
                        <span className="truncate font-mono typography-ui-label font-semibold text-foreground" dir="ltr">
                          {entry.module}/{entry.baseline_id}
                        </span>
                        <span className="oc-tile-inset shrink-0 rounded px-1.5 py-0.5 font-mono typography-micro text-muted-foreground" dir="ltr">
                          v{entry.version}
                        </span>
                        <span
                          data-baseline-integrity={entry.integrity_ok ? 'ok' : 'error'}
                          className="oc-tile-inset inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 typography-micro font-medium text-foreground"
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              entry.integrity_ok
                                ? 'bg-[var(--status-success)]'
                                : 'bg-[var(--status-error)]',
                            )}
                          />
                          <span>
                            {t(
                              entry.integrity_ok
                                ? 'studio.appMgmt.baselines.integrityOk'
                                : 'studio.appMgmt.baselines.integrityError',
                            )}
                          </span>
                        </span>
                        <span
                          data-baseline-stored-badge={key}
                          title={t('studio.appMgmt.baselines.catalogVsLiveNote')}
                          className="oc-tile-inset shrink-0 rounded px-1.5 py-0.5 typography-micro text-muted-foreground"
                        >
                          {t('studio.appMgmt.baselines.storedSnapshotBadge')}
                        </span>
                      </div>

                      {!effectiveReadOnly ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={restoringKey !== null || !entry.integrity_ok}
                          data-baseline-restore={key}
                          onClick={() => void handleRestoreBaseline(entry)}
                          className="shrink-0"
                        >
                          <Icon
                            name={isRestoring ? 'loader-4' : 'restart'}
                            className={cn(
                              'size-3.5 text-muted-foreground',
                              isRestoring && 'animate-spin',
                            )}
                          />
                          <span>{t('studio.appMgmt.baselines.restoreAction')}</span>
                        </Button>
                      ) : null}
                    </div>

                    {entry.integrity_error ? (
                      <p role="alert" className={cn('typography-micro', statusText.error)}>
                        {entry.integrity_error}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 font-mono typography-micro text-muted-foreground tabular-nums">
                      <span title={entry.dump_sha256}>
                        {t('studio.appMgmt.baselines.metaDump', {
                          hash: entry.dump_sha256.slice(0, 12),
                          size: formatBytes(entry.dump_size_bytes),
                        })}
                      </span>
                      <span>
                        {t('studio.appMgmt.baselines.metaSchema', { id: entry.schema_id })}
                      </span>
                      <span>
                        {t('studio.appMgmt.baselines.metaGuarantees', {
                          count: entry.guarantees.length,
                        })}
                      </span>
                      {entry.forbidden_checks.length > 0 ? (
                        <span>
                          {t('studio.appMgmt.baselines.metaForbidden', {
                            count: entry.forbidden_checks.length,
                          })}
                        </span>
                      ) : null}
                    </div>

                    {entry.table_names.length > 0 ? (
                      <div data-baseline-tables={key} className="space-y-1">
                        <p className="typography-micro font-medium text-muted-foreground">
                          {t('studio.appMgmt.baselines.tablesLabel', {
                            count: entry.table_names.length,
                          })}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 typography-micro">
                          {entry.table_names.map((tableName) => (
                            <span
                              key={tableName}
                              dir="ltr"
                              className="oc-tile-inset rounded-md px-2 py-0.5 font-mono text-foreground"
                            >
                              {tableName}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {entry.guarantees.length > 0 ? (
                      <div className="space-y-1.5 typography-micro">
                        {entry.guarantees.map((guarantee) => (
                          <div
                            key={guarantee.name}
                            className="oc-tile-inset space-y-1 rounded-md px-2.5 py-2"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span dir="ltr" className="font-mono font-semibold text-foreground">
                                {guarantee.name}
                              </span>
                              {guarantee.description ? (
                                <span className="text-muted-foreground">{guarantee.description}</span>
                              ) : null}
                              {guarantee.auth_login_path ? (
                                <span
                                  dir="ltr"
                                  className="oc-tile-inset rounded px-1.5 py-0.5 font-mono text-muted-foreground"
                                >
                                  {guarantee.auth_login_path}
                                </span>
                              ) : null}
                            </div>
                            {guarantee.checks.length > 0 ? (
                              <div
                                data-baseline-guarantee-checks={`${key}:${guarantee.name}`}
                                className="space-y-1 pt-0.5"
                              >
                                <p className="font-medium text-muted-foreground">
                                  {t('studio.appMgmt.baselines.checksLabel', {
                                    count: guarantee.checks.length,
                                  })}
                                </p>
                                <BaselineCheckList
                                  checks={guarantee.checks}
                                  toneForCheck={(check) =>
                                    check.expect === 'absent' ? 'warning' : 'neutral'
                                  }
                                  t={t}
                                />
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {entry.forbidden_checks.length > 0 ? (
                      <div data-baseline-forbidden-checks={key} className="space-y-1 typography-micro">
                        <p className="font-medium text-muted-foreground">
                          {t('studio.appMgmt.baselines.forbiddenChecksLabel', {
                            count: entry.forbidden_checks.length,
                          })}
                        </p>
                        <BaselineCheckList
                          checks={entry.forbidden_checks}
                          toneForCheck={() => 'error'}
                          t={t}
                        />
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        data-baseline-open-profile={key}
                        onClick={() => handleOpenFile(entry.profile_path)}
                        className="inline-flex max-w-full items-center gap-1 typography-micro text-muted-foreground hover:text-foreground hover:underline"
                      >
                        <Icon name="file-code" className="size-3 shrink-0" />
                        <span className="truncate font-mono" dir="ltr">
                          {entry.profile_path}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-baseline-open-dump={key}
                        onClick={() => handleOpenFile(entry.dump_path)}
                        className="inline-flex max-w-full items-center gap-1 typography-micro text-muted-foreground hover:text-foreground hover:underline"
                      >
                        <Icon name="file-code" className="size-3 shrink-0" />
                        <span className="truncate font-mono" dir="ltr">
                          {entry.dump_path}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {!effectiveReadOnly ? (
          <section data-baselines-init-section="true" className="oc-tile rounded-xl p-4">
            <div className="flex items-center gap-2 border-b border-edge-muted pb-2.5">
              <Icon name="add" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="typography-ui-label font-semibold text-foreground">
                {t('studio.appMgmt.baselines.createTitle')}
              </h3>
            </div>

            <form
              data-baselines-init-form="true"
              onSubmit={(event) => void handleInitBaseline(event)}
              className="mt-3 flex flex-col gap-3 text-xs"
            >
              <div className="flex flex-wrap items-end gap-2.5">
                <label className="flex min-w-0 flex-[1_1_8rem] flex-col gap-1">
                  <span className="typography-micro text-muted-foreground">
                    {t('studio.appMgmt.baselines.moduleField')}
                  </span>
                  <input
                    type="text"
                    data-baseline-init-module="true"
                    value={moduleInput}
                    onChange={(event) => setModuleInput(event.target.value)}
                    placeholder="base"
                    className="h-7 w-full min-w-0 rounded border border-border bg-background px-2 font-mono text-xs"
                  />
                </label>
                <label className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1">
                  <span className="typography-micro text-muted-foreground">
                    {t('studio.appMgmt.baselines.idField')}
                  </span>
                  <input
                    type="text"
                    data-baseline-init-id="true"
                    value={baselineIdInput}
                    onChange={(event) => setBaselineIdInput(event.target.value)}
                    placeholder="seed0"
                    className="h-7 w-full min-w-0 rounded border border-border bg-background px-2 font-mono text-xs"
                  />
                </label>
                <label className="flex w-24 shrink-0 flex-col gap-1">
                  <span className="typography-micro text-muted-foreground">
                    {t('studio.appMgmt.baselines.versionField')}
                  </span>
                  <input
                    type="text"
                    data-baseline-init-version="true"
                    value={versionInput}
                    onChange={(event) => setVersionInput(event.target.value)}
                    placeholder="1"
                    className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-0.5 oc-recessed rounded-lg p-0.5">
                  <button
                    type="button"
                    data-baseline-source-mode="live_db"
                    aria-pressed={sourceMode === 'live_db'}
                    onClick={() => setSourceMode('live_db')}
                    className={cn(
                      'rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                      sourceMode === 'live_db'
                        ? 'oc-raised text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t('studio.appMgmt.baselines.exportLiveDb')}
                  </button>
                  <button
                    type="button"
                    data-baseline-source-mode="sql"
                    aria-pressed={sourceMode === 'sql'}
                    onClick={() => setSourceMode('sql')}
                    className={cn(
                      'rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                      sourceMode === 'sql'
                        ? 'oc-raised text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t('studio.appMgmt.baselines.importSql')}
                  </button>
                </div>
              </div>

              {sourceMode === 'sql' ? (
                <label className="flex flex-col gap-1">
                  <span className="typography-micro text-muted-foreground">
                    {t('studio.appMgmt.baselines.sqlLabel')}
                  </span>
                  <textarea
                    rows={4}
                    data-baseline-init-sql="true"
                    value={dumpSqlInput}
                    onChange={(event) => setDumpSqlInput(event.target.value)}
                    placeholder="-- INSERT INTO ..."
                    className="w-full rounded border border-border bg-background p-2 font-mono text-xs"
                  />
                </label>
              ) : null}

              <div className="flex items-center justify-end">
                <Button
                  type="submit"
                  size="sm"
                  disabled={creating}
                  data-baseline-init-submit="true"
                  className="shrink-0"
                >
                  <Icon
                    name={creating ? 'loader-4' : 'check'}
                    className={cn('size-3.5', creating && 'animate-spin')}
                  />
                  <span>{t('studio.appMgmt.baselines.createAction')}</span>
                </Button>
              </div>

              {createNotice ? (
                <p
                  role={createNotice.ok ? 'status' : 'alert'}
                  data-baselines-init-notice="true"
                  className={cn(
                    'text-xs',
                    createNotice.ok ? statusText.success : statusText.error,
                  )}
                >
                  {createNotice.text}
                </p>
              ) : null}
            </form>
          </section>
        ) : null}
      </div>
    </div>
  );
};

export const DataBaselinesView: React.FC<DataBaselinesViewProps> = ({
  targetDirectory,
  sliceId,
  readOnly,
}) => {
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <DataBaselinesContent
      key={`${runtimeKey}::${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
      readOnly={readOnly}
    />
  );
};
