import http, { type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import type { Duplex } from 'node:stream';
import zlib from 'node:zlib';

import type { Request, Response } from '../shared/http-contracts.js';
import { isString } from '../shared/object-guards.js';
import { PREVIEW_BRIDGE_ROUTE } from './preview-bridge-client.js';
import {
  PREVIEW_STATUS_HEADER,
  PREVIEW_STATUS_UPSTREAM_UNREACHABLE,
  renderUnregisteredPreviewHtml,
  renderUpstreamUnavailablePreviewHtml,
} from './preview-status-pages.js';

export const APP_PREVIEW_PREFIX = '/__app_preview';
export const BRIDGE_SCRIPT_TAG = `<script src="${PREVIEW_BRIDGE_ROUTE}"></script>`;

export interface PreviewTargetInput {
  host?: string | undefined;
  port: number;
  protocol?: 'http' | 'https' | undefined;
}

export interface PreviewTargetEndpoint {
  host: string;
  port: number;
  protocol: 'http' | 'https';
}

export interface PreviewTarget {
  workspaceKey: string;
  host: string;
  port: number;
  protocol: 'http' | 'https';
  updatedAt: number;
}

export interface PreviewTargetRegistry {
  register: (workspaceKey: string, target: PreviewTargetInput) => PreviewTarget;
  unregister: (workspaceKey: string) => boolean;
  resolve: (workspaceKey: string) => PreviewTarget | null;
  list: () => PreviewTarget[];
  clear: () => void;
}

export interface PreviewUpgradeClosable {
  terminate: () => void;
  once: (event: 'close', listener: () => void) => void;
}

export type PreviewUpgradeAuthorization =
  | {
    ok: true;
    bind?: ((socket: PreviewUpgradeClosable) => boolean) | undefined;
    release?: (() => void) | undefined;
  }
  | { ok: false; status: number; reason: string };

export interface PreviewProxyOptions {
  previewTargets: PreviewTargetRegistry;
  resolvePreviewTarget?: ((workspaceKey: string) => PreviewTargetInput | null | Promise<PreviewTargetInput | null>) | undefined;
  authorizePreviewRequest?: ((req: Request, res: Response) => Promise<boolean> | boolean) | undefined;
  authorizePreviewUpgrade?: ((req: IncomingMessage) => Promise<PreviewUpgradeAuthorization>) | undefined;
  rejectWebSocketUpgrade?: ((socket: Duplex, statusCode: number, reason: string) => void) | undefined;
  logger?: Pick<Console, 'warn' | 'error'> | undefined;
}

const WORKSPACE_KEY_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;
const NON_HTML_EXTENSION = /\.(?:js|mjs|cjs|css|json|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|eot|otf|wasm|mp4|webm|mp3|wav|pdf)$/i;
const MAX_HTML_INJECT_BYTES = 16 * 1024 * 1024;
const WS_CONNECT_TIMEOUT_MS = 5_000;

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'proxy-authorization',
]);

const DEFAULT_STRIPPED_UPSTREAM_RESPONSE_HEADERS = new Set([
  ...HOP_BY_HOP_HEADERS,
  'x-frame-options',
]);

export const isLoopbackPreviewHost = (host: string): boolean => {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized === 'localhost' || normalized === '::1') return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized);
};

export const isValidWorkspaceKey = (workspaceKey: string): boolean =>
  WORKSPACE_KEY_PATTERN.test(workspaceKey);

