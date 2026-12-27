import http from 'node:http';
import https from 'node:https';
import { z } from 'zod';

import type { RequestHandler } from '../shared/http-contracts.js';
import { isString } from '../shared/object-guards.js';
import {
  isValidWorkspaceKey,
  normalizePreviewTargetEndpoint,
  type PreviewTargetEndpoint,
  type PreviewTargetInput,
  type PreviewTargetRegistry,
} from './preview-proxy.js';

export const MAX_PREVIEW_READ_BYTES = 256 * 1024;
export const PREVIEW_READ_TIMEOUT_MS = 15_000;

const MAX_APP_HEADERS = 64;
const MAX_HEADER_VALUE_LENGTH = 4096;

const ALLOWED_APP_HEADER_NAMES = new Set([
  'accept',
  'accept-language',
  'cache-control',
  'if-none-match',
  'if-modified-since',
  'x-request-id',
  'x-correlation-id',
  'x-tenant-id',
  'x-workspace-id',
  'x-actor-id',
  'x-role',
  'x-csrf-token',
  'x-requested-with',
]);

export interface PreviewReadResult {
  status: number;
  ok: boolean;
  durationMs: number;
  contentType: string;
  bodyText: string;
  redirected: boolean;
  redirectLocation: string | null;
}

export interface PreviewReadOptions {
  previewTargets: PreviewTargetRegistry;
  resolvePreviewTarget?: ((workspaceKey: string) => PreviewTargetInput | null | Promise<PreviewTargetInput | null>) | undefined;
  authorizeRequest?: ((req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => Promise<boolean> | boolean) | undefined;
  timeoutMs?: number | undefined;
  logger?: Pick<Console, 'warn' | 'error'> | undefined;
}

const hasInvalidHeaderChars = (value: string): boolean => {
  for (let idx = 0; idx < value.length; idx += 1) {
    const code = value.charCodeAt(idx);
    if (code <= 0x1f || code === 0x7f || code > 0xff) return true;
  }
  return false;
};

const hasInvalidPathChars = (value: string): boolean => {
  for (let idx = 0; idx < value.length; idx += 1) {
    const code = value.charCodeAt(idx);
    if (code < 0x21 || code > 0x7e) return true;
  }
  return false;
};

export const isSafeRelativeReadPath = (rawPath: string): boolean => {
  if (!rawPath.startsWith('/') || rawPath.startsWith('//')) return false;
  if (rawPath.includes('://') || rawPath.includes('\\') || rawPath.includes('#')) return false;
  if (hasInvalidPathChars(rawPath)) return false;
  try {
    const parsed = new URL(rawPath, 'http://127.0.0.1');
    if (parsed.origin !== 'http://127.0.0.1') return false;
    if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return false;
  } catch {
    return false;
  }
  return true;
};

const previewReadBodySchema = z.object({
  workspaceKey: z.string().min(1).max(128).refine(isValidWorkspaceKey, {
    message: 'Invalid preview workspaceKey',
  }),
  method: z.enum(['GET', 'HEAD']),
  path: z.string().min(1).max(2048).refine(isSafeRelativeReadPath, {
    message: 'Preview proxy-read path must be a safe printable ASCII relative path starting with a single /',
  }),
  appAuthorization: z
    .string()
    .max(8192)
    .refine((value) => !hasInvalidHeaderChars(value), {
      message: 'appAuthorization must contain only valid Latin-1 header characters without control characters',
    })
    .optional(),
  appHeaders: z
    .record(z.string(), z.string())
    .refine((headers) => Object.keys(headers).length <= MAX_APP_HEADERS, {
      message: 'Too many appHeaders entries',
    })
    .optional(),
});

const firstHeaderString = (value: http.IncomingHttpHeaders[string]): string => {
  if (Array.isArray(value)) return value.find((entry) => isString(entry)) ?? '';
  return isString(value) ? value : '';
};

const formatHostHeader = (host: string, port: number): string =>
  host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;

const resolveEndpoint = async (
  workspaceKey: string,
  previewTargets: PreviewTargetRegistry,
  resolvePreviewTarget: PreviewReadOptions['resolvePreviewTarget'],
): Promise<PreviewTargetEndpoint | null> => {
  const registered = previewTargets.resolve(workspaceKey);
  if (registered) {
    return {
      host: registered.host,
      port: registered.port,
      protocol: registered.protocol,
    };
  }
  if (!resolvePreviewTarget) return null;
  const external = await resolvePreviewTarget(workspaceKey);
  if (!external) return null;
  try {
    return normalizePreviewTargetEndpoint(external);
  } catch {
    return null;
  }
};

export function createPreviewReadHandler({
  previewTargets,
  resolvePreviewTarget,
  authorizeRequest,
  timeoutMs = PREVIEW_READ_TIMEOUT_MS,
  logger = console,
}: PreviewReadOptions): RequestHandler {
  return async (req, res) => {
    if (authorizeRequest) {
      const allowed = await authorizeRequest(req, res);
      if (!allowed) return;
    }

    const parsed = previewReadBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        code: 'invalid_preview_read_request',
        error: parsed.error.issues[0]?.message ?? 'Invalid preview proxy-read payload',
      });
      return;
    }

    const outgoingHeaders: http.OutgoingHttpHeaders = {
      'accept-encoding': 'identity',
      connection: 'close',
    };

    if (parsed.data.appHeaders) {
      for (const [rawKey, rawValue] of Object.entries(parsed.data.appHeaders)) {
        const key = rawKey.trim().toLowerCase();
        if (!ALLOWED_APP_HEADER_NAMES.has(key)) continue;
        if (hasInvalidHeaderChars(rawValue) || rawValue.length > MAX_HEADER_VALUE_LENGTH) {
          res.status(400).json({
            ok: false,
            code: 'invalid_preview_read_request',
            error: `Invalid value for header ${key}`,
          });
          return;
        }
        outgoingHeaders[key] = rawValue;
      }
    }

    const trimmedAuth = parsed.data.appAuthorization?.trim();
    if (trimmedAuth) {
      outgoingHeaders.authorization = trimmedAuth;
    }

    const target = await resolveEndpoint(parsed.data.workspaceKey, previewTargets, resolvePreviewTarget);
    if (!target) {
      res.status(404).json({
        ok: false,
        code: 'unknown_preview_workspace',
        error: `No active preview server registered for ${parsed.data.workspaceKey}`,
      });
      return;
    }

    outgoingHeaders.host = formatHostHeader(target.host, target.port);
    const startedAt = performance.now();
    const method = parsed.data.method;
    const requestImpl = target.protocol === 'https' ? https.request : http.request;

    await new Promise<void>((resolve) => {
      let upstreamReq: http.ClientRequest;
      try {
        upstreamReq = requestImpl({
          host: target.host,
          port: target.port,
          path: parsed.data.path,
          method,
          headers: outgoingHeaders,
        });
      } catch (error) {
        logger.warn?.(
          '[app-studio] preview proxy-read rejected request:',
          error instanceof Error ? error.message : String(error),
        );
        if (!res.headersSent && !res.writableEnded) {
          const isInvalidRequestError = error instanceof TypeError;
          res.status(isInvalidRequestError ? 400 : 502).json(
            isInvalidRequestError
              ? {
                  ok: false,
                  code: 'invalid_preview_read_request',
                  error: 'Invalid preview proxy-read request target or headers',
                }
              : {
                  ok: false,
                  code: 'preview_upstream_error',
                  error: 'Preview dev server request failed',
                },
          );
        }
        resolve();
        return;
      }

      let settled = false;
      let timedOut = false;

      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(deadlineTimer);
        res.off('close', onResClose);
        req.off('aborted', onClientAbort);
        req.off('close', onReqClose);
        resolve();
      };

      const deadlineTimer = setTimeout(() => {
        timedOut = true;
        upstreamReq.destroy();
        if (!res.headersSent && !res.writableEnded) {
          res.status(504).json({
            ok: false,
            code: 'preview_read_timeout',
            error: 'Preview read request timed out',
          });
        }
        finish();
      }, timeoutMs);
      deadlineTimer.unref?.();

      const abortUpstream = () => {
        upstreamReq.destroy();
        finish();
      };
      const onResClose = () => {
        if (!res.writableEnded) abortUpstream();
      };
      const onReqClose = () => {
        if (!req.complete) abortUpstream();
      };
      const onClientAbort = () => abortUpstream();

      res.once('close', onResClose);
      req.once('aborted', onClientAbort);
      req.once('close', onReqClose);

      upstreamReq.on('error', (error) => {
        if (settled || timedOut) return;
        logger.warn?.('[app-studio] preview proxy-read error:', error.message);
        if (!res.headersSent && !res.writableEnded) {
          res.status(502).json({
            ok: false,
            code: 'preview_upstream_error',
            error: 'Preview dev server is unreachable',
          });
        }
        finish();
      });

      upstreamReq.on('response', (upstreamRes) => {
        if (settled || timedOut) {
          upstreamRes.destroy();
          return;
        }
        const status = upstreamRes.statusCode ?? 502;
        const contentType = firstHeaderString(upstreamRes.headers['content-type']);
        const redirected = status >= 300 && status < 400 && status !== 304;
        const rawLocation = firstHeaderString(upstreamRes.headers.location).trim();
        const redirectLocation = redirected && rawLocation ? rawLocation : null;
        const durationMs = Math.max(0, Math.round(performance.now() - startedAt));

        if (method === 'HEAD' || redirected || status === 204 || status === 304) {
          upstreamRes.resume();
          const result: PreviewReadResult = {
            status,
            ok: status >= 200 && status < 300,
            durationMs,
            contentType,
            bodyText: '',
            redirected,
            redirectLocation,
          };
          if (!res.headersSent && !res.writableEnded) {
            res.status(200).json(result);
          }
          finish();
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let overflowed = false;

        upstreamRes.on('data', (chunk: Buffer) => {
          if (settled || overflowed) return;
          totalBytes += chunk.length;
          if (totalBytes > MAX_PREVIEW_READ_BYTES) {
            overflowed = true;
            upstreamRes.destroy();
            if (!res.headersSent && !res.writableEnded) {
              res.status(502).json({
                ok: false,
                code: 'preview_response_too_large',
                error: 'Preview response exceeded 256 KiB limit',
              });
            }
            finish();
            return;
          }
          chunks.push(chunk);
        });

        upstreamRes.on('error', () => {
          if (settled || overflowed || timedOut) return;
          if (!res.headersSent && !res.writableEnded) {
            res.status(502).json({
              ok: false,
              code: 'preview_upstream_error',
              error: 'Preview response stream failed',
            });
          }
          finish();
        });

        upstreamRes.on('end', () => {
          if (settled || overflowed || timedOut) return;
          const result: PreviewReadResult = {
            status,
            ok: status >= 200 && status < 300,
            durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
            contentType,
            bodyText: Buffer.concat(chunks).toString('utf8'),
            redirected: false,
            redirectLocation: null,
          };
          if (!res.headersSent && !res.writableEnded) {
            res.status(200).json(result);
          }
          finish();
        });
      });

      upstreamReq.end();
    });
  };
}
