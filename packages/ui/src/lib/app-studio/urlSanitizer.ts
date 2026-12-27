import type { I18nKey } from '@/lib/i18n';
import type { StudioDatabaseEngine, StudioDatabaseStatusV1 } from './appMgmtSchemas';

const SENSITIVE_PARAM_RE =
  /^(?:token|access_token|refresh_token|id_token|api_key|apikey|key|secret|client_secret|password|passwd|pwd|authorization|auth|code|session|session_id|sessionid|sid|cookie|jwt|bearer|credential|signature|sig)$|(?:^|[_-])(?:token|secret|password|passwd|pwd|auth|authorization|apikey|key|session|session_id|sessionid|sid|cookie|jwt|bearer|credential|signature|sig)$/i;

const SENSITIVE_CAMEL_RE =
  /[a-z0-9](?:Token|Secret|Password|Passwd|Pwd|Auth|Authorization|Key|Session|SessionId|Cookie|Jwt|Bearer|Credential|Signature|Sid|Sig)$/;

const PREVIEW_PREFIX_RE = /^(\/__app_preview\/[^/]+)(?:\/.*)?$/;
const HTTP_PREVIEW_PATH_RE = /^https?:\/\/[^/]+\/__app_preview\/[^/]+\/(.+)$/i;
const HTTP_ORIGIN_PATH_RE = /^https?:\/\/[^/]+\/(.+)$/i;
const FILE_SCHEME_RE = /^file:\/\//i;
const DEFAULT_BASE_ORIGIN = 'http://localhost';

export interface SanitizedRecordedUrl {
  url: string;
  pathname: string;
  sameOrigin: boolean;
  internal: boolean;
}

export type DbEngineLabelKey =
  | 'studio.appMgmt.dbEngine.postgresql'
  | 'studio.appMgmt.dbEngine.mysql'
  | 'studio.appMgmt.dbEngine.sqlite'
  | 'studio.appMgmt.dbEngine.unconfigured'
  | 'studio.appMgmt.dbEngine.unsupported';

function normalizeOrigin(rawOrigin: string): string | null {
  const trimmed = rawOrigin.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, '') || null;
  }
}

function redactQueryString(rawSearch: string): string {
  if (!rawSearch || !rawSearch.startsWith('?') || rawSearch.length < 2) {
    return '';
  }
  const pairs = rawSearch.slice(1).split('&');
  const redacted: string[] = [];
  for (const pair of pairs) {
    if (!pair) continue;
    const eqIndex = pair.indexOf('=');
    const rawKey = eqIndex >= 0 ? pair.slice(0, eqIndex) : pair;
    let decodedKey = rawKey;
    try {
      decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' '));
    } catch {
      decodedKey = rawKey;
    }
    if (SENSITIVE_PARAM_RE.test(decodedKey) || SENSITIVE_CAMEL_RE.test(decodedKey)) {
      redacted.push(`${rawKey}=[redacted]`);
    } else {
      redacted.push(pair);
    }
  }
  return redacted.length > 0 ? `?${redacted.join('&')}` : '';
}

