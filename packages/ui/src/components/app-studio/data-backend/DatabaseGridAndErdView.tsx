import React from 'react';
import { z } from 'zod';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useStudioErd, useStudioTablesAndRows } from '@/hooks/useAppStudioDataBackend';
import { appStudioApi, AppStudioApiError } from '@/lib/app-studio/apiClient';
import type { JsonValue, StudioBaselineEntryV1 } from '@/lib/app-studio/apiSchemas';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { attachContextToChat, buildTableDraftPayload } from './chatContextBridge';
import { DatabaseErdCanvas } from './DatabaseErdCanvas';

interface DatabaseGridAndErdViewProps {
  initialTable?: string;
  targetDirectory: string;
  sliceId: string | null;
}

const primitiveScalarSchema = z.union([z.string(), z.number(), z.boolean()]);

type PrimaryKeyValues = { [key: string]: JsonValue };

interface EditingCellState {
  rowKey: string;
  columnName: string;
  pkValues: PrimaryKeyValues;
  draftValue: string;
  isNull: boolean;
  nullable: boolean;
  columnType: string;
}

function formatCellValue(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  const scalar = primitiveScalarSchema.safeParse(value);
  if (scalar.success) return String(scalar.data);
  return JSON.stringify(value);
}

function parseEditedCellValue(draft: string, isNull: boolean, columnType: string): JsonValue {
  if (isNull) return null;
  const trimmed = draft.trim();
  const normalizedType = columnType.trim().toLowerCase();
  if (
    normalizedType.startsWith('int') ||
    normalizedType.startsWith('bigint') ||
    normalizedType.startsWith('smallint') ||
    normalizedType.startsWith('serial')
  ) {
    if (/^-?\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      return Number.isSafeInteger(parsed) ? parsed : trimmed;
    }
    throw new Error(`无效的整数格式（${columnType}）：${draft}`);
  }
  if (normalizedType.startsWith('bool')) {
    if (trimmed.toLowerCase() === 'true') return true;
    if (trimmed.toLowerCase() === 'false') return false;
  }
  if (normalizedType.startsWith('numeric') || normalizedType.startsWith('decimal')) {
    if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
      const normalized = trimmed.replace(/^\+/, '');
      if (Number.isFinite(Number(normalized))) {
        return normalized;
      }
    }
    throw new Error(`无效的数值格式（${columnType}）：${draft}`);
  }
  if (
    normalizedType.startsWith('float') ||
    normalizedType.startsWith('double') ||
    normalizedType.startsWith('real')
  ) {
    if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    throw new Error(`无效的浮点数值（${columnType}）：${draft}`);
  }
  return draft;
}

function buildRowPkValues(
  row: { [key: string]: JsonValue },
  primaryKeys: readonly string[],
): PrimaryKeyValues {
  return Object.fromEntries(primaryKeys.map((pk) => [pk, row[pk] ?? null]));
}

function buildRowKey(
  row: { [key: string]: JsonValue },
  primaryKeys: readonly string[],
  fallbackIndex: number,
): string {
  if (primaryKeys.length === 0) return `row-${fallbackIndex}`;
  return primaryKeys.map((pk) => formatCellValue(row[pk])).join(':');
}

