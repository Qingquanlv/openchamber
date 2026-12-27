import { z } from 'zod';
import type { JsonValue, StudioBaselineEntryV1 } from '@/lib/app-studio/apiSchemas';
import type { StudioDatabaseStatusV1 } from '@/lib/app-studio/appMgmtSchemas';
import type { I18nKey } from '@/lib/i18n';

export const DATABASE_PAGE_SIZE_OPTIONS = [50, 100, 200] as const;
export type DatabasePageSize = (typeof DATABASE_PAGE_SIZE_OPTIONS)[number];
export const DEFAULT_DATABASE_PAGE_SIZE: DatabasePageSize = 50;
export const EMPTY_BASELINES: StudioBaselineEntryV1[] = [];

const primitiveScalarSchema = z.union([z.string(), z.number(), z.boolean()]);

export type PrimaryKeyValues = { [key: string]: JsonValue };

export interface EditingCellState {
  rowKey: string;
  columnName: string;
  pkValues: PrimaryKeyValues;
  draftValue: string;
  isNull: boolean;
  nullable: boolean;
  columnType: string;
}

export interface DbStatusNotice {
  tone: 'warning' | 'error';
  message: string;
  detail?: string;
}

export function formatBaselineKey(
  entry: Pick<StudioBaselineEntryV1, 'module' | 'baseline_id' | 'version'>,
): string {
  return `${entry.module}/${entry.baseline_id}@${entry.version}`;
}

export function resolveDbStatusNotice(
  dbStatus: StudioDatabaseStatusV1 | null | undefined,
  dbEngineLabel: string | null,
  t: (key: I18nKey, params?: { engine: string }) => string,
): DbStatusNotice | null {
  if (!dbStatus || !dbEngineLabel) return null;
  if (!dbStatus.configured) {
    return { tone: 'warning', message: t('studio.appMgmt.overview.dbUnconfigured') };
  }
  if (dbStatus.engine === 'unsupported') {
    return {
      tone: 'warning',
      message: t('studio.appMgmt.overview.dbUnsupported', { engine: dbEngineLabel }),
    };
  }
  if (!dbStatus.reachable) {
    const base = t('studio.appMgmt.overview.dbUnreachable', { engine: dbEngineLabel });
    return { tone: 'error', message: base, detail: dbStatus.error ?? undefined };
  }
  return null;
}

export function parseDatabasePageSize(rawValue: string): DatabasePageSize | null {
  switch (rawValue) {
    case '50':
      return 50;
    case '100':
      return 100;
    case '200':
      return 200;
    default:
      return null;
  }
}

export function formatCellValue(value: JsonValue | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  const scalar = primitiveScalarSchema.safeParse(value);
  if (scalar.success) return String(scalar.data);
  return JSON.stringify(value);
}

export type CellValidationTranslator = (
  key: 'studio.appMgmt.db.invalidInteger' | 'studio.appMgmt.db.invalidNumeric' | 'studio.appMgmt.db.invalidFloat',
  params: { columnType: string; value: string },
) => string;

export function parseEditedCellValue(
  draft: string,
  isNull: boolean,
  columnType: string,
  t: CellValidationTranslator,
): JsonValue {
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
    throw new Error(t('studio.appMgmt.db.invalidInteger', { columnType, value: draft }));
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
    throw new Error(t('studio.appMgmt.db.invalidNumeric', { columnType, value: draft }));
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
    throw new Error(t('studio.appMgmt.db.invalidFloat', { columnType, value: draft }));
  }
  return draft;
}

export function buildRowPkValues(
  row: { [key: string]: JsonValue },
  primaryKeys: readonly string[],
): PrimaryKeyValues {
  return Object.fromEntries(primaryKeys.map((pk) => [pk, row[pk] ?? null]));
}

export function buildRowKey(
  row: { [key: string]: JsonValue },
  primaryKeys: readonly string[],
  fallbackIndex: number,
): string {
  if (primaryKeys.length === 0) return `row-${fallbackIndex}`;
  return primaryKeys.map((pk) => formatCellValue(row[pk])).join(':');
}