function stripPreviewPrefix(pathname: string): string {
  const match = PREVIEW_PREFIX_RE.exec(pathname);
  const prefix = match?.[1];
  if (prefix && (pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return pathname.slice(prefix.length) || '/';
  }
  return pathname || '/';
}

export function sanitizeRecordedUrl(
  rawUrl: string,
  allowedOrigins: readonly string[] = [],
): SanitizedRecordedUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const normalizedAllowed = new Set<string>();
  for (const origin of allowedOrigins) {
    const normalized = normalizeOrigin(origin);
    if (normalized) normalizedAllowed.add(normalized);
  }
  const fallbackOrigin =
    normalizeOrigin(globalThis.window?.location?.origin ?? '') ?? DEFAULT_BASE_ORIGIN;
  if (normalizedAllowed.size === 0) {
    normalizedAllowed.add(fallbackOrigin);
  }
  const baseOrigin = normalizedAllowed.values().next().value ?? fallbackOrigin;

  let parsed: URL;
  try {
    parsed = new URL(trimmed, baseOrigin);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const sameOrigin = normalizedAllowed.has(parsed.origin);
  const pathname = sameOrigin ? stripPreviewPrefix(parsed.pathname) : parsed.pathname || '/';
  const sanitizedSearch = redactQueryString(parsed.search);
  const url = `${sameOrigin ? pathname : `${parsed.origin}${pathname}`}${sanitizedSearch}`;
  const internal = sameOrigin && (pathname.startsWith('/__') || pathname.startsWith('/@'));

  return { url, pathname, sameOrigin, internal };
}

function stripWorkspacePrefix(relPath: string, workspaceRoot?: string | null): string {
  const normalizedRoot = workspaceRoot
    ?.trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '');
  if (normalizedRoot) {
    const rootWithSlash = normalizedRoot.startsWith('/') ? normalizedRoot : `/${normalizedRoot}`;
    const candidate = relPath.startsWith('/') ? relPath : `/${relPath}`;
    if (candidate.startsWith(`${rootWithSlash}/`)) {
      return candidate.slice(rootWithSlash.length + 1);
    }
  }
  const withoutLeadingSlash = relPath.replace(/^\/+/, '');
  if (withoutLeadingSlash.startsWith('workspace/')) {
    return withoutLeadingSlash.slice('workspace/'.length);
  }
  return withoutLeadingSlash;
}

export function normalizePreviewSourcePath(
  rawFilename: string,
  workspaceRoot?: string | null,
): string {
  const trimmed = rawFilename.trim();
  if (!trimmed) return '';

  let cleaned = trimmed.split('#', 1)[0]?.split('?', 1)[0]?.replace(/\\/g, '/') ?? '';
  if (!cleaned) return '';

  const previewMatch = HTTP_PREVIEW_PATH_RE.exec(cleaned);
  if (previewMatch?.[1]) {
    cleaned = previewMatch[1];
  } else {
    const originMatch = HTTP_ORIGIN_PATH_RE.exec(cleaned);
    if (originMatch?.[1]) {
      cleaned = `/${originMatch[1]}`;
    }
  }

  cleaned = cleaned.replace(FILE_SCHEME_RE, '');
  if (cleaned.startsWith('/@fs/')) {
    cleaned = cleaned.slice('/@fs'.length);
  } else if (cleaned.startsWith('@fs/')) {
    cleaned = cleaned.slice('@fs'.length);
  } else {
    cleaned = stripPreviewPrefix(cleaned);
  }

  const relative = stripWorkspacePrefix(cleaned, workspaceRoot).replace(/^(?:\.\/)+/, '');
  const safeSegments = relative.split('/').filter((segment) => segment && segment !== '.' && segment !== '..');
  return safeSegments.join('/');
}

export function getDbEngineLabelKey(
  engine: StudioDatabaseEngine | null | undefined,
): DbEngineLabelKey {
  switch (engine) {
    case 'postgresql':
      return 'studio.appMgmt.dbEngine.postgresql';
    case 'mysql':
      return 'studio.appMgmt.dbEngine.mysql';
    case 'sqlite':
      return 'studio.appMgmt.dbEngine.sqlite';
    case 'unsupported':
      return 'studio.appMgmt.dbEngine.unsupported';
    case 'unconfigured':
    case null:
    case undefined:
      return 'studio.appMgmt.dbEngine.unconfigured';
  }
}

export function formatDbEngineLabel(
  engine: StudioDatabaseEngine | null | undefined,
  t: (key: I18nKey) => string,
): string {
  return t(getDbEngineLabelKey(engine));
}

export function resolveDbStatusTone(
  dbStatus: StudioDatabaseStatusV1 | null | undefined,
): 'success' | 'warning' | 'error' | 'neutral' {
  if (!dbStatus) return 'neutral';
  if (!dbStatus.configured || dbStatus.engine === 'unsupported') return 'warning';
  return dbStatus.reachable ? 'success' : 'error';
}
