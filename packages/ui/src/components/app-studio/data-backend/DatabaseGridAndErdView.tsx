import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioBaselines, useStudioReadOnly } from '@/hooks/useAppMgmtQueries';
import { useStudioErd, useStudioTablesAndRows, type StudioTablePage } from '@/hooks/useAppStudioDataBackend';
import { appStudioApi, AppStudioApiError } from '@/lib/app-studio/apiClient';
import type { JsonValue } from '@/lib/app-studio/apiSchemas';
import type { StudioDatabaseStatusV1 } from '@/lib/app-studio/appMgmtSchemas';
import { formatDbEngineLabel, resolveDbStatusTone } from '@/lib/app-studio/urlSanitizer';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { statusFill, statusText, studioBadge } from '../studioStatus';
import { attachContextToChat, buildTableDraftPayload } from './chatContextBridge';
import { DatabaseErdCanvas } from './DatabaseErdCanvas';
import {
  buildRowKey,
  buildRowPkValues,
  DATABASE_PAGE_SIZE_OPTIONS,
  DEFAULT_DATABASE_PAGE_SIZE,
  EMPTY_BASELINES,
  formatBaselineKey,
  formatCellValue,
  parseDatabasePageSize,
  parseEditedCellValue,
  resolveDbStatusNotice,
  type DatabasePageSize,
  type EditingCellState,
} from './databaseGridHelpers';
import { StudioQueryBody } from './StudioQueryBody';

export interface DatabaseGridAndErdViewProps {
  targetDirectory: string;
  sliceId: string | null;
  readOnly?: boolean;
  selectedTableOverride?: string | null;
  onSelectTableChange?: (tableName: string | null) => void;
  dbStatus?: StudioDatabaseStatusV1 | null;
}