export const normalizePreviewTargetEndpoint = (input: PreviewTargetInput): PreviewTargetEndpoint => {
  const host = (input.host ?? '127.0.0.1').trim() || '127.0.0.1';
  if (!isLoopbackPreviewHost(host)) {
    throw new Error(`Refusing non-loopback preview host: ${host}`);
  }
  const port = Math.trunc(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid preview port: ${input.port}`);
  }
  const protocol = input.protocol === 'https' ? 'https' : 'http';
  return {
    host: host.replace(/^\[|\]$/g, ''),
    port,
    protocol,
  };
};

export const resolveDefaultPreviewTargetFromEnv = (
  env: NodeJS.ProcessEnv = process.env,
  logger?: Pick<Console, 'warn'>,
): PreviewTargetEndpoint | null => {
  const rawUrl = env.OPENCHAMBER_PREVIEW_TARGET_URL?.trim();
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`Unsupported preview protocol: ${parsed.protocol}`);
      }
      const protocol = parsed.protocol === 'https:' ? 'https' : 'http';
      const rawPort = parsed.port ? Number(parsed.port) : protocol === 'https' ? 443 : 80;
      return normalizePreviewTargetEndpoint({
        host: parsed.hostname,
        port: rawPort,
        protocol,
      });
    } catch (error) {
      logger?.warn?.(
        '[app-studio] ignoring invalid OPENCHAMBER_PREVIEW_TARGET_URL:',
        error instanceof Error ? error.message : String(error),
      );
      return null;
    }
  }

  const rawPort = env.OPENCHAMBER_PREVIEW_TARGET_PORT?.trim();
  if (!rawPort) return null;
  const parsedPort = Number(rawPort);
  const rawHost = env.OPENCHAMBER_PREVIEW_TARGET_HOST?.trim() || undefined;
  const rawProtocol = env.OPENCHAMBER_PREVIEW_TARGET_PROTOCOL?.trim().toLowerCase();
  if (rawProtocol && rawProtocol !== 'http' && rawProtocol !== 'https') {
    logger?.warn?.(`[app-studio] ignoring invalid OPENCHAMBER_PREVIEW_TARGET_PROTOCOL: ${rawProtocol}`);
    return null;
  }
  try {
    return normalizePreviewTargetEndpoint({
      host: rawHost,
      port: parsedPort,
      protocol: rawProtocol === 'https' ? 'https' : 'http',
    });
  } catch (error) {
    logger?.warn?.(
      '[app-studio] ignoring invalid OPENCHAMBER_PREVIEW_TARGET_* env config:',
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
};

const normalizeTarget = (workspaceKey: string, input: PreviewTargetInput): PreviewTarget => {
  if (!isValidWorkspaceKey(workspaceKey)) {
    throw new Error(`Invalid preview workspaceKey: ${workspaceKey}`);
  }
  const endpoint = normalizePreviewTargetEndpoint(input);
  return {
    workspaceKey,
    ...endpoint,
    updatedAt: Date.now(),
  };
};

export function createPreviewTargetRegistry(): PreviewTargetRegistry {
  const targets = new Map<string, PreviewTarget>();

  return {
    register(workspaceKey, input) {
      const normalized = normalizeTarget(workspaceKey, input);
      targets.set(workspaceKey, normalized);
      return normalized;
    },
    unregister(workspaceKey) {
      return targets.delete(workspaceKey);
    },
    resolve(workspaceKey) {
      return targets.get(workspaceKey) ?? null;
    },
    list() {
      return [...targets.values()];
    },
    clear() {
      targets.clear();
    },
  };
}

export const stripFrameAncestorsFromCsp = (headerValue: string): string => {
  const kept = headerValue
    .split(';')
    .map((directive) => directive.trim())
    .filter((directive) => directive.length > 0 && !/^frame-ancestors(?:\s|$)/i.test(directive));
  return kept.join('; ');
};

export const injectBridgeIntoHtml = (html: string): string => {
  if (html.includes(PREVIEW_BRIDGE_ROUTE)) {
    return html;
  }
  const headMatch = /<\/head>/i.exec(html);
  if (headMatch && headMatch.index >= 0) {
    return `${html.slice(0, headMatch.index)}${BRIDGE_SCRIPT_TAG}${html.slice(headMatch.index)}`;
  }
  const bodyMatch = /<\/body>/i.exec(html);
  if (bodyMatch && bodyMatch.index >= 0) {
    return `${html.slice(0, bodyMatch.index)}${BRIDGE_SCRIPT_TAG}${html.slice(bodyMatch.index)}`;
  }
  return `${html}${BRIDGE_SCRIPT_TAG}`;
};

interface ParsedPreviewRoute {
  workspaceKey: string;
  upstreamPath: string;
}

export const parsePreviewRequestPath = (rawUrl: string): ParsedPreviewRoute | null => {
  const queryIndex = rawUrl.indexOf('?');
  const rawPath = queryIndex >= 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
  const rawQuery = queryIndex >= 0 ? rawUrl.slice(queryIndex) : '';
  const match = /^\/__app_preview\/([^/]+)(\/.*)?$/.exec(rawPath);
  if (!match) return null;
  const rawKey = match[1];
  if (!rawKey) return null;
  let workspaceKey: string;
  try {
    workspaceKey = decodeURIComponent(rawKey);
  } catch {
    return null;
  }
  if (!isValidWorkspaceKey(workspaceKey)) return null;
  const subPath = match[2] && match[2].length > 0 ? match[2] : '/';
  return {
    workspaceKey,
    upstreamPath: `${subPath}${rawQuery}`,
  };
};

const firstHeaderString = (value: IncomingHttpHeaders[string]): string => {
  if (Array.isArray(value)) return value.find((entry) => isString(entry)) ?? '';
  return isString(value) ? value : '';
};

const isBrowserDocumentNavigation = (headers: IncomingHttpHeaders, upstreamPath: string): boolean => {
  const secFetchDest = firstHeaderString(headers['sec-fetch-dest']).trim().toLowerCase();
  if (secFetchDest === 'document' || secFetchDest === 'iframe') return true;
  if (secFetchDest) return false;
  const pathname = upstreamPath.split('?', 1)[0] ?? '/';
  if (NON_HTML_EXTENSION.test(pathname)) return false;
  const accept = firstHeaderString(headers.accept).trim().toLowerCase();
  return accept.includes('text/html') || accept.includes('application/xhtml+xml');
};

export const isLikelyHtmlDocumentRequest = (headers: IncomingHttpHeaders, upstreamPath: string): boolean => {
  const secFetchDest = firstHeaderString(headers['sec-fetch-dest']).trim().toLowerCase();
  if (secFetchDest === 'document' || secFetchDest === 'iframe') return true;
  if (secFetchDest && secFetchDest !== 'empty') return false;

  const pathname = upstreamPath.split('?', 1)[0] ?? '/';
  if (NON_HTML_EXTENSION.test(pathname)) return false;

  const accept = firstHeaderString(headers.accept).trim().toLowerCase();
  if (!accept) return true;
  if (accept.includes('text/html') || accept.includes('application/xhtml+xml')) return true;
  if (accept.includes('*/*')) return true;
  return false;
};

const formatHostHeader = (host: string, port: number): string =>
  host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;

const stripOpenChamberCookies = (cookieHeader: string): string =>
  cookieHeader
    .split(';')
    .map((segment) => segment.trim())
    .filter((segment) => {
      if (segment.length === 0) return false;
      const eqIdx = segment.indexOf('=');
      const name = (eqIdx >= 0 ? segment.slice(0, eqIdx) : segment).trim().toLowerCase();
      return !name.startsWith('oc_ui_session') && !name.startsWith('oc_tunnel_session');
    })
    .join('; ');

interface DecodedHtmlResult {
  decoded: Buffer;
  failed: boolean;
}

interface NoDelaySocket extends Duplex {
  setNoDelay?: (noDelay?: boolean) => void;
}

const hasSetNoDelay = (socket: Duplex): socket is NoDelaySocket =>
  'setNoDelay' in socket && typeof socket.setNoDelay === 'function';

const decodeHtmlBuffer = (rawBuffer: Buffer, contentEncoding: string): DecodedHtmlResult => {
  const encoding = contentEncoding.trim().toLowerCase();
  if (!encoding || encoding === 'identity') {
    return { decoded: rawBuffer, failed: false };
  }
  try {
    if (encoding === 'gzip') return { decoded: zlib.gunzipSync(rawBuffer), failed: false };
    if (encoding === 'deflate') return { decoded: zlib.inflateSync(rawBuffer), failed: false };
    if (encoding === 'br') return { decoded: zlib.brotliDecompressSync(rawBuffer), failed: false };
  } catch {
    return { decoded: rawBuffer, failed: true };
  }
  return { decoded: rawBuffer, failed: true };
};

const rewriteRedirectLocation = (location: string, workspaceKey: string): string => {
  if (!location.startsWith('/') || location.startsWith('//') || location.startsWith(`${APP_PREVIEW_PREFIX}/`)) {
    return location;
  }
  return `${APP_PREVIEW_PREFIX}/${encodeURIComponent(workspaceKey)}${location}`;
};

const sanitizeCspHeadersOnResponse = (
  headers: IncomingHttpHeaders,
  res: Response,
  removeHeaders: ReadonlySet<string>,
  workspaceKey: string,
  statusCode: number,
) => {
  for (const [rawKey, rawValue] of Object.entries(headers)) {
    if (rawValue === undefined) continue;
    const key = rawKey.toLowerCase();
    if (removeHeaders.has(key)) continue;

    if (key === 'content-security-policy' || key === 'content-security-policy-report-only') {
      const joined = Array.isArray(rawValue) ? rawValue.join(', ') : rawValue;
      const sanitized = stripFrameAncestorsFromCsp(joined);
      if (sanitized) {
        res.setHeader(key, sanitized);
      } else {
        res.removeHeader(key);
      }
      continue;
    }

    if (key === 'location' && statusCode >= 300 && statusCode < 400 && isString(rawValue)) {
      res.setHeader(key, rewriteRedirectLocation(rawValue, workspaceKey));
      continue;
    }

    res.setHeader(key, rawValue);
  }
  res.removeHeader('x-frame-options');
};

const defaultRejectUpgrade = (socket: Duplex, statusCode: number, reason: string) => {
  if (socket.destroyed) return;
  try {
    socket.write(`HTTP/1.1 ${statusCode} ${reason}\r\nConnection: close\r\n\r\n`);
  } catch {
    void 0;
  }
  socket.destroy();
};

export function createPreviewProxy({
  previewTargets,
  resolvePreviewTarget,
  authorizePreviewRequest,
  authorizePreviewUpgrade,
  rejectWebSocketUpgrade = defaultRejectUpgrade,
  logger = console,
}: PreviewProxyOptions) {
  const resolveTarget = async (workspaceKey: string): Promise<PreviewTarget | null> => {
    const registered = previewTargets.resolve(workspaceKey);
    if (registered) return registered;
    if (!resolvePreviewTarget) return null;
    const external = await resolvePreviewTarget(workspaceKey);
    if (!external) return null;
    try {
      return normalizeTarget(workspaceKey, external);
    } catch {
      return null;
    }
  };

  const handleHttpRequest = async (req: Request, res: Response): Promise<void> => {
    if (authorizePreviewRequest) {
      const allowed = await authorizePreviewRequest(req, res);
      if (!allowed) return;
    }

    const parsed = parsePreviewRequestPath(req.originalUrl || req.url);
    if (!parsed) {
      res.status(400).json({ ok: false, code: 'invalid_preview_path', error: 'Invalid preview path' });
      return;
    }

    const target = await resolveTarget(parsed.workspaceKey);
    if (!target) {
      if ((req.method || 'GET').toUpperCase() === 'GET' && isBrowserDocumentNavigation(req.headers, parsed.upstreamPath)) {
        res
          .status(404)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .setHeader('Cache-Control', 'no-store')
          .end(renderUnregisteredPreviewHtml(parsed.workspaceKey));
        return;
      }
      res.status(404).json({
        ok: false,
        code: 'unknown_preview_workspace',
        error: `No active preview server registered for ${parsed.workspaceKey}`,
      });
      return;
    }

    const outgoingHeaders: http.OutgoingHttpHeaders = {};
    for (const [rawKey, rawValue] of Object.entries(req.headers)) {
      if (rawValue === undefined) continue;
      const key = rawKey.toLowerCase();
      if (HOP_BY_HOP_HEADERS.has(key) || key === 'host' || key === 'authorization') continue;
      if (key === 'cookie') {
        const cleanedCookie = stripOpenChamberCookies(Array.isArray(rawValue) ? rawValue.join('; ') : rawValue);
        if (cleanedCookie) outgoingHeaders.cookie = cleanedCookie;
        continue;
      }
      outgoingHeaders[key] = rawValue;
    }
    outgoingHeaders.host = formatHostHeader(target.host, target.port);
    if (isLikelyHtmlDocumentRequest(req.headers, parsed.upstreamPath)) {
      outgoingHeaders['accept-encoding'] = 'identity';
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      const requestImpl = target.protocol === 'https' ? https.request : http.request;
      const upstreamReq = requestImpl({
        host: target.host,
        port: target.port,
        path: parsed.upstreamPath,
        method: req.method || 'GET',
        headers: outgoingHeaders,
      });

      const abortUpstream = () => {
        upstreamReq.destroy();
        done();
      };
      const onResClose = () => {
        if (!res.writableEnded) abortUpstream();
      };
      const onReqClose = () => {
        if (!req.complete) abortUpstream();
      };
      res.once('close', onResClose);
      res.once('finish', done);
      req.once('aborted', abortUpstream);
      req.once('close', onReqClose);

      upstreamReq.on('error', (error) => {
        logger.warn?.('[app-studio] preview proxy error:', error.message);
        if (!res.headersSent && !res.writableEnded) {
          res.setHeader(PREVIEW_STATUS_HEADER, PREVIEW_STATUS_UPSTREAM_UNREACHABLE);
          res.setHeader('Cache-Control', 'no-store');
          if ((req.method || 'GET').toUpperCase() === 'GET' && isBrowserDocumentNavigation(req.headers, parsed.upstreamPath)) {
            res
              .status(502)
              .setHeader('Content-Type', 'text/html; charset=utf-8')
              .end(renderUpstreamUnavailablePreviewHtml(parsed.workspaceKey, target));
          } else {
            res.status(502).json({
              ok: false,
              code: 'preview_upstream_error',
              error: 'Preview dev server is unreachable',
            });
          }
        } else if (!res.writableEnded && !res.destroyed) {
          res.end();
        }
        done();
      });

      upstreamReq.on('response', (upstreamRes) => {
        const statusCode = upstreamRes.statusCode ?? 502;
        const contentType = firstHeaderString(upstreamRes.headers['content-type']);
        const isHtml = /\btext\/html\b/i.test(contentType);
        const shouldInject = statusCode === 200 && isHtml && req.method !== 'HEAD';

        if (!shouldInject) {
          res.statusCode = statusCode;
          sanitizeCspHeadersOnResponse(
            upstreamRes.headers,
            res,
            DEFAULT_STRIPPED_UPSTREAM_RESPONSE_HEADERS,
            parsed.workspaceKey,
            statusCode,
          );
          upstreamRes.on('error', () => {
            if (!res.writableEnded && !res.destroyed) res.end();
            done();
          });
          upstreamRes.on('end', done);
          upstreamRes.pipe(res);
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let overflowed = false;

        upstreamRes.on('data', (chunk: Buffer) => {
          if (overflowed) return;
          totalBytes += chunk.length;
          if (totalBytes > MAX_HTML_INJECT_BYTES) {
            overflowed = true;
            const prefix = Buffer.concat([...chunks, chunk]);
            chunks.length = 0;
            res.statusCode = statusCode;
            sanitizeCspHeadersOnResponse(
              upstreamRes.headers,
              res,
              DEFAULT_STRIPPED_UPSTREAM_RESPONSE_HEADERS,
              parsed.workspaceKey,
              statusCode,
            );
            res.write(prefix);
            upstreamRes.pipe(res);
            return;
          }
          chunks.push(chunk);
        });

        upstreamRes.on('error', () => {
          if (!res.headersSent && !res.writableEnded) {
            res.status(502).json({ ok: false, code: 'preview_upstream_error', error: 'Preview stream failed' });
          } else if (!res.writableEnded && !res.destroyed) {
            res.end();
          }
          done();
        });

        upstreamRes.on('end', () => {
          if (overflowed) {
            done();
            return;
          }
          const rawBuffer = Buffer.concat(chunks);
          const encoding = firstHeaderString(upstreamRes.headers['content-encoding']);
          const { decoded, failed } = decodeHtmlBuffer(rawBuffer, encoding);

          if (failed) {
            res.statusCode = statusCode;
            sanitizeCspHeadersOnResponse(
              upstreamRes.headers,
              res,
              DEFAULT_STRIPPED_UPSTREAM_RESPONSE_HEADERS,
              parsed.workspaceKey,
              statusCode,
            );
            res.end(rawBuffer);
            done();
            return;
          }

          const injectedHtml = injectBridgeIntoHtml(decoded.toString('utf8'));
          const outBuffer = Buffer.from(injectedHtml, 'utf8');
          const injectedStrip = new Set([
            ...DEFAULT_STRIPPED_UPSTREAM_RESPONSE_HEADERS,
            'content-length',
            'content-encoding',
            'etag',
          ]);

          res.statusCode = statusCode;
          sanitizeCspHeadersOnResponse(
            upstreamRes.headers,
            res,
            injectedStrip,
            parsed.workspaceKey,
            statusCode,
          );
          res.setHeader('content-length', String(outBuffer.length));
          res.end(outBuffer);
          done();
        });
      });

      if (req.method === 'GET' || req.method === 'HEAD' || req.readableEnded) {
        upstreamReq.end();
      } else {
        req.pipe(upstreamReq);
      }
    });
  };

  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const parsed = parsePreviewRequestPath(req.url ?? '');
    if (!parsed) return;
    if (socket.destroyed) return;

    socket.on('error', () => undefined);

    let bound = false;
    let authRelease: (() => void) | undefined;
    const releaseUnboundAuth = () => {
      if (!bound && authRelease) {
        const release = authRelease;
        authRelease = undefined;
        release();
      }
    };

    void (async () => {
      if (authorizePreviewUpgrade) {
        const auth = await authorizePreviewUpgrade(req);
        if (!auth.ok) {
          rejectWebSocketUpgrade(socket, auth.status, auth.reason);
          return;
        }
        authRelease = auth.release;
        if (socket.destroyed) {
          releaseUnboundAuth();
          return;
        }
        if (auth.bind) {
          const admitted = auth.bind({
            terminate: () => socket.destroy(),
            once: (event, listener) => socket.once(event, listener),
          });
          if (!admitted) {
            releaseUnboundAuth();
            rejectWebSocketUpgrade(socket, 401, 'Session closed');
            return;
          }
          bound = true;
          authRelease = undefined;
        }
      }

      const target = await resolveTarget(parsed.workspaceKey);
      if (socket.destroyed) {
        releaseUnboundAuth();
        return;
      }
      if (!target) {
        releaseUnboundAuth();
        rejectWebSocketUpgrade(socket, 404, 'Preview workspace not found');
        return;
      }

      const hostHeader = formatHostHeader(target.host, target.port);
      const handshakeLines = [`${req.method || 'GET'} ${parsed.upstreamPath} HTTP/1.1`];
      const forwardHeaders: Record<string, string> = {};
      for (const [rawKey, rawValue] of Object.entries(req.headers)) {
        if (rawValue === undefined) continue;
        const key = rawKey.toLowerCase();
        if (key === 'host' || key === 'origin' || key === 'authorization' || key === 'cookie' || key.startsWith('x-forwarded-') || key === 'forwarded') {
          continue;
        }
        const value = Array.isArray(rawValue) ? rawValue.join(', ') : rawValue;
        if (/[\r\n]/.test(value)) continue;
        forwardHeaders[key] = value;
      }
      forwardHeaders.host = hostHeader;
      forwardHeaders.origin = `${target.protocol}://${hostHeader}`;
      forwardHeaders.connection = 'Upgrade';
      forwardHeaders.upgrade = 'websocket';

      for (const [name, value] of Object.entries(forwardHeaders)) {
        handshakeLines.push(`${name}: ${value}`);
      }
      const rawHandshake = `${handshakeLines.join('\r\n')}\r\n\r\n`;

      const upstreamSocket = target.protocol === 'https'
        ? tls.connect({ host: target.host, port: target.port, servername: target.host })
        : net.connect({ host: target.host, port: target.port });

      let connected = false;
      const connectTimer = setTimeout(() => {
        if (!connected) {
          upstreamSocket.destroy();
          rejectWebSocketUpgrade(socket, 504, 'Preview WebSocket upstream timeout');
        }
      }, WS_CONNECT_TIMEOUT_MS);
      connectTimer.unref?.();

      const teardown = () => {
        clearTimeout(connectTimer);
        if (!upstreamSocket.destroyed) upstreamSocket.destroy();
        if (!socket.destroyed) socket.destroy();
      };

      upstreamSocket.once('connect', () => {
        connected = true;
        clearTimeout(connectTimer);
        upstreamSocket.setNoDelay?.(true);
        if (hasSetNoDelay(socket)) {
          socket.setNoDelay?.(true);
        }
        upstreamSocket.write(rawHandshake);
        if (head.length > 0) upstreamSocket.write(head);
        upstreamSocket.pipe(socket);
        socket.pipe(upstreamSocket);
      });

      upstreamSocket.once('error', () => {
        clearTimeout(connectTimer);
        if (!connected) {
          rejectWebSocketUpgrade(socket, 502, 'Preview WebSocket upstream unreachable');
        } else {
          teardown();
        }
      });
      upstreamSocket.once('close', teardown);
      socket.once('close', teardown);
      socket.once('error', teardown);
    })().catch((error) => {
      releaseUnboundAuth();
      logger.warn?.('[app-studio] preview WebSocket upgrade failed:', error instanceof Error ? error.message : String(error));
      rejectWebSocketUpgrade(socket, 500, 'Upgrade failed');
    });
  };

  return {
    handleHttpRequest,
    handleUpgrade,
  };
}