const DatabaseGridAndErdContent: React.FC<DatabaseGridAndErdViewProps> = ({
  targetDirectory,
  sliceId,
  initialTable,
}) => {
  const [viewMode, setViewMode] = React.useState<'grid' | 'erd'>('grid');
  const { t } = useI18n();
  const [selectedTable, setSelectedTable] = React.useState<string | null>(initialTable ?? null);
  const [offset, setOffset] = React.useState(0);
  const limit = 25;

  const [editingCell, setEditingCell] = React.useState<EditingCellState | null>(null);
  const [savingCell, setSavingCell] = React.useState(false);
  const [cellError, setCellError] = React.useState<string | null>(null);
  const [lastPinnedHint, setLastPinnedHint] = React.useState<string | null>(null);
  const [availableBaselines, setAvailableBaselines] = React.useState<StudioBaselineEntryV1[]>([]);
  const [selectedBaselineKey, setSelectedBaselineKey] = React.useState<string>('');

  React.useEffect(() => {
    const controller = new AbortController();
    appStudioApi
      .getBaselines(targetDirectory, sliceId ?? undefined, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setAvailableBaselines(res.baselines);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAvailableBaselines([]);
        }
      });
    return () => controller.abort();
  }, [sliceId, targetDirectory]);

  const effectiveBaseline = React.useMemo(() => {
    if (availableBaselines.length === 0) return null;
    return (
      availableBaselines.find(
        (b) => `${b.module}/${b.baseline_id}@${b.version}` === selectedBaselineKey,
      ) ?? availableBaselines[0]
    );
  }, [availableBaselines, selectedBaselineKey]);
  const [resettingSeed, setResettingSeed] = React.useState(false);
  const [resetBanner, setResetBanner] = React.useState<{
    ok: boolean;
    message: string;
  } | null>(null);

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
  };

  const handleAttachTable = (tableName: string) => {
    const hint = attachContextToChat(targetDirectory, buildTableDraftPayload(tableName));
    setLastPinnedHint(hint);
  };

  const handleAttachColumn = (
    tableName: string,
    col: {
      name: string;
      type: string;
      nullable: boolean;
      primary_key: boolean;
      foreign_key: string | null;
    },
  ) => {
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
    if (!page || page.primary_keys.length === 0) return;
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
    if (!editingCell || !effectiveTable || savingCell) return;
    setSavingCell(true);
    setCellError(null);
    try {
      const nextValue = parseEditedCellValue(
        editingCell.draftValue,
        editingCell.isNull,
        editingCell.columnType,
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
            : '单元格更新失败，已回滚';
      setCellError(message);
      setEditingCell(null);
    } finally {
      setSavingCell(false);
    }
  };

  const handleResetSeed0 = async () => {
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
          ? `已重置 ${label} 基线（${res.mode} · 通过 ${res.checks_passed} 项校验）`
          : res.errors.join('；') || `重置 ${label} 基线失败`,
      });
      reloadTables();
      reloadRows();
    } catch (err) {
      setResetBanner({
        ok: false,
        message: err instanceof Error ? err.message : `重置 ${label} 基线失败`,
      });
    } finally {
      setResettingSeed(false);
    }
  };

  const canPrev = offset > 0;
  const canNext = page ? offset + page.limit < page.total_count : false;

  return (
    <div data-database-grid-erd-view="true" className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'grid' ? (
            <label className="flex items-center gap-1.5 text-xs">
              <span className="shrink-0 font-medium text-muted-foreground">数据表</span>
              <select
                aria-label="选择数据表"
                data-db-table-select="true"
                value={effectiveTable ?? ''}
                onChange={(event) => handleSelectTable(event.target.value)}
                disabled={tables.length === 0}
                className="h-7 rounded-md border border-border/80 bg-background px-2 font-mono text-xs text-foreground"
              >
                {selectedTable && !effectiveTable && tablesStatus === 'loaded' ? (
                  <option value="" disabled>{selectedTable} · {t('common.unavailable')}</option>
                ) : null}
                {tables.length === 0 && !selectedTable ? (
                  <option value="">暂无数据表</option>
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
            <span className="text-xs font-semibold text-foreground">
              字段级 Foreign-Key ER 图
            </span>
          )}

          {availableBaselines.length > 1 ? (
            <select
              aria-label="选择要恢复的数据基线"
              data-db-baseline-select="true"
              value={
                effectiveBaseline
                  ? `${effectiveBaseline.module}/${effectiveBaseline.baseline_id}@${effectiveBaseline.version}`
                  : ''
              }
              onChange={(event) => setSelectedBaselineKey(event.target.value)}
              className="h-7 rounded-md border border-border/80 bg-background px-2 font-mono text-xs text-foreground"
            >
              {availableBaselines.map((b) => {
                const key = `${b.module}/${b.baseline_id}@${b.version}`;
                return (
                  <option key={key} value={key}>
                    {b.module}/{b.baseline_id} (v{b.version})
                  </option>
                );
              })}
            </select>
          ) : null}

          <Button
            type="button"
            size="sm"
            variant="outline"
            data-db-reset-seed0="true"
            disabled={resettingSeed}
            onClick={() => void handleResetSeed0()}
            className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
          >
            <Icon
              name={resettingSeed ? 'loader-4' : 'restart'}
              className={cn('size-3.5 shrink-0 text-muted-foreground', resettingSeed && 'animate-spin')}
            />
            <span>
              {effectiveBaseline ? `重置 ${effectiveBaseline.baseline_id}` : '重置 seed0'}
            </span>
          </Button>

          {viewMode === 'grid' && effectiveTable ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-table-attach-chat="true"
              onClick={() => handleAttachTable(effectiveTable)}
              className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
            >
              <Icon name="chat-forward" className="size-3.5 shrink-0 text-muted-foreground" />
              <span>引用到对话</span>
            </Button>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {lastPinnedHint ? (
            <span
              role="status"
              data-table-pinned-hint="true"
              className="max-w-64 truncate rounded-md bg-muted/50 px-2 py-0.5 text-[0.6875rem] text-foreground"
              title={lastPinnedHint}
            >
              {lastPinnedHint}
            </span>
          ) : null}
          <div className="inline-flex items-center gap-0.5 rounded-md bg-muted/50 p-0.5">
            <button
              type="button"
              data-db-view-mode="grid"
              aria-pressed={viewMode === 'grid'}
              onClick={() => setViewMode('grid')}
              className={cn(
                'rounded px-2.5 py-1 text-[0.6875rem] font-medium transition-colors',
                viewMode === 'grid'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              表格数据
            </button>
            <button
              type="button"
              data-db-view-mode="erd"
              aria-pressed={viewMode === 'erd'}
              onClick={() => setViewMode('erd')}
              className={cn(
                'rounded px-2.5 py-1 text-[0.6875rem] font-medium transition-colors',
                viewMode === 'erd'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              字段 ERD
            </button>
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="刷新数据视图"
            onClick={() => {
              if (viewMode === 'grid') {
                reloadTables();
                reloadRows();
              } else {
                erdState.refresh();
              }
            }}
            className="h-7 w-7 shrink-0"
          >
            <Icon name="refresh" className="size-3.5" />
          </Button>
        </div>
      </div>

      {resetBanner ? (
        <div
          role={resetBanner.ok ? 'status' : 'alert'}
          className={cn(
            'mx-3 mt-2 flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs',
            resetBanner.ok
              ? 'border-border/70 bg-muted/40 text-foreground'
              : 'border-destructive/40 bg-destructive/10 text-destructive',
          )}
        >
          <span className="inline-flex items-center gap-1.5">
            {resetBanner.ok ? <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" /> : null}
            <span>{resetBanner.message}</span>
          </span>
          <button
            type="button"
            aria-label="关闭基线提示"
            onClick={() => setResetBanner(null)}
            className="rounded p-0.5 hover:bg-background/50"
          >
            <Icon name="close" className="size-3" />
          </button>
        </div>
      ) : null}

      {cellError ? (
        <div
          role="alert"
          data-db-cell-error="true"
          className="mx-3 mt-2 flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive"
        >
          <div className="flex items-center gap-1.5">
            <Icon name="error-warning" className="size-3.5 shrink-0" />
            <span>{cellError}</span>
          </div>
          <button
            type="button"
            aria-label="关闭单元格错误"
            onClick={() => setCellError(null)}
            className="rounded p-0.5 hover:bg-background/50"
          >
            <Icon name="close" className="size-3" />
          </button>
        </div>
      ) : null}

      {viewMode === 'grid' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {tablesError || rowsError ? (
            <div
              role="alert"
              className="m-3 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
            >
              <Icon name="error-warning" className="size-4 shrink-0" />
              <span>{tablesError || rowsError}</span>
            </div>
          ) : null}

          {tablesStatus === 'loading' && tables.length === 0 ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>正在读取项目数据库定义...</span>
            </div>
          ) : tablesStatus === 'loaded' && selectedTable && !effectiveTable ? (
            <div role="status" className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
              {selectedTable} · {t('common.unavailable')}
            </div>
          ) : tables.length === 0 ? (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
              当前工作区暂未检测到 SQLAlchemy / SQLModel / SQL DDL 数据表定义。
            </div>
          ) : rowsStatus === 'loading' && !page ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>正在查询 {effectiveTable} 数据行...</span>
            </div>
          ) : page ? (
            <>
              <div className="min-h-0 flex-1 overflow-auto p-3">
                <div className="overflow-hidden rounded-lg border border-border/80">
                  <table className="w-full border-collapse text-start text-xs">
                    <thead className="bg-muted/40 text-[0.6875rem] text-muted-foreground">
                      <tr>
                        {page.columns.map((col) => (
                          <th
                            key={col.name}
                            className="border-b border-e border-border/60 px-2.5 py-2 text-start font-medium last:border-e-0"
                          >
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                data-table-column-attach={col.name}
                                onClick={() => handleAttachColumn(page.table_name, col)}
                                title={`引用列 ${page.table_name}.${col.name} 到左侧对话`}
                                className="inline-flex items-center gap-1 rounded font-mono font-semibold text-foreground transition-colors hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <span>{col.name}</span>
                              </button>
                              {col.primary_key ? (
                                <span className="rounded bg-muted/70 px-1 py-0.5 text-[0.5625rem] font-semibold text-foreground">
                                  PK
                                </span>
                              ) : null}
                              {col.foreign_key ? (
                                <span
                                  title={`FK -> ${col.foreign_key}`}
                                  className="rounded bg-muted/70 px-1 py-0.5 text-[0.5625rem] font-semibold text-muted-foreground"
                                >
                                  FK
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-0.5 font-mono text-[0.625rem] text-muted-foreground">
                              {col.type}
                              {col.nullable ? ' · NULL' : ''}
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {page.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(page.columns.length, 1)}
                            className="px-3 py-8 text-center text-xs text-muted-foreground"
                          >
                            表 {page.table_name} 当前暂无数据行。
                          </td>
                        </tr>
                      ) : (
                        page.rows.map((row, rowIndex) => {
                          const rowKey = buildRowKey(row, page.primary_keys, rowIndex);
                          return (
                            <tr key={rowKey} className="hover:bg-muted/20">
                              {page.columns.map((col) => {
                                const isEditing =
                                  editingCell?.rowKey === rowKey &&
                                  editingCell?.columnName === col.name;
                                const cellId = `${rowKey}:${col.name}`;
                                const cellDisplay = formatCellValue(row[col.name]);
                                const isNullVal =
                                  row[col.name] === null || row[col.name] === undefined;
                                const isPrimaryKey =
                                  col.primary_key || page.primary_keys.includes(col.name);
                                const canEdit = page.primary_keys.length > 0 && !isPrimaryKey;

                                return (
                                  <td
                                    key={cellId}
                                    data-db-cell={cellId}
                                    onDoubleClick={() => {
                                      if (canEdit) {
                                        handleStartCellEdit(
                                          rowKey,
                                          row,
                                          col.name,
                                          col.type,
                                          col.nullable,
                                        );
                                      }
                                    }}
                                    title={
                                      page.primary_keys.length === 0
                                        ? '该表缺少主键，不支持在线编辑'
                                        : isPrimaryKey
                                          ? '主键列不支持在线编辑'
                                          : '双击编辑单元格'
                                    }
                                    className={cn(
                                      'max-w-[16rem] border-e border-border/50 px-2.5 py-1.5 font-mono text-[0.6875rem] last:border-e-0',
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
                                          className="h-6 min-w-0 flex-1 rounded border border-ring bg-background px-1.5 font-mono text-[0.6875rem] text-foreground focus-visible:outline-none"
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
                                              'rounded border px-1 py-0.5 text-[0.5625rem]',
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
                                          aria-label="保存单元格"
                                          disabled={savingCell}
                                          onClick={() => void handleCommitCellEdit()}
                                          className="rounded border border-border/70 bg-interactive-selection px-1.5 py-0.5 text-[0.625rem] font-medium text-foreground hover:bg-interactive-hover"
                                        >
                                          存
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

              <div className="flex shrink-0 items-center justify-between border-t border-border/70 bg-muted/10 px-3 py-1.5 text-[0.6875rem] text-muted-foreground">
                <span className="tabular-nums">
                  共 {page.total_count} 行 · 双击单元格可直接编辑（校验失败自动回滚）
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canPrev}
                    onClick={() => setOffset((prev) => Math.max(0, prev - limit))}
                    className="h-6 px-2 text-[0.6875rem]"
                  >
                    <Icon name="arrow-left-s" className="size-3.5" />
                    <span>上一页</span>
                  </Button>
                  <span className="px-1 font-mono tabular-nums">
                    {page.total_count === 0 ? 0 : offset + 1}-
                    {Math.min(offset + page.rows.length, page.total_count)} / {page.total_count}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!canNext}
                    onClick={() => setOffset((prev) => prev + limit)}
                    className="h-6 px-2 text-[0.6875rem]"
                  >
                    <span>下一页</span>
                    <Icon name="arrow-right-s" className="size-3.5" />
                  </Button>
                </div>
              </div>
            </>
          ) : null}
        </div>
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
  initialTable,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <DatabaseGridAndErdContent
      key={normalizedTargetDirectory}
      initialTable={initialTable}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
