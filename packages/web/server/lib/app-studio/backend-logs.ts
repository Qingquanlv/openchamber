import fs from 'node:fs';
import { z } from 'zod';

import type { RequestHandler } from '../shared/http-contracts.js';
import { isString } from '../shared/object-guards.js';

export const DEFAULT_BACKEND_LOG_PATH = '/tmp/fastapi-dev.log';
export const MAX_BACKEND_LOG_BYTES = 256 * 1024;
export const DEFAULT_BACKEND_LOG_LIMIT = 200;
export const MAX_BACKEND_LOG_LIMIT = 500;

export type BackendLogLevel = 'error' | 'warn' | 'info' | 'debug';

export interface BackendLogEntry {
  id: number;
  raw: string;
  level: BackendLogLevel;
  timestamp: string | null;
}

export interface BackendLogsResponse {
  exists: boolean;
  truncated: boolean;
  totalLines: number;
  entries: BackendLogEntry[];
}

export interface BackendLogsOptions {
  logPath?: string | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  authorizeRequest?: ((req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<boolean> | boolean) | undefined;
}

const INVALID_LOG_PATH_CODES = new Set(['ELOOP', 'EISDIR', 'ENOTDIR', 'ENXIO']);

const backendLogsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_BACKEND_LOG_LIMIT).default(DEFAULT_BACKEND_LOG_LIMIT),
  level: z.enum(['all', 'error', 'warn', 'info', 'debug']).default('all'),
  search: z.string().max(256).default(''),
});

const hasFsErrorCode = (value: unknown): value is { code: string } =>
  value instanceof Error && 'code' in value && isString(value.code);

const normalizeLevelToken = (token: string): BackendLogLevel => {
  const upper = token.toUpperCase();
  if (upper === 'ERROR' || upper === 'CRITICAL' || upper === 'FATAL') return 'error';
  if (upper === 'WARN' || upper === 'WARNING') return 'warn';
  if (upper === 'DEBUG' || upper === 'TRACE') return 'debug';
  return 'info';
};

export const classifyLogLevel = (line: string): BackendLogLevel => {
  const structuredMatch = /"level"\s*:\s*"(CRITICAL|FATAL|ERROR|WARNING|WARN|INFO|DEBUG|TRACE)"/i.exec(line);
  if (structuredMatch?.[1]) {
    return normalizeLevelToken(structuredMatch[1]);
  }
  const prefixMatch = /^\s*(?:\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\s+)?\[?(CRITICAL|FATAL|ERROR|WARNING|WARN|INFO|DEBUG|TRACE)(?:\]|:|\s|$)/i.exec(line);
  if (prefixMatch?.[1]) {
    return normalizeLevelToken(prefixMatch[1]);
  }
  if (/\b(?:ERROR|CRITICAL|FATAL|EXCEPTION|TRACEBACK)\b/i.test(line)) return 'error';
  if (/\b(?:WARN|WARNING)\b/i.test(line)) return 'warn';
  if (/\b(?:DEBUG|TRACE)\b/i.test(line)) return 'debug';
  return 'info';
};

export const parseLogTimestamp = (line: string): string | null => {
  const match = /\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\b/.exec(line);
  return match?.[1] ?? null;
};

const isClosedQuotedValue = (quoted: string, quote: string): boolean => {
  if (quoted.length < 2 || quoted[quoted.length - 1] !== quote) return false;
  let backslashes = 0;
  for (let idx = quoted.length - 2; idx >= 1 && quoted[idx] === '\\'; idx -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 0;
};

const replaceHeaderSecret = (match: string, prefix: string, quoted: string | undefined): string => {
  if (quoted) {
    const quote = quoted[0] ?? '"';
    const closed = isClosedQuotedValue(quoted, quote);
    return closed ? `${prefix}${quote}[redacted]${quote}` : `${prefix}${quote}[redacted]`;
  }
  if (match.slice(prefix.length) === '[redacted]') return match;
  return `${prefix}[redacted]`;
};

const AUTHORIZATION_PATTERN =
  /(\bauthorization["']?\s*[:=]\s*)(?:(?:bearer|basic|token|digest)\s+)?(?:("(?:\\.|[^"\\])*\\?(?:"|$)|'(?:\\.|[^'\\])*\\?(?:'|$))|[^\s"',;}\]]+)/gi;

