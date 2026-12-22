import { z } from 'zod';
import { AppStudioApiError, type AppStudioSseEvent } from './apiClient';

const sseStringSchema = z.string();
const sseBoolSchema = z.boolean();
const sseNumberSchema = z.number();
const sseStringArraySchema = z.array(z.string());

export function formatCaughtError(cause: unknown, fallback: string): string {
  if (cause instanceof AppStudioApiError || cause instanceof Error) {
    return cause.message || fallback;
  }
  const parsed = sseStringSchema.safeParse(cause);
  return parsed.success && parsed.data.trim() ? parsed.data : fallback;
}

export function isAbortCause(cause: unknown): boolean {
  return cause instanceof Error && cause.name === 'AbortError';
}

export function stripSourceLineSuffix(sourcePath: string): string {
  return sourcePath.trim().replace(/(?::\d+)+$/, '');
}

export function normalizeStudioRoutePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return '/';
  const withoutOrigin = trimmed.replace(/^https?:\/\/[^/]+/i, '');
  const withLeadingSlash = withoutOrigin.startsWith('/') ? withoutOrigin : `/${withoutOrigin}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith('/')) {
    return withLeadingSlash.slice(0, -1);
  }
  return withLeadingSlash;
}

export function hasSseKey(data: AppStudioSseEvent['data'], key: string): boolean {
  return Object.prototype.hasOwnProperty.call(data, key);
}

export function readSseString(data: AppStudioSseEvent['data'], key: string): string {
  const parsed = sseStringSchema.safeParse(data[key]);
  return parsed.success ? parsed.data : '';
}

export function readSseBool(data: AppStudioSseEvent['data'], key: string): boolean {
  const parsed = sseBoolSchema.safeParse(data[key]);
  return parsed.success ? parsed.data : false;
}

export function readSseNumber(data: AppStudioSseEvent['data'], key: string): number {
  const parsed = sseNumberSchema.safeParse(data[key]);
  return parsed.success && Number.isFinite(parsed.data) ? parsed.data : 0;
}

export function readSseNullableNumber(data: AppStudioSseEvent['data'], key: string): number | null {
  if (!hasSseKey(data, key)) return null;
  const parsed = sseNumberSchema.safeParse(data[key]);
  return parsed.success && Number.isFinite(parsed.data) ? parsed.data : null;
}

export interface SseNullableStringField {
  present: boolean;
  value: string | null;
}

export function readSseNullableString(
  data: AppStudioSseEvent['data'],
  key: string,
): SseNullableStringField {
  if (!hasSseKey(data, key)) {
    return { present: false, value: null };
  }
  const raw = data[key];
  if (raw === null) {
    return { present: true, value: null };
  }
  const parsed = sseStringSchema.safeParse(raw);
  return parsed.success ? { present: true, value: parsed.data } : { present: false, value: null };
}

export function readSseStrings(data: AppStudioSseEvent['data'], key: string): string[] {
  const parsed = sseStringArraySchema.safeParse(data[key]);
  return parsed.success ? parsed.data : [];
}

export function readSseErrors(data: AppStudioSseEvent['data']): string[] {
  const list = readSseStrings(data, 'errors');
  const single = readSseString(data, 'error');
  const combined = single && !list.includes(single) ? [...list, single] : list;
  return combined.filter((entry) => entry.trim().length > 0);
}