const DatabaseGridAndErdContent: React.FC<DatabaseGridAndErdViewProps> = ({
  targetDirectory,
  sliceId,
  readOnly,
  selectedTableOverride,
  onSelectTableChange,
  dbStatus,
}) => {
  const { t } = useI18n();
  const studioReadOnly = useStudioReadOnly();
  const effectiveReadOnly = (readOnly ?? studioReadOnly) || Boolean(dbStatus?.read_only_override);

  const [viewMode, setViewMode] = React.useState<'grid' | 'erd'>('grid');
  const [selectedTable, setSelectedTable] = React.useState<string | null>(selectedTableOverride ?? null);
  const [prevTableOverride, setPrevTableOverride] = React.useState<string | null | undefined>(
    selectedTableOverride,
  );
  const [limit, setLimit] = React.useState<DatabasePageSize>(DEFAULT_DATABASE_PAGE_SIZE);
  const [offset, setOffset] = React.useState(0);
  const [editingCell, setEditingCell] = React.useState<EditingCellState | null>(null);
  const [savingCell, setSavingCell] = React.useState(false);
  const [cellError, setCellError] = React.useState<string | null>(null);
  const [lastPinnedHint, setLastPinnedHint] = React.useState<string | null>(null);
  const [selectedBaselineKey, setSelectedBaselineKey] = React.useState<string>('');
  const [resettingSeed, setResettingSeed] = React.useState(false);
  const [resetBanner, setResetBanner] = React.useState<{ ok: boolean; message: string } | null>(null);

  if (prevTableOverride !== selectedTableOverride) {
    setPrevTableOverride(selectedTableOverride);
    setSelectedTable(selectedTableOverride ?? null);
    setOffset(0);
    setEditingCell(null);
    setCellError(null);
    setLastPinnedHint(null);
  }

  const baselinesQuery = useStudioBaselines({
    enabled: !effectiveReadOnly,
    targetDirectory,
    sliceId,
  });
  const availableBaselines = baselinesQuery.data?.baselines ?? EMPTY_BASELINES;

  const effectiveBaseline = React.useMemo(() => {
    if (availableBaselines.length === 0) return null;
    return (
      availableBaselines.find((b) => formatBaselineKey(b) === selectedBaselineKey) ??
      availableBaselines[0]
    );
  }, [availableBaselines, selectedBaselineKey]);

  const {
    tablesStatus,
    tables,
    tablesError,
    effectiveTable,
    rowsStatus,
    page,
    rowsError,
    applyUpdatedRow,
    reloadTables,
    reloadRows,
  } = useStudioTablesAndRows({
    enabled: viewMode === 'grid',
    targetDirectory,
    selectedTable,
    limit,
    offset,
  });

  const erdState = useStudioErd({
    enabled: viewMode === 'erd',
    targetDirectory,
    sliceId,
  });

  const handleSelectTable = (tableName: string) => {
    setSelectedTable(tableName);
    setOffset(0);
    setEditingCell(null);
    setCellError(null);
    setLastPinnedHint(null);
    onSelectTableChange?.(tableName);
  };

  const handleAttachTable = (tableName: string) => {
    const hint = attachContextToChat(targetDirectory, buildTableDraftPayload(tableName));
    setLastPinnedHint(hint);
  };

  const handleAttachColumn = (tableName: string, col: StudioTablePage['columns'][number]) => {
    const hint = attachContextToChat(
      targetDirectory,
      buildTableDraftPayload(tableName, {
        name: col.name,
        type: col.type,
        nullable: col.nullable,
        primaryKey: col.primary_key,
        foreignKey: col.foreign_key,
      }),
    );
    setLastPinnedHint(hint);
  };

  const handleStartCellEdit = (
    rowKey: string,
    row: { [key: string]: JsonValue },
    columnName: string,
    columnType: string,
    nullable: boolean,
  ) => {
    if (effectiveReadOnly || !page || page.primary_keys.length === 0) return;
    const colMeta = page.columns.find((c) => c.name === columnName);
    if (colMeta?.primary_key || page.primary_keys.includes(columnName)) return;
    const rawVal = row[columnName];
    setCellError(null);
    setEditingCell({
      rowKey,
      columnName,
      pkValues: buildRowPkValues(row, page.primary_keys),
      draftValue: rawVal === null || rawVal === undefined ? '' : formatCellValue(rawVal),
      isNull: rawVal === null || rawVal === undefined,
      nullable,
      columnType,
    });
  };

  const handleCommitCellEdit = async () => {
    if (effectiveReadOnly || !editingCell || !effectiveTable || savingCell) return;
    setSavingCell(true);
    setCellError(null);
    try {
      const nextValue = parseEditedCellValue(
        editingCell.draftValue,
        editingCell.isNull,
        editingCell.columnType,
        t,
      );
      const updated = await appStudioApi.updateTableCell({
        targetDir: targetDirectory,
        table: effectiveTable,
        pkValues: editingCell.pkValues,
        column: editingCell.columnName,
        value: nextValue,
      });
      applyUpdatedRow(updated.pk_values, updated.row);
      setEditingCell(null);
    } catch (err) {
      const message =
        err instanceof AppStudioApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('studio.appMgmt.db.cellUpdateFailed');
      setCellError(message);
      setEditingCell(null);
    } finally {
      setSavingCell(false);
    }
  };

  const handleResetSeed0 = async () => {
    if (effectiveReadOnly) return;
    setResettingSeed(true);
    setResetBanner(null);
    setCellError(null);
    setEditingCell(null);
    const targetBaseline = effectiveBaseline;
    const label = targetBaseline
      ? `${targetBaseline.module}/${targetBaseline.baseline_id}@v${targetBaseline.version}`
      : 'seed0';
    try {
      const res = await appStudioApi.resetBaseline(
        targetDirectory,
        targetBaseline
          ? {
              module: targetBaseline.module,
              baselineId: targetBaseline.baseline_id,
              version: targetBaseline.version,
            }
          : { baselineId: 'seed0' },
      );
      if (res.ok) {
        setOffset(0);
      }
      setResetBanner({
        ok: res.ok,
        message: res.ok
          ? t('studio.appMgmt.db.resetSuccess', { label, mode: res.mode, passed: res.checks_passed })
          : res.errors.join('; ') || t('studio.appMgmt.db.resetFailed', { label }),
      });
      reloadTables();
      reloadRows();
    } catch (err) {
      setResetBanner({
        ok: false,
        message: err instanceof Error ? err.message : t('studio.appMgmt.db.resetFailed', { label }),
      });
    } finally {
      setResettingSeed(false);
    }
  };

  const canPrev = offset > 0;
  const canNext = page ? offset + page.limit < page.total_count : false;
  const dbEngineLabel = dbStatus ? formatDbEngineLabel(dbStatus.engine, t) : null;
  const dbStatusNotice = resolveDbStatusNotice(dbStatus, dbEngineLabel, t);

  const handlePageSizeChange = (value: string) => {
    const nextSize = parseDatabasePageSize(value);
    if (nextSize === null || nextSize === limit) return;
    setLimit(nextSize);
    setOffset(0);
    setEditingCell(null);
    setCellError(null);
  };

  const handleRefresh = () => {
    if (viewMode === 'grid') {
      reloadTables();
      reloadRows();
    } else {
      erdState.refresh();
    }
  };

  const dbBadge = dbStatus ? studioBadge(resolveDbStatusTone(dbStatus)) : null;

  const getCellTitle = (isPrimaryKey: boolean): string | undefined => {
    if (effectiveReadOnly || !page) return undefined;
    if (page.primary_keys.length === 0) return t('studio.appMgmt.db.noPrimaryKeyTitle');
    if (isPrimaryKey) return t('studio.appMgmt.db.primaryKeyReadOnlyTitle');
    return t('studio.appMgmt.db.doubleClickEditTitle');
  };

  return (
    <div data-database-grid-erd-view="true" className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted bg-background px-3 py-2">
        <div className="flex min-w-0 flex-nowrap items-center gap-2">
          {viewMode === 'grid' ? (
            <label className="flex min-w-0 shrink items-center gap-1.5 text-xs">
              <span className="shrink-0 font-medium text-muted-foreground">
                {t('studio.appMgmt.db.tableSelectLabel')}
              </span>
              <select
                aria-label={t('studio.appMgmt.db.tableSelectAria')}
                data-db-table-select="true"
                value={effectiveTable ?? ''}
                onChange={(event) => handleSelectTable(event.target.value)}
                disabled={tables.length === 0}
                className="h-7 min-w-0 max-w-52 rounded-md border border-edge-muted bg-background px-2 font-mono text-xs text-foreground"
              >
                {tables.length === 0 ? (
                  <option value="">{tablesStatus === 'loaded' ? t('studio.appMgmt.db.noTablesOption') : '-'}</option>
                ) : (
                  tables.map((tbl) => (
                    <option key={tbl.table_name} value={tbl.table_name}>
                      {tbl.table_name}
                      {tbl.model_name ? ` (${tbl.model_name})` : ''}
                    </option>
                  ))
                )}
              </select>
            </label>
          ) : (
            <span className="truncate typography-ui-label font-semibold text-foreground">
              {t('studio.appMgmt.db.erdHeading')}
            </span>
          )}

          {dbStatus && dbEngineLabel && dbBadge ? (
            <span
              data-db-engine-badge={dbStatus.engine}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 typography-micro font-medium',
                dbBadge.className,
              )}
            >
              <span className={cn('size-1.5 shrink-0 rounded-full', dbBadge.dotClassName)} />
              <span className="whitespace-nowrap">{dbEngineLabel}</span>
            </span>
          ) : null}

          {!effectiveReadOnly && availableBaselines.length > 1 ? (
            <select
              aria-label={t('studio.appMgmt.db.baselineSelectAria')}
              data-db-baseline-select="true"
              value={effectiveBaseline ? formatBaselineKey(effectiveBaseline) : ''}
              onChange={(event) => setSelectedBaselineKey(event.target.value)}
              className="h-7 min-w-0 max-w-44 rounded-md border border-edge-muted bg-background px-2 font-mono text-xs text-foreground"
            >
              {availableBaselines.map((b) => {
                const key = formatBaselineKey(b);
                return (
                  <option key={key} value={key}>
                    {b.module}/{b.baseline_id} (v{b.version})
                  </option>
                );
              })}
            </select>
          ) : null}

          {!effectiveReadOnly ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-db-reset-seed0="true"
              disabled={resettingSeed}
              onClick={() => void handleResetSeed0()}
              className="shrink-0"
            >
              <Icon
                name={resettingSeed ? 'loader-4' : 'restart'}
                className={cn('size-3.5 shrink-0 text-muted-foreground', resettingSeed && 'animate-spin')}
              />
              <span>
                {t('studio.appMgmt.db.resetAction', { id: effectiveBaseline?.baseline_id ?? 'seed0' })}
              </span>
            </Button>
          ) : null}

          {viewMode === 'grid' && effectiveTable ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-table-attach-chat="true"
              onClick={() => handleAttachTable(effectiveTable)}
              className="shrink-0"
            >
              <Icon name="chat-forward" className="size-3.5 shrink-0 text-muted-foreground" />
              <span>{t('studio.appMgmt.db.attachToChat')}</span>
            </Button>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          {lastPinnedHint ? (
            <span
              role="status"
              data-table-pinned-hint="true"
              className="max-w-56 truncate rounded-md bg-muted/50 px-2 py-0.5 typography-micro text-foreground"
              title={lastPinnedHint}
            >
              {lastPinnedHint}
            </span>
          ) : null}
          <div className="inline-flex shrink-0 items-center gap-0.5 oc-recessed rounded-lg p-0.5">
            <button
              type="button"
              data-db-view-mode="grid"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              className={cn(
                'whitespace-nowrap rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                viewMode === 'grid'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('studio.appMgmt.db.viewModeGrid')}
            </button>
            <button
              type="button"
              data-db-view-mode="erd"
              aria-pressed={viewMode === 'erd'}
              onClick={() => setViewMode('erd')}
              className={cn(
                'whitespace-nowrap rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                viewMode === 'erd'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('studio.appMgmt.db.viewModeErd')}
            </button>
          </div>

          <Button type="button" size="sm" variant="ghost" aria-label={t('studio.appMgmt.db.refreshAria')} onClick={handleRefresh} className="oc-quiet-icon shrink-0">
            <Icon name="refresh" className="size-3.5" />
          </Button>
        </div>
      </div>

      {dbStatusNotice ? (
        <div
          role={dbStatusNotice.tone === 'error' ? 'alert' : 'status'}
          data-db-status-notice="true"
          className={cn('mx-3 mt-2 flex items-start gap-1.5 rounded-md px-3 py-1.5 text-xs', statusFill[dbStatusNotice.tone], statusText[dbStatusNotice.tone])}
        >
          <Icon name="error-warning" className="mt-0.5 size-3.5 shrink-0" />
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
            <span>{dbStatusNotice.message}</span>
            {dbStatusNotice.detail ? (
              <code dir="ltr" className="font-mono typography-micro">
                {dbStatusNotice.detail}
              </code>
            ) : null}
          </div>
        </div>
      ) : null}

      {resetBanner ? (
        <div
          role={resetBanner.ok ? 'status' : 'alert'}
          className={cn('mx-3 mt-2 flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-xs', resetBanner.ok ? `${statusFill.success} ${statusText.success}` : `${statusFill.error} ${statusText.error}`)}
        >
          <span className="inline-flex items-center gap-1.5">
            {resetBanner.ok ? <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]" /> : null}
            <span>{resetBanner.message}</span>
          </span>
          <button type="button" aria-label={t('studio.appMgmt.db.dismissBannerAria')} onClick={() => setResetBanner(null)} className="rounded p-0.5 hover:bg-background/50">
            <Icon name="close" className="size-3" />
          </button>
        </div>
      ) : null}

      {cellError ? (
        <div
          role="alert"
          data-db-cell-error="true"
          className={cn('mx-3 mt-2 flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-xs', statusFill.error, statusText.error)}
        >
          <div className="flex items-center gap-1.5">
            <Icon name="error-warning" className="size-3.5 shrink-0" />
            <span>{cellError}</span>
          </div>
          <button type="button" aria-label={t('studio.appMgmt.db.dismissErrorAria')} onClick={() => setCellError(null)} className="rounded p-0.5 hover:bg-background/50">
            <Icon name="close" className="size-3" />
          </button>
        </div>
      ) : null}

      {viewMode === 'grid' ? (
        <StudioQueryBody className="flex-col" error={tablesError || rowsError} hasData={tables.length > 0}>
          {tablesStatus === 'loading' && tables.length === 0 ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>{t('studio.appMgmt.db.loadingSchema')}</span>
            </div>
          ) : tables.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
              {t('studio.appMgmt.db.noSchemaFound')}
            </div>
          ) : rowsStatus === 'loading' && !page ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>{t('studio.appMgmt.db.loadingRows', { table: effectiveTable ?? '' })}</span>
            </div>
          ) : page ? (
            <>
              <div className="min-h-0 flex-1 overflow-auto p-3">
                <div className="min-w-0 overflow-x-auto rounded-lg border border-border/80">
                  <table className="w-full border-collapse text-start text-xs">
                    <thead className="bg-muted/40 typography-micro text-muted-foreground">
                      <tr>
                        {page.columns.map((col) => (
                          <th
                            key={col.name}
                            className="border-b border-e border-edge-muted px-2.5 py-2 text-start font-medium last:border-e-0"
                          >
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                data-table-column-attach={col.name}
                                onClick={() => handleAttachColumn(page.table_name, col)}
                                title={t('studio.appMgmt.db.attachColumnTitle', { table: page.table_name, column: col.name })}
                                className="inline-flex items-center gap-1 rounded font-mono font-semibold text-foreground transition-colors hover:text-primary hover:underline"
                              >
                                <span>{col.name}</span>
                              </button>
                              {col.primary_key ? (
                                <span className="rounded bg-muted/70 px-1 py-0.5 typography-micro font-semibold text-foreground">
                                  PK
                                </span>
                              ) : null}
                              {col.foreign_key ? (
                                <span
                                  title={`FK -> ${col.foreign_key}`}
                                  className="rounded bg-muted/70 px-1 py-0.5 typography-micro font-semibold text-muted-foreground"
                                >
                                  FK
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 font-mono typography-micro text-muted-foreground">
                              {col.type}
                              {col.nullable ? ' · NULL' : ''}
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-edge-muted">
                      {page.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(page.columns.length, 1)}
                            className="px-3 py-8 text-center text-xs text-muted-foreground"
                          >
                            {t('studio.appMgmt.db.tableEmpty', { table: page.table_name })}
                          </td>
                        </tr>
                      ) : (
                        page.rows.map((row, rowIndex) => {
                          const rowKey = buildRowKey(row, page.primary_keys, rowIndex);
                          return (
                            <tr key={rowKey} className="hover:bg-muted/20">
                              {page.columns.map((col) => {
                                const isEditing =
                                  !effectiveReadOnly &&
                                  editingCell?.rowKey === rowKey &&
                                  editingCell?.columnName === col.name;
                                const cellId = `${rowKey}:${col.name}`;
                                const cellDisplay = formatCellValue(row[col.name]);
                                const isNullVal =
                                  row[col.name] === null || row[col.name] === undefined;
                                const isPrimaryKey =
                                  col.primary_key || page.primary_keys.includes(col.name);
                                const canEdit =
                                  !effectiveReadOnly && page.primary_keys.length > 0 && !isPrimaryKey;

                                return (
                                  <td
                                    key={cellId}
                                    data-db-cell={cellId}
                                    onDoubleClick={() => {
                                      if (canEdit) {
                                        handleStartCellEdit(rowKey, row, col.name, col.type, col.nullable);
                                      }
                                    }}
                                    title={getCellTitle(isPrimaryKey)}
                                    className={cn(
                                      'max-w-[16rem] border-e border-edge-muted px-2.5 py-1.5 font-mono typography-micro last:border-e-0',
                                      canEdit && 'cursor-pointer',
                                      isNullVal ? 'italic text-muted-foreground' : 'text-foreground',
                                    )}
                                  >
                                    {isEditing && editingCell ? (
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="text"
                                          autoFocus
                                          disabled={savingCell || editingCell.isNull}
                                          value={editingCell.isNull ? '' : editingCell.draftValue}
                                          placeholder={editingCell.isNull ? 'NULL' : ''}
                                          data-db-cell-input={cellId}
                                          onChange={(event) => {
                                            const val = event.target.value;
                                            setEditingCell((prev) =>
                                              prev ? { ...prev, draftValue: val, isNull: false } : null,
                                            );
                                          }}
                                          onKeyDown={(event) => {
                                            if (event.key === 'Enter') {
                                              event.preventDefault();
                                              void handleCommitCellEdit();
                                            } else if (event.key === 'Escape') {
                                              event.preventDefault();
                                              setEditingCell(null);
                                            }
                                          }}
                                          className="h-6 min-w-0 flex-1 rounded border border-edge bg-background px-1.5 font-mono typography-micro text-foreground outline-none"
                                        />
                                        {editingCell.nullable ? (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingCell((prev) =>
                                                prev ? { ...prev, isNull: !prev.isNull } : null,
                                              )
                                            }
                                            className={cn(
                                              'rounded border px-1 py-0.5 typography-micro',
                                              editingCell.isNull
                                                ? 'border-border bg-interactive-selection font-medium text-foreground'
                                                : 'border-border text-muted-foreground',
                                            )}
                                          >
                                            NULL
                                          </button>
                                        ) : null}
                                        <button
                                          type="button"
                                          aria-label={t('studio.appMgmt.db.saveCellAria')}
                                          disabled={savingCell}
                                          onClick={() => void handleCommitCellEdit()}
                                          className="rounded border border-border/70 bg-interactive-selection px-1.5 py-0.5 typography-micro font-medium text-foreground hover:bg-interactive-hover"
                                        >
                                          {t('studio.appMgmt.db.saveCellShort')}
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="block truncate">{cellDisplay}</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-t border-edge-muted bg-muted/10 px-3 py-1.5 typography-micro text-muted-foreground">
                <span className="min-w-0 truncate tabular-nums">
                  {effectiveReadOnly
                    ? t('studio.appMgmt.db.readOnlySummary', { count: page.total_count })
                    : t('studio.appMgmt.db.writableSummary', { count: page.total_count })}
                </span>
                <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
                  <Select value={String(limit)} onValueChange={handlePageSizeChange}>
                    <SelectTrigger
                      aria-label={t('studio.appMgmt.db.pageSizeAria')}
                      data-db-page-size-select="true"
                      className="shrink-0 tabular-nums"
                    >
                      <SelectValue>{t('studio.appMgmt.db.rowsPerPage', { count: limit })}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {DATABASE_PAGE_SIZE_OPTIONS.map((size) => (
                        <SelectItem key={size} value={String(size)}>
                          {t('studio.appMgmt.db.rowsPerPage', { count: size })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button type="button" size="sm" variant="outline" disabled={!canPrev} onClick={() => setOffset((prev) => Math.max(0, prev - limit))} className="shrink-0">
                    <Icon name="arrow-left-s" className="size-3.5" />
                    <span>{t('studio.appMgmt.db.prevPage')}</span>
                  </Button>
                  <span className="shrink-0 whitespace-nowrap px-1 font-mono tabular-nums">
                    {page.total_count === 0 ? 0 : offset + 1}-{Math.min(offset + page.rows.length, page.total_count)} / {page.total_count}
                  </span>
                  <Button type="button" size="sm" variant="outline" disabled={!canNext} onClick={() => setOffset((prev) => prev + limit)} className="shrink-0">
                    <span>{t('studio.appMgmt.db.nextPage')}</span>
                    <Icon name="arrow-right-s" className="size-3.5" />
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </StudioQueryBody>
      ) : (
        <DatabaseErdCanvas
          status={erdState.status}
          data={erdState.data}
          error={erdState.error}
        />
      )}
    </div>
  );
};

export const DatabaseGridAndErdView: React.FC<DatabaseGridAndErdViewProps> = ({
  targetDirectory,
  sliceId,
  readOnly,
  selectedTableOverride,
  onSelectTableChange,
  dbStatus,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <DatabaseGridAndErdContent
      key={normalizedTargetDirectory}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
      readOnly={readOnly}
      selectedTableOverride={selectedTableOverride}
      onSelectTableChange={onSelectTableChange}
      dbStatus={dbStatus}
    />
  );
};