const COOKIE_PATTERN =
  /(\b(?:set-)?cookie["']?\s*[:=]\s*)(?:("(?:\\.|[^"\\])*\\?(?:"|$)|'(?:\\.|[^'\\])*\\?(?:'|$))|[^\s"',;}\]]+(?:\s*;\s*[^\s"',;}\]]+=[^\s"',;}\]]+)*)/gi;

export const redactBackendLogLine = (line: string): string =>
  line
    .replace(AUTHORIZATION_PATTERN, replaceHeaderSecret)
    .replace(COOKIE_PATTERN, replaceHeaderSecret);

export const resolveBackendLogPath = (options: Pick<BackendLogsOptions, 'logPath' | 'env'> = {}): string => {
  const explicit = options.logPath?.trim();
  if (explicit) return explicit;
  const envPath = (options.env ?? process.env).OPENCHAMBER_BACKEND_LOG_PATH?.trim();
  return envPath || DEFAULT_BACKEND_LOG_PATH;
};

const readTailBuffer = async (
  handle: fs.promises.FileHandle,
  fileSize: number,
): Promise<{ text: string; truncatedBytes: boolean }> => {
  if (fileSize <= 0) {
    return { text: '', truncatedBytes: false };
  }
  const readSize = Math.min(fileSize, MAX_BACKEND_LOG_BYTES);
  const startOffset = fileSize - readSize;
  const buffer = Buffer.alloc(readSize);
  let totalRead = 0;
  while (totalRead < readSize) {
    const { bytesRead } = await handle.read(buffer, totalRead, readSize - totalRead, startOffset + totalRead);
    if (bytesRead <= 0) break;
    totalRead += bytesRead;
  }
  let slice = buffer.subarray(0, totalRead);
  if (startOffset > 0) {
    const firstNewline = slice.indexOf(0x0a);
    if (firstNewline >= 0) {
      slice = slice.subarray(firstNewline + 1);
    }
  }
  return {
    text: slice.toString('utf8'),
    truncatedBytes: startOffset > 0,
  };
};

export function createBackendLogsHandler(options: BackendLogsOptions = {}): RequestHandler {
  const fixedPath = resolveBackendLogPath(options);
  const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0);

  return async (req, res) => {
    if (options.authorizeRequest) {
      const allowed = await options.authorizeRequest(req, res);
      if (!allowed) return;
    }

    const parsedQuery = backendLogsQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({
        ok: false,
        code: 'invalid_backend_logs_query',
        error: parsedQuery.error.issues[0]?.message ?? 'Invalid backend logs query parameters',
      });
      return;
    }

    let handle: fs.promises.FileHandle | null = null;
    try {
      handle = await fs.promises.open(fixedPath, openFlags);
      const stat = await handle.stat();
      if (!stat.isFile()) {
        res.status(422).json({
          ok: false,
          code: 'invalid_log_path',
          error: 'Backend log path must be a regular file',
        });
        return;
      }

      const { text, truncatedBytes } = await readTailBuffer(handle, stat.size);
      const rawLines = text.split(/\r?\n/);
      if (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
        rawLines.pop();
      }

      const searchNeedle = parsedQuery.data.search.trim().toLowerCase();
      const targetLevel = parsedQuery.data.level;
      const filtered: BackendLogEntry[] = [];

      for (let index = 0; index < rawLines.length; index += 1) {
        const line = rawLines[index] ?? '';
        const redacted = redactBackendLogLine(line);
        const level = classifyLogLevel(line);
        if (targetLevel !== 'all' && level !== targetLevel) continue;
        if (searchNeedle && !redacted.toLowerCase().includes(searchNeedle)) continue;
        filtered.push({
          id: index + 1,
          raw: redacted,
          level,
          timestamp: parseLogTimestamp(line),
        });
      }

      const entries = filtered.slice(-parsedQuery.data.limit);
      const response: BackendLogsResponse = {
        exists: true,
        truncated: truncatedBytes || filtered.length > parsedQuery.data.limit,
        totalLines: rawLines.length,
        entries,
      };
      res.status(200).json(response);
    } catch (error) {
      if (hasFsErrorCode(error) && error.code === 'ENOENT') {
        const missing: BackendLogsResponse = {
          exists: false,
          truncated: false,
          totalLines: 0,
          entries: [],
        };
        res.status(200).json(missing);
        return;
      }
      if (hasFsErrorCode(error) && INVALID_LOG_PATH_CODES.has(error.code)) {
        res.status(422).json({
          ok: false,
          code: 'invalid_log_path',
          error: 'Backend log path must not be a symlink or directory',
        });
        return;
      }
      res.status(500).json({
        ok: false,
        code: 'backend_log_read_failed',
        error: 'Failed to read backend log',
      });
    } finally {
      await handle?.close().catch(() => undefined);
    }
  };
}
