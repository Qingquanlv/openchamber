import crypto from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import compression from 'compression';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket, { WebSocketServer } from 'ws';
import { z } from 'zod';

import { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { consumeRelayProof, relayProofHeaders } from '../relay/provenance.js';
import { createRequestSecurityRuntime } from '../security/request-security.js';
import { isString } from '../shared/object-guards.js';
import { createTunnelAuth, hubBearerCheck } from '../tunnels/tunnel-auth.js';
import { createUiAuth } from '../ui-auth/ui-auth.js';
import { createFdaDaemonManager } from './fda-daemon.js';
import { evaluateGlobalChatEditGuard } from './global-chat-guard.js';
import { createPreviewProxy, createPreviewTargetRegistry } from './preview-proxy.js';
import {
  isAppStudioRawBodyPath,
  isAppStudioUncompressedPath,
  registerAppStudioRoutes,
  resolveDefaultPreviewTargetFromEnv,
} from './routes.js';

interface RunningServer {
  baseUrl: string;
  port: number;
  server: http.Server;
  close: () => Promise<void>;
}

interface HttpCapture {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

const healthSchema = z.object({ ok: z.boolean(), pid: z.number(), tokenMode: z.number().optional() });
const forwardedEchoSchema = z.object({
  method: z.string(),
  url: z.string(),
  hadCookie: z.boolean(),
  body: z.string(),
});
const ssePayloadSchema = z.object({ case_id: z.string(), body: z.string() });
const guardResponseSchema = z.object({
  allowed: z.boolean(),
  reason: z.string().optional(),
  blockedPaths: z.array(z.string()),
  suggestedSliceTitle: z.string().optional(),
});
const targetListSchema = z.object({
  targets: z.array(z.object({ workspaceKey: z.string(), host: z.string(), port: z.number() })),
});

interface BridgeMessagePayload {
  pathname?: string;
  selector?: string;
  fileLine?: string | null;
  kind?: string;
  message?: string;
  method?: string;
  url?: string;
  sameOrigin?: boolean;
  status?: number;
  ok?: boolean;
  durationMs?: number;
  timestamp?: number;
  route?: string;
  error?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
  stack?: string;
}

interface BridgePostedMessage {
  source: string;
  type: string;
  payload: BridgeMessagePayload;
}

interface FakeBridgeEvent {
  metaKey?: boolean;
  ctrlKey?: boolean;
  target?: FakeBridgeElement;
  composedPath?: () => FakeBridgeElement[];
  preventDefault?: () => void;
  stopPropagation?: () => void;
  message?: string;
  filename?: string;
  lineno?: number;
  colno?: number;
}

interface FakeBridgeElement {
  nodeType: number;
  id: string;
  tagName: string;
  className: string;
  textContent: string;
  outerHTML: string;
  parentElement: null;
  closest: () => null;
  getBoundingClientRect: () => { x: number; y: number; width: number; height: number };
  getAttribute: () => null;
  __reactFiber$test: {
    type: { name: string };
    _debugSource: { fileName: string; lineNumber: number; columnNumber: number };
  };
}

interface WsEchoState {
  text?: string;
  binary?: Buffer;
}

const listenLoopback = (server: http.Server): Promise<RunningServer> =>
  new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address();
      if (!addr || isString(addr)) {
        reject(new Error('Expected TCP address'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        port: addr.port,
        server,
        close: () =>
          new Promise((closeResolve) => {
            server.closeAllConnections?.();
            server.close(() => closeResolve());
          }),
      });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(0, '127.0.0.1');
  });

const requestRaw = (
  targetUrl: string,
  options: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {},
): Promise<HttpCapture> =>
  new Promise((resolve, reject) => {
    const url = new URL(targetUrl);
    const req = http.request(
      {
        host: url.hostname,
        port: Number(url.port),
        path: `${url.pathname}${url.search}`,
        method: options.method ?? 'GET',
        headers: options.headers ?? {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.end(options.body);
    } else {
      req.end();
    }
  });

const writeMockFdaScript = (dir: string): string => {
  const scriptPath = path.join(dir, 'mock-fda-serve.mjs');
  const script = `
import fs from 'node:fs';
import http from 'node:http';

const argv = process.argv.slice(2);
const readFlag = (name) => {
  const idx = argv.indexOf(name);
  return idx >= 0 ? argv[idx + 1] : undefined;
};
const command = argv[0];
if (command !== 'serve') {
  process.stderr.write('expected serve subcommand\\n');
  process.exit(2);
}
const host = readFlag('--host') || '127.0.0.1';
const tokenFile = readFlag('--token-file');
const expectedToken = tokenFile ? fs.readFileSync(tokenFile, 'utf8').trim() : '';
const tokenMode = tokenFile ? (fs.statSync(tokenFile).mode & 0o777) : 0;
let sseAbortedResolve = null;

const server = http.createServer((req, res) => {
  const auth = req.headers.authorization || '';
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, pid: process.pid, tokenMode }));
    return;
  }
  if (auth !== 'Bearer ' + expectedToken) {
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: false, code: 'unauthorized' }));
    return;
  }
  if (req.url?.startsWith('/studio/tests/run')) {
    if (req.url?.startsWith('/studio/prototype')) {
    const html = '<!doctype html><html><head><title>Draft</title></head><body><button id="hero-buy">Buy</button></body></html>';
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': 'sandbox allow-scripts allow-forms',
      'content-length': String(Buffer.byteLength(html, 'utf8')),
    });
    res.end(html);
    return;
  }
  const bodyChunks = [];
    req.on('data', (c) => bodyChunks.push(c));
    req.on('end', () => {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
      });
      res.write('event: case_started\\ndata: ' + JSON.stringify({ case_id: 'c1', body: Buffer.concat(bodyChunks).toString('utf8') }) + '\\n\\n');
      const onGone = () => {
        if (sseAbortedResolve) {
          sseAbortedResolve();
          sseAbortedResolve = null;
        }
      };
      req.on('aborted', onGone);
      res.on('close', onGone);
    });
    return;
  }
  if (req.url === '/__test/wait-sse-abort') {
    new Promise((resolve) => {
      sseAbortedResolve = resolve;
    }).then(() => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ aborted: true }));
    });
    return;
  }
  if (req.url?.startsWith('/studio/prototype')) {
    const html = '<!doctype html><html><head><title>Draft</title></head><body><button id="hero-buy">Buy</button></body></html>';
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': 'sandbox allow-scripts allow-forms',
      'content-length': String(Buffer.byteLength(html, 'utf8')),
    });
    res.end(html);
    return;
  }
  const bodyChunks = [];
  req.on('data', (c) => bodyChunks.push(c));
  req.on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      method: req.method,
      url: req.url,
      pid: process.pid,
      hadCookie: Boolean(req.headers.cookie),
      forwardedAuth: auth,
      body: Buffer.concat(bodyChunks).toString('utf8'),
    }));
  });
});

server.listen(0, host, () => {
  const addr = server.address();
  const ready = {
    type: 'fda-serve-ready',
    host,
    port: addr.port,
    pid: process.pid,
    token_file: tokenFile,
  };
  process.stdout.write(JSON.stringify(ready) + '\\n');
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
`;
  fs.writeFileSync(scriptPath, script, 'utf8');
  return scriptPath;
};

describe('App Studio server routes and proxies', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) {
        await fn();
      }
    }
  });

  it('spawns fda serve, strips /api/fda prefix, attaches Bearer token, streams SSE unbuffered, aborts on disconnect, and auto-restarts on crash', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-app-studio-test-'));
    cleanups.push(async () => fs.rmSync(tempDir, { recursive: true, force: true }));
    const mockScript = writeMockFdaScript(tempDir);

    const daemon = createFdaDaemonManager({
      fdaBin: process.execPath,
      fdaArgsPrefix: [mockScript],
      startupTimeoutMs: 5_000,
    });

    const monorepoBackendBlocked = evaluateGlobalChatEditGuard({
      paths: [
        'packages/backend/routes/orders.ts',
        'apps/api/controllers/checkout.mjs',
        'frontend/src/api/client.ts',
      ],
      mode: 'global-chat',
    });
    expect(monorepoBackendBlocked.allowed).toBe(false);
    expect(monorepoBackendBlocked.blockedPaths).toEqual([
      'packages/backend/routes/orders.ts',
      'apps/api/controllers/checkout.mjs',
    ]);

    const app = express();
    app.use(
      compression({
        filter: (req, res) => {
          if (isAppStudioUncompressedPath(req.path || req.url || '')) {
            return false;
          }
          return compression.filter(req, res);
        },
        threshold: 16,
      }),
    );
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, {
      express,
      fdaDaemon: daemon,
    });
    cleanups.push(async () => {
      await studio.dispose();
    });

    const running = await listenLoopback(httpServer);
    cleanups.push(running.close);

    const health = await requestRaw(`${running.baseUrl}/api/fda/health`);
    expect(health.status).toBe(200);
    const healthJson = healthSchema.parse(JSON.parse(health.body.toString('utf8')));
    expect(healthJson.ok).toBe(true);
    expect(healthJson.tokenMode).toBe(0o600);
    const firstPid = healthJson.pid;

    const forwarded = await requestRaw(
      `${running.baseUrl}/api/fda/studio/tests?targetDir=%2Ftmp%2Fproj&sliceId=s1`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer client-secret-should-strip',
          cookie: 'oc_ui_session=strip-me',
        },
        body: JSON.stringify({ hello: 'world' }),
      },
    );
    expect(forwarded.status).toBe(200);
    const forwardedJson = forwardedEchoSchema.parse(JSON.parse(forwarded.body.toString('utf8')));
    expect(forwardedJson.method).toBe('POST');
    expect(forwardedJson.url).toBe('/studio/tests?targetDir=%2Ftmp%2Fproj&sliceId=s1');
    expect(forwardedJson.hadCookie).toBe(false);
    expect(forwardedJson.body).toBe('{"hello":"world"}');

    const abortSignalPromise = requestRaw(`${running.baseUrl}/api/fda/__test/wait-sse-abort`);

    const sseFirstChunk = await new Promise<{ status: number; headers: http.IncomingHttpHeaders; chunk: string }>(
      (resolve, reject) => {
        const parsed = new URL(`${running.baseUrl}/api/fda/studio/tests/run`);
        const req = http.request(
          {
            host: parsed.hostname,
            port: Number(parsed.port),
            path: parsed.pathname,
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'accept-encoding': 'gzip',
            },
          },
          (res) => {
            res.once('data', (chunk: Buffer) => {
              const firstText = chunk.toString('utf8');
              const headers = res.headers;
              const status = res.statusCode ?? 0;
              req.destroy();
              res.destroy();
              resolve({ status, headers, chunk: firstText });
            });
          },
        );
        req.on('error', reject);
        req.end(JSON.stringify({ family: 'api' }));
      },
    );

    expect(sseFirstChunk.status).toBe(200);
    expect(sseFirstChunk.headers['content-type']).toContain('text/event-stream');
    expect(sseFirstChunk.headers['content-encoding']).toBeUndefined();
    expect(sseFirstChunk.headers['cache-control']).toContain('no-cache');
    expect(sseFirstChunk.headers['x-accel-buffering']).toBe('no');
    expect(sseFirstChunk.chunk).toContain('event: case_started');
    const dataMatch = /^data:\s*(.+)$/m.exec(sseFirstChunk.chunk);
    expect(dataMatch?.[1]).toBeTruthy();
    const sseData = ssePayloadSchema.parse(JSON.parse(dataMatch?.[1] ?? '{}'));
    expect(sseData.case_id).toBe('c1');
    expect(sseData.body).toBe('{"family":"api"}');

    const abortedAck = await abortSignalPromise;
    expect(abortedAck.status).toBe(200);
    expect(JSON.parse(abortedAck.body.toString('utf8'))).toEqual({ aborted: true });

    process.kill(firstPid, 'SIGKILL');
    const healthAfterCrash = await requestRaw(`${running.baseUrl}/api/fda/health`);
    expect(healthAfterCrash.status).toBe(200);
    const secondJson = healthSchema.parse(JSON.parse(healthAfterCrash.body.toString('utf8')));
    expect(secondJson.ok).toBe(true);
    expect(secondJson.pid).not.toBe(firstPid);
  });

  it('returns 503 when fda serve fails to start', async () => {
    const failingDaemon = createFdaDaemonManager({
      fdaBin: process.execPath,
      fdaArgsPrefix: ['-e', 'process.stderr.write("boom"); process.exit(1)'],
      startupTimeoutMs: 2_000,
    });
    const monorepoBackendBlocked = evaluateGlobalChatEditGuard({
      paths: [
        'packages/backend/routes/orders.ts',
        'apps/api/controllers/checkout.mjs',
        'frontend/src/api/client.ts',
      ],
      mode: 'global-chat',
    });
    expect(monorepoBackendBlocked.allowed).toBe(false);
    expect(monorepoBackendBlocked.blockedPaths).toEqual([
      'packages/backend/routes/orders.ts',
      'apps/api/controllers/checkout.mjs',
    ]);

    const app = express();
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, {
      express,
      fdaDaemon: failingDaemon,
    });
    cleanups.push(async () => {
      await studio.dispose();
    });
    const running = await listenLoopback(httpServer);
    cleanups.push(running.close);

    const res = await requestRaw(`${running.baseUrl}/api/fda/health`);
    expect(res.status).toBe(503);
    expect(JSON.parse(res.body.toString('utf8'))).toMatchObject({ ok: false, code: 'fda_unavailable' });
  });

  it('invalidates a stale fda endpoint when a raw-body POST hits ECONNREFUSED so the next request recovers', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-app-studio-post-recover-'));
    cleanups.push(async () => fs.rmSync(tempDir, { recursive: true, force: true }));
    const scriptPath = path.join(tempDir, 'mock-fda-close-listener.mjs');
    fs.writeFileSync(
      scriptPath,
      `
import http from 'node:http';
const server = http.createServer((req, res) => {
  if (req.url === '/__test/close-listener') {
    server.close();
    res.writeHead(200, { 'content-type': 'application/json', connection: 'close' });
    res.end(JSON.stringify({ ok: true, pid: process.pid }));
    setInterval(() => {}, 60_000);
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, pid: process.pid }));
});
server.listen(0, '127.0.0.1', () => {
  const addr = server.address();
  process.stdout.write(JSON.stringify({ type: 'fda-serve-ready', host: '127.0.0.1', port: addr.port, pid: process.pid }) + '\\n');
});
process.on('SIGTERM', () => process.exit(0));
`,
      'utf8',
    );

    const daemon = createFdaDaemonManager({
      fdaBin: process.execPath,
      fdaArgsPrefix: [scriptPath],
      startupTimeoutMs: 5_000,
    });
    const app = express();
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, { express, fdaDaemon: daemon });
    cleanups.push(async () => {
      await studio.dispose();
    });
    const running = await listenLoopback(httpServer);
    cleanups.push(running.close);

    const first = await requestRaw(`${running.baseUrl}/api/fda/health`);
    expect(first.status).toBe(200);
    const firstPid = healthSchema.parse(JSON.parse(first.body.toString('utf8'))).pid;

    const closeRes = await requestRaw(`${running.baseUrl}/api/fda/__test/close-listener`, { method: 'POST' });
    expect(closeRes.status).toBe(200);

    const failedPost = await requestRaw(`${running.baseUrl}/api/fda/studio/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ step: 1 }),
    });
    expect(failedPost.status).toBe(502);
    expect(daemon.getEndpoint()).toBeNull();

    const recovered = await requestRaw(`${running.baseUrl}/api/fda/health`);
    expect(recovered.status).toBe(200);
    const secondPid = healthSchema.parse(JSON.parse(recovered.body.toString('utf8'))).pid;
    expect(secondPid).not.toBe(firstPid);
  });

  it('test_preview_proxy_injects_bridge_only_into_plain_html_and_preserves_assets_and_ws', async () => {
    const jsBytes = Buffer.from('console.log("hello preview asset"); // </head></body>\n', 'utf8');
    const gzipJsBytes = zlib.gzipSync(jsBytes);
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0x80]);
    let lastHtmlAcceptEncoding = '';
    let lastAssetAcceptEncoding = '';

    const upstreamServer = http.createServer((req: IncomingMessage, res: ServerResponse) => {
      if (req.url === '/') {
        lastHtmlAcceptEncoding = String(req.headers['accept-encoding'] ?? '');
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'x-frame-options': 'DENY',
          'content-security-policy': "default-src 'self'; frame-ancestors 'none'; script-src 'self'",
        });
        res.end('<!doctype html><html><head><title>Preview</title></head><body><div id="root"></div></body></html>');
        return;
      }
      if (req.url === '/body-only') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<html><body><main>App</main></body></html>');
        return;
      }
      if (req.url === '/app.js') {
        lastAssetAcceptEncoding = String(req.headers['accept-encoding'] ?? '');
        res.writeHead(200, {
          'content-type': 'application/javascript; charset=utf-8',
          'content-encoding': 'gzip',
          'content-length': String(gzipJsBytes.length),
        });
        res.end(gzipJsBytes);
        return;
      }
      if (req.url === '/plain.js') {
        res.writeHead(200, {
          'content-type': 'application/javascript; charset=utf-8',
          'content-length': String(jsBytes.length),
        });
        res.end(jsBytes);
        return;
      }
      if (req.url === '/logo.png') {
        res.writeHead(200, {
          'content-type': 'image/png',
          'content-length': String(pngBytes.length),
        });
        res.end(pngBytes);
        return;
      }
      if (req.url === '/not-modified') {
        res.writeHead(304, {
          'content-type': 'text/html; charset=utf-8',
          etag: '"v1"',
        });
        res.end();
        return;
      }
      if (req.url === '/missing') {
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<html><head></head><body>Not Found</body></html>');
        return;
      }
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{"error":"boom"}');
    });

    const wss = new WebSocketServer({ noServer: true });
    let wsSeenPath = '';
    let wsSeenProtocol = '';
    wss.on('connection', (socket, req) => {
      wsSeenPath = req.url ?? '';
      wsSeenProtocol = socket.protocol;
      socket.on('message', (data, isBinary) => {
        socket.send(data, { binary: isBinary });
      });
    });
    upstreamServer.on('upgrade', (req, socket, head) => {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    });

    const upstream = await listenLoopback(upstreamServer);
    cleanups.push(async () => {
      wss.close();
      await upstream.close();
    });

    const previewTargets = createPreviewTargetRegistry();
    expect(() => previewTargets.register('bad-host', { host: '10.0.0.5', port: 5173 })).toThrow();
    expect(() => previewTargets.register('bad-domain', { host: 'example.com', port: 5173 })).toThrow();

    const monorepoBackendBlocked = evaluateGlobalChatEditGuard({
      paths: [
        'packages/backend/routes/orders.ts',
        'apps/api/controllers/checkout.mjs',
        'frontend/src/api/client.ts',
      ],
      mode: 'global-chat',
    });
    expect(monorepoBackendBlocked.allowed).toBe(false);
    expect(monorepoBackendBlocked.blockedPaths).toEqual([
      'packages/backend/routes/orders.ts',
      'apps/api/controllers/checkout.mjs',
    ]);

    const app = express();
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, {
      express,
      previewTargets,
      fdaDaemon: createFdaDaemonManager({
        fdaBin: process.execPath,
        fdaArgsPrefix: ['-e', 'process.exit(0)'],
      }),
    });
    cleanups.push(async () => {
      await studio.dispose();
    });
    const proxy = await listenLoopback(httpServer);
    cleanups.push(proxy.close);

    expect(isAppStudioRawBodyPath('/api/fda/studio/tests')).toBe(true);
    expect(isAppStudioRawBodyPath('/__app_preview/ws-demo/form')).toBe(true);
    expect(isAppStudioRawBodyPath('/api/app-studio/guard-global-edit')).toBe(false);

    const missingWorkspace = await requestRaw(`${proxy.baseUrl}/__app_preview/missing-ws/`);
    expect(missingWorkspace.status).toBe(404);

    const rejectedTarget = await requestRaw(`${proxy.baseUrl}/api/app-studio/preview/targets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceKey: 'bad', host: '192.168.1.5', port: 5173 }),
    });
    expect(rejectedTarget.status).toBe(400);

    const registeredTarget = await requestRaw(`${proxy.baseUrl}/api/app-studio/preview/targets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceKey: 'ws-demo', host: '127.0.0.1', port: upstream.port }),
    });
    expect(registeredTarget.status).toBe(200);

    const targetList = targetListSchema.parse(
      JSON.parse((await requestRaw(`${proxy.baseUrl}/api/app-studio/preview/targets`)).body.toString('utf8')),
    );
    expect(targetList.targets.map((entry) => entry.workspaceKey)).toEqual(['ws-demo']);

    const bridgeResp = await requestRaw(`${proxy.baseUrl}/__app_preview_bridge.js`);
    expect(bridgeResp.status).toBe(200);
    expect(bridgeResp.headers['content-type']).toContain('javascript');
    const bridgeCode = bridgeResp.body.toString('utf8');

    const postedMessages: BridgePostedMessage[] = [];
    const listeners = new Map<string, Array<(event: FakeBridgeEvent) => void>>();
    const addListener = (type: string, fn: (event: FakeBridgeEvent) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    };
    const outlineStyle: Record<string, string> = {};
    const fakeOutline = {
      id: '',
      isConnected: true,
      style: outlineStyle,
      setAttribute: () => {},
      appendChild: () => {},
    };
    const fakeElement: FakeBridgeElement = {
      nodeType: 1,
      id: 'hero-cta',
      tagName: 'BUTTON',
      className: 'btn-primary',
      textContent: 'Launch Studio',
      outerHTML: '<button id="hero-cta" class="btn-primary">Launch Studio</button>',
      parentElement: null,
      closest: () => null,
      getBoundingClientRect: () => ({ x: 10, y: 20, width: 120, height: 40 }),
      getAttribute: () => null,
      __reactFiber$test: {
        type: { name: 'HeroButton' },
        _debugSource: {
          fileName: 'http://127.0.0.1:5173/__app_preview/ws-demo/src/components/HeroButton.tsx',
          lineNumber: 42,
          columnNumber: 7,
        },
      },
    };
    const fakeWindow = {
      location: {
        origin: 'http://127.0.0.1:5173',
        pathname: '/__app_preview/ws-demo/orders',
        search: '?tab=active',
        hash: '#summary',
        assign: () => {},
        reload: () => {},
      },
      parent: {
        postMessage: (msg: BridgePostedMessage) => {
          postedMessages.push(msg);
        },
      },
      addEventListener: addListener,
      getComputedStyle: () => ({
        fontFamily: 'Inter',
        fontSize: '14px',
        fontWeight: '600',
        lineHeight: '20px',
        letterSpacing: '0px',
        textAlign: 'center',
        color: 'rgb(0, 0, 0)',
        backgroundColor: 'rgb(255, 255, 255)',
        borderTopWidth: '1px',
        borderStyle: 'solid',
        borderColor: 'rgb(0, 0, 0)',
        borderRadius: '6px',
        padding: '8px 16px',
        margin: '0px',
        display: 'inline-flex',
        gap: '8px',
        width: '120px',
        height: '40px',
      }),
      CSS: { escape: (v: string) => v },
      requestAnimationFrame: (cb: () => void) => {
        cb();
        return 1;
      },
      setTimeout,
      clearTimeout,
    };
    const fakeHistory = {
      pushState: () => {},
      replaceState: () => {},
    };
    const appRoot = { textContent: '', querySelector: () => null };
    let notifyMutation = () => {};
    const fakeDocument = {
      title: 'Orders',
      getElementById: (id: string) => id === 'root' ? appRoot : null,
      documentElement: { style: { cursor: '' } },
      body: { appendChild: () => {} },
      addEventListener: addListener,
      createElement: () => ({ ...fakeOutline }),
      querySelector: () => null,
    };
    vm.runInNewContext(bridgeCode, {
      window: fakeWindow,
      document: fakeDocument,
      history: fakeHistory,
      CSS: fakeWindow.CSS,
      MutationObserver: class {
        constructor(callback: () => void) { notifyMutation = callback; }
        observe() {}
      },
    });

    const readyEvents = () => postedMessages.filter((m) => m.type === 'preview-ready');
    notifyMutation();
    expect(readyEvents()).toHaveLength(0);
    appRoot.textContent = 'Order history';
    notifyMutation();
    notifyMutation();
    expect(readyEvents()).toHaveLength(1);

    expect(postedMessages.some((m) => m.source === 'oc-app-preview' && m.type === 'route-changed')).toBe(true);
    fakeWindow.location.pathname = '/__app_preview/ws-demo/settings';
    fakeHistory.pushState();
    expect(postedMessages.at(-1)).toMatchObject({
      source: 'oc-app-preview',
      type: 'route-changed',
      payload: { pathname: '/settings' },
    });

    const clickHandler = listeners.get('click')?.[0];
    expect(clickHandler).toBeTypeOf('function');
    clickHandler?.({
      metaKey: true,
      ctrlKey: false,
      target: fakeElement,
      composedPath: () => [fakeElement],
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    const pickEvent = postedMessages.find((m) => m.type === 'element-picked');
    expect(pickEvent?.payload).toMatchObject({
      selector: '#hero-cta',
      fileLine: 'src/components/HeroButton.tsx:42',
    });

    const errorHandler = listeners.get('error')?.[0];
    errorHandler?.({ message: 'TypeError: broken', filename: 'app.tsx', lineno: 9, colno: 2 });
    expect(postedMessages.find((m) => m.type === 'runtime-error')?.payload).toMatchObject({
      kind: 'error',
      message: 'TypeError: broken',
    });

    const htmlResp = await requestRaw(`${proxy.baseUrl}/__app_preview/ws-demo/`, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'accept-encoding': 'gzip, br',
      },
    });
    expect(htmlResp.status).toBe(200);
    expect(lastHtmlAcceptEncoding).toBe('identity');
    expect(htmlResp.headers['x-frame-options']).toBeUndefined();
    expect(htmlResp.headers['content-security-policy']).toBe("default-src 'self'; script-src 'self'");
    const htmlBody = htmlResp.body.toString('utf8');
    expect(htmlBody).toContain('<script src="/__app_preview_bridge.js"');
    expect(htmlBody.indexOf('<script src="/__app_preview_bridge.js"')).toBeLessThan(htmlBody.indexOf('</head>'));

    const bodyOnlyResp = await requestRaw(`${proxy.baseUrl}/__app_preview/ws-demo/body-only`);
    expect(bodyOnlyResp.status).toBe(200);
    expect(bodyOnlyResp.body.toString('utf8')).toContain('<script src="/__app_preview_bridge.js"></script></body>');

    const gzipAssetResp = await requestRaw(`${proxy.baseUrl}/__app_preview/ws-demo/app.js`, {
      headers: {
        accept: '*/*',
        'accept-encoding': 'gzip, deflate',
      },
    });
    expect(gzipAssetResp.status).toBe(200);
    expect(lastAssetAcceptEncoding).toBe('gzip, deflate');
    expect(gzipAssetResp.headers['content-encoding']).toBe('gzip');
    expect(gzipAssetResp.body.equals(gzipJsBytes)).toBe(true);

    const plainAssetResp = await requestRaw(`${proxy.baseUrl}/__app_preview/ws-demo/plain.js`);
    expect(plainAssetResp.status).toBe(200);
    expect(plainAssetResp.body.equals(jsBytes)).toBe(true);
    expect(plainAssetResp.body.toString('utf8')).not.toContain('/__app_preview_bridge.js');

    const pngResp = await requestRaw(`${proxy.baseUrl}/__app_preview/ws-demo/logo.png`);
    expect(pngResp.status).toBe(200);
    expect(pngResp.body.equals(pngBytes)).toBe(true);

    const notModifiedResp = await requestRaw(`${proxy.baseUrl}/__app_preview/ws-demo/not-modified`);
    expect(notModifiedResp.status).toBe(304);
    expect(notModifiedResp.body.length).toBe(0);

    const missingResp = await requestRaw(`${proxy.baseUrl}/__app_preview/ws-demo/missing`);
    expect(missingResp.status).toBe(404);
    expect(missingResp.body.toString('utf8')).toBe('<html><head></head><body>Not Found</body></html>');

    const wsEcho = await new Promise<{ text: string; binary: Buffer; protocol: string }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${proxy.port}/__app_preview/ws-demo/?token=hmr`, ['vite-hmr']);
      const received: WsEchoState = {};
      ws.on('error', reject);
      ws.on('open', () => {
        ws.send('{"type":"ping"}');
        ws.send(Buffer.from([1, 2, 3, 4]));
      });
      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          received.binary = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
        } else {
          received.text = data.toString();
        }
        if (received.text !== undefined && received.binary !== undefined) {
          const proto = ws.protocol;
          ws.close();
          resolve({ text: received.text, binary: received.binary, protocol: proto });
        }
      });
    });

    expect(wsSeenPath).toBe('/?token=hmr');
    expect(wsSeenProtocol).toBe('vite-hmr');
    expect(wsEcho.protocol).toBe('vite-hmr');
    expect(wsEcho.text).toBe('{"type":"ping"}');
    expect(wsEcho.binary.equals(Buffer.from([1, 2, 3, 4]))).toBe(true);
  });

  it('test_global_chat_guard_flags_alembic_and_orm_mutations', async () => {
    const allowed = evaluateGlobalChatEditGuard({
      paths: [
        'frontend/src/components/Hero.tsx',
        'frontend/src/styles/tokens.css',
        'frontend/src/routes/About.tsx',
        'DESIGN.md',
      ],
      mode: 'global-chat',
    });
    expect(allowed.allowed).toBe(true);
    expect(allowed.blockedPaths).toEqual([]);

    const blocked = evaluateGlobalChatEditGuard({
      paths: [
        'frontend/src/components/Hero.tsx',
        'alembic/versions/0002_add_orders.py',
        'backend/app/models.py',
        'app/routers/orders.py',
        'openapi.json',
      ],
      mode: 'global-chat',
      prompt: 'Add order status column and API endpoint',
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('schema_or_route_change');
    expect(blocked.blockedPaths).toEqual([
      'alembic/versions/0002_add_orders.py',
      'backend/app/models.py',
      'app/routers/orders.py',
      'openapi.json',
    ]);
    expect(blocked.suggestedSliceTitle).toBeTruthy();

    const allowedInSlice = evaluateGlobalChatEditGuard({
      paths: ['alembic/versions/0002_add_orders.py', 'backend/app/models.py'],
      mode: 'requirement',
    });
    expect(allowedInSlice.allowed).toBe(true);

    const monorepoBackendBlocked = evaluateGlobalChatEditGuard({
      paths: [
        'packages/backend/routes/orders.ts',
        'apps/api/controllers/checkout.mjs',
        'frontend/src/api/client.ts',
      ],
      mode: 'global-chat',
    });
    expect(monorepoBackendBlocked.allowed).toBe(false);
    expect(monorepoBackendBlocked.blockedPaths).toEqual([
      'packages/backend/routes/orders.ts',
      'apps/api/controllers/checkout.mjs',
    ]);

    const app = express();
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, {
      express,
      fdaDaemon: createFdaDaemonManager({
        fdaBin: process.execPath,
        fdaArgsPrefix: ['-e', 'process.exit(0)'],
      }),
    });
    cleanups.push(async () => {
      await studio.dispose();
    });
    const running = await listenLoopback(httpServer);
    cleanups.push(running.close);

    const badPayload = await requestRaw(`${running.baseUrl}/api/app-studio/guard-global-edit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'global-chat' }),
    });
    expect(badPayload.status).toBe(400);

    const resp = await requestRaw(`${running.baseUrl}/api/app-studio/guard-global-edit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        paths: ['backend/models.py', 'frontend/src/App.tsx'],
        mode: 'global-chat',
      }),
    });
    expect(resp.status).toBe(200);
    const json = guardResponseSchema.parse(JSON.parse(resp.body.toString('utf8')));
    expect(json.allowed).toBe(false);
    expect(json.reason).toBe('schema_or_route_change');
    expect(json.blockedPaths).toEqual(['backend/models.py']);
    expect(json.suggestedSliceTitle).toBeTruthy();
  });

  it('enforces tunnel session/hub bearer and relay client auth on /__app_preview HTTP and WS upgrades', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-app-studio-auth-'));
    cleanups.push(async () => fs.rmSync(tempDir, { recursive: true, force: true }));

    const seenUpstreamCookies: Array<string | undefined> = [];
    const upstreamServer = http.createServer((req, res) => {
      seenUpstreamCookies.push(req.headers.cookie);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<html><head></head><body>ok</body></html>');
    });
    const wss = new WebSocketServer({ noServer: true });
    wss.on('connection', (socket) => {
      socket.on('message', (data, isBinary) => {
        socket.send(data, { binary: isBinary });
      });
    });
    upstreamServer.on('upgrade', (req, socket, head) => {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    });
    const upstream = await listenLoopback(upstreamServer);
    cleanups.push(async () => {
      wss.close();
      await upstream.close();
    });

    const remoteClients = createRemoteClientAuthRuntime({
      fsPromises: fs.promises,
      path,
      crypto,
      storePath: path.join(tempDir, 'clients.json'),
    });
    const hubClient = await remoteClients.createClient({
      label: 'hub',
      clientKind: 'hub',
      authMethod: 'pairing',
      dedupeKey: 'hub:hub-server-123456',
    });
    const relayClient = await remoteClients.createClient({
      label: 'relay-client',
      clientKind: 'mobile',
      authMethod: 'pairing',
      usesRelay: true,
    });

    const tunnelOrigin = 'https://preview.example.test';
    const tunnelAuthController = createTunnelAuth({
      authenticateHubBearer: hubBearerCheck((token, req) => remoteClients.authenticateBearerToken(token, req)),
      subscribeClientRevoked: remoteClients.subscribeRevoked,
    });
    tunnelAuthController.setActiveTunnel({
      tunnelId: 'tun_preview_1',
      publicUrl: tunnelOrigin,
      mode: 'managed-remote',
    });
    const bootstrap = tunnelAuthController.issueBootstrapToken({ ttlMs: 60_000 });

    const { isRequestOriginAllowed, rejectWebSocketUpgrade } = createRequestSecurityRuntime({
      readSettingsFromDiskMigrated: async () => ({ publicOrigin: tunnelOrigin }),
    });

    const connectWsAndCheck = (
      port: number,
      headers: Record<string, string>,
    ): Promise<{ ok: true; echo: string } | { ok: false; status: number }> =>
      new Promise((resolve) => {
        let settled = false;
        const ws = new WebSocket(`ws://127.0.0.1:${port}/__app_preview/ws-auth/`, ['vite-hmr'], { headers });
        ws.on('unexpected-response', (_req, res) => {
          if (settled) return;
          settled = true;
          res.resume();
          resolve({ ok: false, status: res.statusCode ?? 0 });
        });
        ws.on('open', () => {
          ws.send('hmr-ping');
        });
        ws.on('message', (data) => {
          if (settled) return;
          settled = true;
          const text = data.toString();
          ws.close();
          resolve({ ok: true, echo: text });
        });
        ws.on('error', () => {
          if (settled) return;
          settled = true;
          resolve({ ok: false, status: 0 });
        });
      });

    const startAuthProxyServer = async (password: string | null) => {
      const uiAuthController = createUiAuth({
        password,
        clientAuthController: remoteClients,
        readSettingsFromDiskMigrated: async () => ({}),
      });
      cleanups.push(async () => uiAuthController.dispose());

      const monorepoBackendBlocked = evaluateGlobalChatEditGuard({
      paths: [
        'packages/backend/routes/orders.ts',
        'apps/api/controllers/checkout.mjs',
        'frontend/src/api/client.ts',
      ],
      mode: 'global-chat',
    });
    expect(monorepoBackendBlocked.allowed).toBe(false);
    expect(monorepoBackendBlocked.blockedPaths).toEqual([
      'packages/backend/routes/orders.ts',
      'apps/api/controllers/checkout.mjs',
    ]);

    const app = express();
      app.use((req, _res, next) => {
        consumeRelayProof(req);
        next();
      });
      app.get('/__test-tunnel-exchange', (req, res) => {
        const token = isString(req.query?.t) ? req.query.t : '';
        const outcome = tunnelAuthController.exchangeBootstrapToken({
          req,
          res,
          token,
          sessionTtlMs: 60_000,
        });
        res.json(outcome);
      });

      const httpServer = http.createServer(app);
      httpServer.prependListener('upgrade', (req) => consumeRelayProof(req));

      const previewTargets = createPreviewTargetRegistry();
      previewTargets.register('ws-auth', { host: '127.0.0.1', port: upstream.port });
      const studio = registerAppStudioRoutes(app, httpServer, {
        express,
        previewTargets,
        uiAuthController,
        tunnelAuthController,
        isRequestOriginAllowed,
        rejectWebSocketUpgrade,
        fdaDaemon: createFdaDaemonManager({
          fdaBin: process.execPath,
          fdaArgsPrefix: ['-e', 'process.exit(0)'],
        }),
      });
      cleanups.push(async () => studio.dispose());

      const running = await listenLoopback(httpServer);
      cleanups.push(running.close);
      return running;
    };

    const passwordlessProxy = await startAuthProxyServer(null);
    const exchangeResp = await requestRaw(
      `${passwordlessProxy.baseUrl}/__test-tunnel-exchange?t=${encodeURIComponent(bootstrap.token)}`,
      { headers: { host: 'preview.example.test', 'x-forwarded-proto': 'https' } },
    );
    expect(exchangeResp.status).toBe(200);
    const rawSetCookie = exchangeResp.headers['set-cookie'];
    const cookieHeader = Array.isArray(rawSetCookie) ? (rawSetCookie[0] ?? '') : (rawSetCookie ?? '');
    const tunnelCookie = cookieHeader.split(';', 1)[0] ?? '';
    expect(tunnelCookie).toContain('oc_tunnel_session=');

    const unauthTunnelHttp = await requestRaw(`${passwordlessProxy.baseUrl}/__app_preview/ws-auth/`, {
      headers: { host: 'preview.example.test' },
    });
    expect(unauthTunnelHttp.status).toBe(401);

    const cookieTunnelHttp = await requestRaw(`${passwordlessProxy.baseUrl}/__app_preview/ws-auth/`, {
      headers: {
        host: 'preview.example.test',
        cookie: `${tunnelCookie}; oc_ui_session_3000=ui-secret; app_session=keep-me`,
      },
    });
    expect(cookieTunnelHttp.status).toBe(200);
    expect(seenUpstreamCookies.at(-1)).toBe('app_session=keep-me');

    const hubTunnelHttp = await requestRaw(`${passwordlessProxy.baseUrl}/__app_preview/ws-auth/`, {
      headers: { host: 'preview.example.test', authorization: `Bearer ${hubClient.token}` },
    });
    expect(hubTunnelHttp.status).toBe(200);

    const unauthTunnelWs = await connectWsAndCheck(passwordlessProxy.port, {
      host: 'preview.example.test',
      origin: tunnelOrigin,
    });
    expect(unauthTunnelWs).toEqual({ ok: false, status: 401 });

    const cookieTunnelWs = await connectWsAndCheck(passwordlessProxy.port, {
      host: 'preview.example.test',
      origin: tunnelOrigin,
      cookie: tunnelCookie,
    });
    expect(cookieTunnelWs).toEqual({ ok: true, echo: 'hmr-ping' });

    const hubTunnelWs = await connectWsAndCheck(passwordlessProxy.port, {
      host: 'preview.example.test',
      origin: tunnelOrigin,
      authorization: `Bearer ${hubClient.token}`,
    });
    expect(hubTunnelWs).toEqual({ ok: true, echo: 'hmr-ping' });

    const unauthRelayHttp = await requestRaw(`${passwordlessProxy.baseUrl}/__app_preview/ws-auth/`, {
      headers: { ...relayProofHeaders() },
    });
    expect(unauthRelayHttp.status).toBe(401);

    const authRelayHttp = await requestRaw(`${passwordlessProxy.baseUrl}/__app_preview/ws-auth/`, {
      headers: { ...relayProofHeaders(), authorization: `Bearer ${relayClient.token}` },
    });
    expect(authRelayHttp.status).toBe(200);

    const unauthRelayWs = await connectWsAndCheck(passwordlessProxy.port, {
      ...relayProofHeaders(),
      origin: passwordlessProxy.baseUrl,
    });
    expect(unauthRelayWs).toEqual({ ok: false, status: 401 });

    const authRelayWs = await connectWsAndCheck(passwordlessProxy.port, {
      ...relayProofHeaders(),
      origin: passwordlessProxy.baseUrl,
      authorization: `Bearer ${relayClient.token}`,
    });
    expect(authRelayWs).toEqual({ ok: true, echo: 'hmr-ping' });

    const localHttp = await requestRaw(`${passwordlessProxy.baseUrl}/__app_preview/ws-auth/`);
    expect(localHttp.status).toBe(200);
    const localWs = await connectWsAndCheck(passwordlessProxy.port, {
      origin: passwordlessProxy.baseUrl,
    });
    expect(localWs).toEqual({ ok: true, echo: 'hmr-ping' });

    const passwordProxy = await startAuthProxyServer('studio-pass');
    const pwTunnelHttp = await requestRaw(`${passwordProxy.baseUrl}/__app_preview/ws-auth/`, {
      headers: { host: 'preview.example.test', cookie: tunnelCookie },
    });
    expect(pwTunnelHttp.status).toBe(200);

    const pwTunnelWs = await connectWsAndCheck(passwordProxy.port, {
      host: 'preview.example.test',
      origin: tunnelOrigin,
      cookie: tunnelCookie,
    });
    expect(pwTunnelWs).toEqual({ ok: true, echo: 'hmr-ping' });

    const pwTunnelNoCookieWs = await connectWsAndCheck(passwordProxy.port, {
      host: 'preview.example.test',
      origin: tunnelOrigin,
    });
    expect(pwTunnelNoCookieWs).toEqual({ ok: false, status: 401 });
  });

  it('uses https.request for https preview targets and releases auth when upgrade socket is destroyed mid-flight', async () => {
    let sawTlsClientHello = false;
    let firstUpstreamByte: number | undefined;
    const tlsProbeServer = net.createServer((socket) => {
      socket.once('data', (chunk) => {
        firstUpstreamByte = chunk[0];
        if (chunk[0] === 0x16) {
          sawTlsClientHello = true;
        }
        socket.destroy();
      });
    });
    const tlsProbe = await new Promise<{ port: number; close: () => Promise<void> }>((resolve, reject) => {
      tlsProbeServer.once('error', reject);
      tlsProbeServer.listen(0, '127.0.0.1', () => {
        const addr = tlsProbeServer.address();
        if (!addr || isString(addr)) {
          reject(new Error('Expected TCP address'));
          return;
        }
        resolve({
          port: addr.port,
          close: () => new Promise((done) => tlsProbeServer.close(() => done())),
        });
      });
    });
    cleanups.push(tlsProbe.close);

    const previewTargets = createPreviewTargetRegistry();
    previewTargets.register('https-ws', {
      host: '127.0.0.1',
      port: tlsProbe.port,
      protocol: 'https',
    });

    const app = express();
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, {
      express,
      previewTargets,
      fdaDaemon: createFdaDaemonManager({
        fdaBin: process.execPath,
        fdaArgsPrefix: ['-e', 'process.exit(0)'],
      }),
    });
    cleanups.push(async () => studio.dispose());
    const proxyRunning = await listenLoopback(httpServer);
    cleanups.push(proxyRunning.close);

    const httpsResp = await requestRaw(`${proxyRunning.baseUrl}/__app_preview/https-ws/api/health`);
    expect(httpsResp.status).toBe(502);
    expect(firstUpstreamByte).toBe(0x16);
    expect(sawTlsClientHello).toBe(true);

    const runDestroyedUpgradeCase = async (destroyDuring: 'auth' | 'resolve') => {
      let releaseCount = 0;
      let resolveTargetCount = 0;
      let releaseResolve: (() => void) | null = null;
      const released = new Promise<void>((resolve) => {
        releaseResolve = resolve;
      });
      let authSocket: net.Socket | null = null;
      let serverSocketRef: import('node:stream').Duplex | null = null;
      let markAuthEntered: (() => void) | null = null;
      const authEntered = new Promise<void>((resolve) => {
        markAuthEntered = resolve;
      });

      const directProxy = createPreviewProxy({
        previewTargets: createPreviewTargetRegistry(),
        authorizePreviewUpgrade: async () => {
          markAuthEntered?.();
          if (destroyDuring === 'auth') {
            serverSocketRef?.destroy();
          }
          return {
            ok: true,
            release: () => {
              releaseCount += 1;
              releaseResolve?.();
            },
            bind: () => {
              if (destroyDuring === 'auth') {
                throw new Error('bind should not run on already-destroyed socket');
              }
              return true;
            },
          };
        },
        resolvePreviewTarget: async () => {
          resolveTargetCount += 1;
          if (destroyDuring === 'resolve') {
            serverSocketRef?.destroy();
          }
          return { host: '127.0.0.1', port: 5173 };
        },
      });

      const rawHttpServer = http.createServer();
      rawHttpServer.on('upgrade', (req, socket, head) => {
        serverSocketRef = socket;
        if (destroyDuring === 'resolve') {
          socket.once('close', () => {
            releaseCount += 1;
            releaseResolve?.();
          });
        }
        directProxy.handleUpgrade(req, socket, head);
      });
      const srv = await listenLoopback(rawHttpServer);
      cleanups.push(srv.close);

      authSocket = net.connect({ host: '127.0.0.1', port: srv.port });
      await new Promise<void>((resolve, reject) => {
        authSocket?.once('connect', () => resolve());
        authSocket?.once('error', reject);
      });
      authSocket.write(
        'GET /__app_preview/ws-dead/ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
      );
      await authEntered;
      await released;
      authSocket.destroy();
      return { releaseCount, resolveTargetCount };
    };

    const authCase = await runDestroyedUpgradeCase('auth');
    expect(authCase.releaseCount).toBe(1);
    expect(authCase.resolveTargetCount).toBe(0);

    const resolveCase = await runDestroyedUpgradeCase('resolve');
    expect(resolveCase.releaseCount).toBeGreaterThanOrEqual(1);
    expect(resolveCase.resolveTargetCount).toBe(1);
  });

  it('resolves fixed default preview targets from env while rejecting non-loopback hosts', () => {
    expect(resolveDefaultPreviewTargetFromEnv({})).toBeNull();
    expect(resolveDefaultPreviewTargetFromEnv({ OPENCHAMBER_PREVIEW_TARGET_PORT: '4173' })).toEqual({
      host: '127.0.0.1',
      port: 4173,
      protocol: 'http',
    });
    expect(
      resolveDefaultPreviewTargetFromEnv({
        OPENCHAMBER_PREVIEW_TARGET_URL: 'https://localhost:8443/ignored',
      }),
    ).toEqual({
      host: 'localhost',
      port: 8443,
      protocol: 'https',
    });
    expect(
      resolveDefaultPreviewTargetFromEnv({
        OPENCHAMBER_PREVIEW_TARGET_URL: 'http://10.0.0.5:5173',
      }),
    ).toBeNull();
    expect(
      resolveDefaultPreviewTargetFromEnv({
        OPENCHAMBER_PREVIEW_TARGET_HOST: 'example.com',
        OPENCHAMBER_PREVIEW_TARGET_PORT: '5173',
      }),
    ).toBeNull();
    expect(
      resolveDefaultPreviewTargetFromEnv({
        OPENCHAMBER_PREVIEW_TARGET_PORT: '99999',
      }),
    ).toBeNull();
  });

  it('proxies unregistered workspaces to defaultPreviewTarget, exposes defaultTarget, and serves auto-retrying 502 HTML for document navigations', async () => {
    const defaultUpstream = await listenLoopback(
      http.createServer((_req, res) => {
        res.statusCode = 200;
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end('<html><head></head><body><h1>Default Container Preview</h1></body></html>');
      }),
    );
    cleanups.push(defaultUpstream.close);

    const overrideUpstream = await listenLoopback(
      http.createServer((_req, res) => {
        res.statusCode = 200;
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.end('<html><head></head><body><h1>Override Preview</h1></body></html>');
      }),
    );
    cleanups.push(overrideUpstream.close);

    // Reserve and immediately close a loopback port so it refuses connections for the 502 test.
    const deadServer = await listenLoopback(http.createServer());
    const deadPort = deadServer.port;
    await deadServer.close();

    const app = express();
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, {
      express,
      defaultPreviewTarget: { host: '127.0.0.1', port: defaultUpstream.port, protocol: 'http' },
      logger: { warn: () => undefined, error: () => undefined },
    });
    const proxy = await listenLoopback(httpServer);
    cleanups.push(async () => {
      await studio.dispose();
      await proxy.close();
    });

    const targetListRes = await requestRaw(`${proxy.baseUrl}/api/app-studio/preview/targets`);
    expect(targetListRes.status).toBe(200);
    const parsedTargetList = z
      .object({
        targets: z.array(z.unknown()),
        defaultTarget: z.object({ host: z.string(), port: z.number(), protocol: z.string() }).nullable(),
      })
      .parse(JSON.parse(targetListRes.body.toString('utf8')));
    expect(parsedTargetList.targets).toEqual([]);
    expect(parsedTargetList.defaultTarget).toEqual({
      host: '127.0.0.1',
      port: defaultUpstream.port,
      protocol: 'http',
    });

    const defaultResp = await requestRaw(`${proxy.baseUrl}/__app_preview/any-session-workspace/`, {
      headers: { accept: 'text/html', 'sec-fetch-dest': 'iframe' },
    });
    expect(defaultResp.status).toBe(200);
    expect(defaultResp.body.toString('utf8')).toContain('Default Container Preview');
    expect(defaultResp.body.toString('utf8')).toContain('/__app_preview_bridge.js');

    // Explicit per-workspace registration overrides defaultPreviewTarget.
    const registerOverride = await requestRaw(`${proxy.baseUrl}/api/app-studio/preview/targets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workspaceKey: 'any-session-workspace',
        host: '127.0.0.1',
        port: overrideUpstream.port,
      }),
    });
    expect(registerOverride.status).toBe(200);

    const overrideResp = await requestRaw(`${proxy.baseUrl}/__app_preview/any-session-workspace/`);
    expect(overrideResp.status).toBe(200);
    expect(overrideResp.body.toString('utf8')).toContain('Override Preview');

    // Pointing a workspace at an unreachable port serves auto-retry HTML for document navigations
    // and JSON for non-document probes, both tagged with X-OpenChamber-Preview-Status.
    await requestRaw(`${proxy.baseUrl}/api/app-studio/preview/targets`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workspaceKey: 'starting-ws',
        host: '127.0.0.1',
        port: deadPort,
      }),
    });

    const doc502 = await requestRaw(`${proxy.baseUrl}/__app_preview/starting-ws/`, {
      headers: { accept: 'text/html', 'sec-fetch-dest': 'iframe' },
    });
    expect(doc502.status).toBe(502);
    expect(doc502.headers['content-type']).toContain('text/html');
    expect(doc502.headers['x-openchamber-preview-status']).toBe('upstream-unreachable');
    expect(doc502.headers['cache-control']).toBe('no-store');
    expect(doc502.body.toString('utf8')).toContain('data-preview-upstream-unavailable="true"');
    expect(doc502.body.toString('utf8')).toContain(`:${deadPort}`);

    const probe502 = await requestRaw(`${proxy.baseUrl}/__app_preview/starting-ws/`, {
      headers: { accept: 'application/json' },
    });
    expect(probe502.status).toBe(502);
    expect(probe502.headers['content-type']).toContain('application/json');
    expect(probe502.headers['x-openchamber-preview-status']).toBe('upstream-unreachable');
    expect(JSON.parse(probe502.body.toString('utf8'))).toMatchObject({
      ok: false,
      code: 'preview_upstream_error',
    });
  });

  it('preview bridge script handles theme colorMode and live element preview edit/reset cleanly', async () => {
    const { PREVIEW_BRIDGE_SCRIPT } = await import('./preview-bridge-client.js');
    // Verify the composed bridge script compiles as valid JavaScript without syntax errors.
    expect(() => new vm.Script(PREVIEW_BRIDGE_SCRIPT)).not.toThrow();
    expect(PREVIEW_BRIDGE_SCRIPT).toContain('select-element-by-selector');
    expect(PREVIEW_BRIDGE_SCRIPT).toContain('apply-element-preview-edit');
    expect(PREVIEW_BRIDGE_SCRIPT).toContain('reset-all-preview-edits');
    expect(PREVIEW_BRIDGE_SCRIPT).toContain('element-text-edited');
  });

  it('preview bridge script emits sanitized http-request metadata on fetch calls', async () => {
    const { PREVIEW_BRIDGE_SCRIPT } = await import('./preview-bridge-client.js');
    const postedMessages: BridgePostedMessage[] = [];
    const listeners = new Map<string, Array<(event: FakeBridgeEvent & { reason?: unknown }) => void>>();
    const addListener = (type: string, fn: (event: FakeBridgeEvent & { reason?: unknown }) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    };
    const nullProtoErr: object = Object.create(null);
    const throwingMsgErr: object = Object.defineProperty({}, 'message', {
      get() {
        throw new Error('broken message getter');
      },
    });
    const fetchImpl = async (
      input: string,
      _init?: { method?: string; headers?: { Authorization?: string; Cookie?: string }; body?: string },
    ) => {
      if (input.includes('/api/v1/fail-null-proto')) {
        throw nullProtoErr;
      }
      if (input.includes('/api/v1/fail-throwing-msg')) {
        throw throwingMsgErr;
      }
      if (input.includes('/api/v1/fail')) {
        throw new Error('Network down');
      }
      if (input.startsWith('https://api.example.com/')) {
        return { status: 502, ok: false };
      }
      return { status: 200, ok: true };
    };
    const fakeWindow = {
      location: {
        origin: 'http://127.0.0.1:5173',
        pathname: '/__app_preview/ws1/orders',
        search: '?tab=active',
        hash: '#summary',
        assign: () => {},
        reload: () => {},
      },
      parent: {
        postMessage: (msg: BridgePostedMessage) => {
          postedMessages.push(msg);
        },
      },
      fetch: fetchImpl,
      addEventListener: addListener,
      setTimeout,
      clearTimeout,
    };
    const fakeDocument = {
      title: 'Orders',
      getElementById: () => null,
      documentElement: { style: { cursor: '' } },
      body: { appendChild: () => {}, querySelector: () => null },
      addEventListener: addListener,
      querySelector: () => null,
    };
    vm.runInNewContext(PREVIEW_BRIDGE_SCRIPT, {
      window: fakeWindow,
      document: fakeDocument,
      history: { pushState: () => {}, replaceState: () => {} },
      URL,
      URLSearchParams,
    });

    await fakeWindow.fetch('/__app_preview/ws1/api/v1/items?page=2&token=raw-secret-tok', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer hdr-secret',
        Cookie: 'sid=cookie-secret',
      },
      body: '{"secret":"body-val"}',
    });
    await fakeWindow.fetch('/@vite/client');
    await fakeWindow.fetch('/__vite_ping');
    await fakeWindow.fetch('/__app_preview/ws1/@react-refresh');
    await fakeWindow.fetch('https://api.example.com/v2/users?api_key=ext-secret&sort=asc');
    await expect(
      fakeWindow.fetch('/__app_preview/ws1/api/v1/fail?access_token=tok2'),
    ).rejects.toThrow('Network down');
    await fakeWindow.fetch(
      '/__app_preview/ws1/api/v1/camel?page=3&accessToken=camel-tok&refreshToken=rtok&idToken=itok&clientSecret=csec&sessionId=sid1&authToken=atok&privateKey=pkey&user_sid=usid&req_sig=rsig&userId=42',
    );
    let caughtNullProtoMatch = false;
    try {
      await fakeWindow.fetch('/__app_preview/ws1/api/v1/fail-null-proto');
    } catch (caught) {
      caughtNullProtoMatch = caught === nullProtoErr;
    }
    expect(caughtNullProtoMatch).toBe(true);

    let caughtThrowingMsgMatch = false;
    try {
      await fakeWindow.fetch('/__app_preview/ws1/api/v1/fail-throwing-msg');
    } catch (caught) {
      caughtThrowingMsgMatch = caught === throwingMsgErr;
    }
    expect(caughtThrowingMsgMatch).toBe(true);

    const httpRequests = postedMessages.filter((m) => m.type === 'http-request');
    expect(httpRequests).toHaveLength(6);

    expect(httpRequests[0]?.payload).toMatchObject({
      method: 'POST',
      url: '/api/v1/items?page=2&token=[redacted]',
      pathname: '/api/v1/items',
      sameOrigin: true,
      status: 200,
      ok: true,
      route: '/orders?tab=active#summary',
    });
    expect(httpRequests[0]?.payload.durationMs).toBeGreaterThanOrEqual(0);
    expect(httpRequests[0]?.payload.timestamp).toBeGreaterThan(0);

    const serializedHttp = JSON.stringify(httpRequests);
    expect(serializedHttp).not.toContain('raw-secret-tok');
    expect(serializedHttp).not.toContain('hdr-secret');
    expect(serializedHttp).not.toContain('cookie-secret');
    expect(serializedHttp).not.toContain('body-val');
    expect(serializedHttp).not.toContain('ext-secret');
    expect(serializedHttp).not.toContain('tok2');
    expect(serializedHttp).not.toContain('camel-tok');
    expect(serializedHttp).not.toContain('rtok');
    expect(serializedHttp).not.toContain('itok');
    expect(serializedHttp).not.toContain('csec');
    expect(serializedHttp).not.toContain('sid1');
    expect(serializedHttp).not.toContain('atok');
    expect(serializedHttp).not.toContain('pkey');
    expect(serializedHttp).not.toContain('usid');
    expect(serializedHttp).not.toContain('rsig');
    expect(Object.keys(httpRequests[0]?.payload ?? {})).not.toContain('headers');
    expect(Object.keys(httpRequests[0]?.payload ?? {})).not.toContain('body');

    expect(httpRequests[1]?.payload).toMatchObject({
      method: 'GET',
      url: 'https://api.example.com/v2/users?api_key=[redacted]&sort=asc',
      pathname: '/v2/users',
      sameOrigin: false,
      status: 502,
      ok: false,
      route: '/orders?tab=active#summary',
    });

    expect(httpRequests[2]?.payload).toMatchObject({
      method: 'GET',
      url: '/api/v1/fail?access_token=[redacted]',
      pathname: '/api/v1/fail',
      sameOrigin: true,
      status: 0,
      ok: false,
      route: '/orders?tab=active#summary',
      error: 'Network down',
    });

    expect(httpRequests[3]?.payload).toMatchObject({
      method: 'GET',
      url: '/api/v1/camel?page=3&accessToken=[redacted]&refreshToken=[redacted]&idToken=[redacted]&clientSecret=[redacted]&sessionId=[redacted]&authToken=[redacted]&privateKey=[redacted]&user_sid=[redacted]&req_sig=[redacted]&userId=42',
      pathname: '/api/v1/camel',
      sameOrigin: true,
      status: 200,
      ok: true,
    });

    expect(httpRequests[4]?.payload).toMatchObject({
      pathname: '/api/v1/fail-null-proto',
      status: 0,
      ok: false,
      error: 'Network request failed',
    });

    expect(httpRequests[5]?.payload).toMatchObject({
      pathname: '/api/v1/fail-throwing-msg',
      status: 0,
      ok: false,
      error: 'Network request failed',
    });

    const errorHandler = listeners.get('error')?.[0];
    errorHandler?.({
      message: 'ReferenceError: x is not defined',
      filename: 'src/Orders.tsx',
      lineno: 14,
      colno: 3,
    });
    const rejectionHandler = listeners.get('unhandledrejection')?.[0];
    rejectionHandler?.({ reason: new Error('Async boom') });

    const runtimeErrors = postedMessages.filter((m) => m.type === 'runtime-error');
    expect(runtimeErrors).toHaveLength(3);
    expect(runtimeErrors[0]?.payload).toMatchObject({
      kind: 'http-error',
      status: 502,
      url: 'https://api.example.com/v2/users?api_key=[redacted]&sort=asc',
      route: '/orders?tab=active#summary',
    });
    expect(runtimeErrors[0]?.payload.timestamp).toBeGreaterThan(0);
    expect(runtimeErrors[1]?.payload).toMatchObject({
      kind: 'error',
      message: 'ReferenceError: x is not defined',
      filename: 'src/Orders.tsx',
      lineno: 14,
      colno: 3,
      route: '/orders?tab=active#summary',
    });
    expect(runtimeErrors[1]?.payload.timestamp).toBeGreaterThan(0);
    expect(runtimeErrors[2]?.payload).toMatchObject({
      kind: 'unhandledrejection',
      message: 'Async boom',
      route: '/orders?tab=active#summary',
    });
    expect(runtimeErrors[2]?.payload.timestamp).toBeGreaterThan(0);
  });

  it('GET /api/app-studio/backend-logs handles missing file, ignores path override, filters/redacts safely, and rejects symlinks/directories', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-app-studio-logs-'));
    cleanups.push(async () => fs.rmSync(tempDir, { recursive: true, force: true }));

    const logFilePath = path.join(tempDir, 'fastapi-dev.log');
    const decoyFilePath = path.join(tempDir, 'decoy.log');
    fs.writeFileSync(decoyFilePath, '2026-12-27T01:00:00Z ERROR decoy-secret-should-never-appear\n', 'utf8');

    const startLogsServer = async (targetLogPath: string, withAuth = false) => {
      const app = express();
      const httpServer = http.createServer(app);
      const tunnelAuthController = withAuth
        ? createTunnelAuth({
            authenticateHubBearer: hubBearerCheck(async () => null),
          })
        : null;
      if (tunnelAuthController) {
        tunnelAuthController.setActiveTunnel({
          tunnelId: 'tun_logs_1',
          publicUrl: 'https://logs.example.test',
          mode: 'managed-remote',
        });
      }
      const routeOptions = {
        express,
        backendLogPath: targetLogPath,
        tunnelAuthController,
        fdaDaemon: createFdaDaemonManager({
          fdaBin: process.execPath,
          fdaArgsPrefix: ['-e', 'process.exit(0)'],
        }),
      };
      const studio = registerAppStudioRoutes(app, httpServer, routeOptions);
      cleanups.push(async () => studio.dispose());
      const running = await listenLoopback(httpServer);
      cleanups.push(running.close);
      return running;
    };

    const logsSchema = z.object({
      exists: z.boolean(),
      truncated: z.boolean(),
      totalLines: z.number(),
      entries: z.array(
        z.object({
          id: z.number(),
          raw: z.string(),
          level: z.enum(['error', 'warn', 'info', 'debug']),
          timestamp: z.string().nullable(),
        }),
      ),
    });

    const missingServer = await startLogsServer(logFilePath);
    const missingRes = await requestRaw(`${missingServer.baseUrl}/api/app-studio/backend-logs`);
    expect(missingRes.status).toBe(200);
    expect(logsSchema.parse(JSON.parse(missingRes.body.toString('utf8')))).toEqual({
      exists: false,
      truncated: false,
      totalLines: 0,
      entries: [],
    });

    const logLines = [
      '2026-12-27T01:02:03Z INFO Authorization: Bearer secret-jwt-token-123 status=200',
      '2026-12-27T01:02:04Z WARN Cookie: sid=secret-sid-456; theme=dark status=401',
      '2026-12-27T01:02:05Z ERROR {"authorization": "Bearer json-secret-789", "cookie": "oc_ui_session=json-cookie-000", "status": 500}',
      '2026-12-27T01:02:06Z DEBUG path=/warnings trace complete',
      '2026-12-27T01:02:07Z INFO Authorization: Bearer "quoted-scheme-secret" status=201',
      '2026-12-27T01:02:08Z WARN Authorization: "Bearer truncated-auth-secret',
      '2026-12-27T01:02:09Z WARN Cookie: "sid=truncated-cookie-secret',
      `2026-12-27T01:02:10Z ERROR Authorization: "${'\\'.repeat(200)}`,
    ];
    fs.writeFileSync(logFilePath, `${logLines.join('\n')}\n`, 'utf8');

    const redactionStartedAt = performance.now();
    const allRes = await requestRaw(
      `${missingServer.baseUrl}/api/app-studio/backend-logs?path=${encodeURIComponent(decoyFilePath)}`,
    );
    expect(performance.now() - redactionStartedAt).toBeLessThan(200);
    expect(allRes.status).toBe(200);
    const allParsed = logsSchema.parse(JSON.parse(allRes.body.toString('utf8')));
    expect(allParsed.exists).toBe(true);
    expect(allParsed.truncated).toBe(false);
    expect(allParsed.totalLines).toBe(8);
    expect(allParsed.entries.map((entry) => entry.level)).toEqual([
      'info',
      'warn',
      'error',
      'debug',
      'info',
      'warn',
      'warn',
      'error',
    ]);
    expect(allParsed.entries[0]?.timestamp).toBe('2026-12-27T01:02:03Z');
    expect(allParsed.entries[0]?.raw).toContain('Authorization: [redacted] status=200');
    expect(allParsed.entries[0]?.raw).not.toContain('secret-jwt-token-123');
    expect(allParsed.entries[1]?.raw).toContain('Cookie: [redacted] status=401');
    expect(allParsed.entries[1]?.raw).not.toContain('secret-sid-456');
    expect(allParsed.entries[2]?.raw).toContain('"authorization": "[redacted]"');
    expect(allParsed.entries[2]?.raw).toContain('"cookie": "[redacted]"');
    expect(allParsed.entries[2]?.raw).not.toContain('json-secret-789');
    expect(allParsed.entries[2]?.raw).not.toContain('json-cookie-000');
    expect(allParsed.entries[2]?.raw).toContain('"status": 500');
    expect(allParsed.entries[4]?.raw).toContain('Authorization: "[redacted]" status=201');
    expect(allParsed.entries[4]?.raw).not.toContain('quoted-scheme-secret');
    expect(allParsed.entries[5]?.raw).toContain('Authorization: "[redacted]');
    expect(allParsed.entries[5]?.raw).not.toContain('truncated-auth-secret');
    expect(allParsed.entries[6]?.raw).toContain('Cookie: "[redacted]');
    expect(allParsed.entries[6]?.raw).not.toContain('truncated-cookie-secret');
    expect(allParsed.entries[7]?.raw).toContain('Authorization: "[redacted]');
    expect(allParsed.entries.some((entry) => entry.raw.includes('decoy-secret'))).toBe(false);

    const { redactBackendLogLine } = await import('./backend-logs.js');
    const redosStartedAt = performance.now();
    const redosOutput = redactBackendLogLine(`Authorization: "${'\\'.repeat(200)}`);
    expect(performance.now() - redosStartedAt).toBeLessThan(50);
    expect(redosOutput).toBe('Authorization: "[redacted]');

    const errorOnlyRes = await requestRaw(`${missingServer.baseUrl}/api/app-studio/backend-logs?level=error`);
    expect(errorOnlyRes.status).toBe(200);
    const errorOnly = logsSchema.parse(JSON.parse(errorOnlyRes.body.toString('utf8')));
    expect(errorOnly.entries).toHaveLength(2);
    expect(errorOnly.entries.every((entry) => entry.level === 'error')).toBe(true);

    const secretSearchRes = await requestRaw(
      `${missingServer.baseUrl}/api/app-studio/backend-logs?search=secret-jwt-token-123`,
    );
    expect(secretSearchRes.status).toBe(200);
    expect(logsSchema.parse(JSON.parse(secretSearchRes.body.toString('utf8'))).entries).toHaveLength(0);

    const limitedRes = await requestRaw(`${missingServer.baseUrl}/api/app-studio/backend-logs?limit=2`);
    expect(limitedRes.status).toBe(200);
    const limited = logsSchema.parse(JSON.parse(limitedRes.body.toString('utf8')));
    expect(limited.truncated).toBe(true);
    expect(limited.entries).toHaveLength(2);
    expect(limited.entries[1]?.level).toBe('error');

    const badLimitRes = await requestRaw(`${missingServer.baseUrl}/api/app-studio/backend-logs?limit=501`);
    expect(badLimitRes.status).toBe(400);
    const badLevelRes = await requestRaw(`${missingServer.baseUrl}/api/app-studio/backend-logs?level=trace`);
    expect(badLevelRes.status).toBe(400);

    const largeLogPath = path.join(tempDir, 'large.log');
    const fillerLine = `2026-12-27T01:05:00Z INFO ${'x'.repeat(200)}\n`;
    const repeatCount = Math.ceil((280 * 1024) / fillerLine.length);
    fs.writeFileSync(largeLogPath, `${fillerLine.repeat(repeatCount)}2026-12-27T01:06:00Z ERROR final-tail-marker\n`, 'utf8');
    const largeServer = await startLogsServer(largeLogPath);
    const largeRes = await requestRaw(`${largeServer.baseUrl}/api/app-studio/backend-logs?limit=10`);
    expect(largeRes.status).toBe(200);
    const largeParsed = logsSchema.parse(JSON.parse(largeRes.body.toString('utf8')));
    expect(largeParsed.exists).toBe(true);
    expect(largeParsed.truncated).toBe(true);
    expect(largeParsed.entries.at(-1)?.raw).toContain('final-tail-marker');

    const symlinkPath = path.join(tempDir, 'link.log');
    fs.symlinkSync(logFilePath, symlinkPath);
    const symlinkServer = await startLogsServer(symlinkPath);
    const symlinkRes = await requestRaw(`${symlinkServer.baseUrl}/api/app-studio/backend-logs`);
    expect(symlinkRes.status).toBe(422);
    expect(JSON.parse(symlinkRes.body.toString('utf8'))).toMatchObject({
      ok: false,
      code: 'invalid_log_path',
    });

    const dirServer = await startLogsServer(tempDir);
    const dirRes = await requestRaw(`${dirServer.baseUrl}/api/app-studio/backend-logs`);
    expect(dirRes.status).toBe(422);
    expect(JSON.parse(dirRes.body.toString('utf8'))).toMatchObject({
      ok: false,
      code: 'invalid_log_path',
    });

    const authServer = await startLogsServer(logFilePath, true);
    const unauthLogs = await requestRaw(`${authServer.baseUrl}/api/app-studio/backend-logs`, {
      headers: { host: 'logs.example.test' },
    });
    expect(unauthLogs.status).toBe(401);
  });

  it('POST /api/app-studio/preview/proxy-read forwards appAuthorization safely, blocks redirects, rejects unsafe paths/methods, and enforces auth', async () => {
    let lastMethod = '';
    let lastUrl = '';
    let lastAuth: string | undefined;
    let lastCookie: string | undefined;
    let lastTenant: string | undefined;
    let lastForwardedFor: string | undefined;
    let lastSyncToken: string | undefined;

    const upstreamServer = http.createServer((req, res) => {
      lastMethod = req.method ?? '';
      lastUrl = req.url ?? '';
      lastAuth = isString(req.headers.authorization) ? req.headers.authorization : undefined;
      lastCookie = isString(req.headers.cookie) ? req.headers.cookie : undefined;
      lastTenant = isString(req.headers['x-tenant-id']) ? req.headers['x-tenant-id'] : undefined;
      lastForwardedFor = isString(req.headers['x-forwarded-for']) ? req.headers['x-forwarded-for'] : undefined;
      lastSyncToken = isString(req.headers['x-app-studio-sync-token']) ? req.headers['x-app-studio-sync-token'] : undefined;

      if (req.url === '/api/v1/redirect') {
        res.writeHead(302, {
          location: 'https://evil.example/steal',
          'content-type': 'text/plain',
        });
        res.end('redirecting');
        return;
      }
      if (req.url === '/api/v1/not-modified') {
        res.writeHead(304, {
          etag: '"v1"',
        });
        res.end();
        return;
      }
      if (req.url === '/api/v1/huge') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('a'.repeat(270 * 1024));
        return;
      }
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ items: [{ id: 1, email: 'alice@example.com' }] }));
    });
    const upstream = await listenLoopback(upstreamServer);
    cleanups.push(upstream.close);

    const tunnelOrigin = 'https://proxy-read.example.test';
    const tunnelAuthController = createTunnelAuth({
      authenticateHubBearer: hubBearerCheck(async () => null),
    });
    tunnelAuthController.setActiveTunnel({
      tunnelId: 'tun_read_1',
      publicUrl: tunnelOrigin,
      mode: 'managed-remote',
    });
    const bootstrap = tunnelAuthController.issueBootstrapToken({ ttlMs: 60_000 });

    const previewTargets = createPreviewTargetRegistry();
    previewTargets.register('ws-read', { host: '127.0.0.1', port: upstream.port, protocol: 'http' });

    const app = express();
    app.get('/__test-exchange', (req, res) => {
      const token = isString(req.query?.t) ? req.query.t : '';
      res.json(tunnelAuthController.exchangeBootstrapToken({ req, res, token, sessionTtlMs: 60_000 }));
    });
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, {
      express,
      previewTargets,
      defaultPreviewTarget: { host: '127.0.0.1', port: upstream.port, protocol: 'http' },
      tunnelAuthController,
      fdaDaemon: createFdaDaemonManager({
        fdaBin: process.execPath,
        fdaArgsPrefix: ['-e', 'process.exit(0)'],
      }),
    });
    cleanups.push(async () => studio.dispose());
    const running = await listenLoopback(httpServer);
    cleanups.push(running.close);

    const proxyReadResultSchema = z.object({
      status: z.number(),
      ok: z.boolean(),
      durationMs: z.number(),
      contentType: z.string(),
      bodyText: z.string(),
      redirected: z.boolean(),
      redirectLocation: z.string().nullable(),
    });

    const unauthRes = await requestRaw(`${running.baseUrl}/api/app-studio/preview/proxy-read`, {
      method: 'POST',
      headers: { host: 'proxy-read.example.test', 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceKey: 'ws-read', method: 'GET', path: '/api/v1/users/' }),
    });
    expect(unauthRes.status).toBe(401);

    const unauthMalformedRes = await requestRaw(`${running.baseUrl}/api/app-studio/preview/proxy-read`, {
      method: 'POST',
      headers: { host: 'proxy-read.example.test', 'content-type': 'application/json' },
      body: '{not-valid-json',
    });
    expect(unauthMalformedRes.status).toBe(401);

    const exchangeRes = await requestRaw(
      `${running.baseUrl}/__test-exchange?t=${encodeURIComponent(bootstrap.token)}`,
      { headers: { host: 'proxy-read.example.test', 'x-forwarded-proto': 'https' } },
    );
    const setCookieHeader = exchangeRes.headers['set-cookie'];
    const rawCookie = Array.isArray(setCookieHeader) ? (setCookieHeader[0] ?? '') : (setCookieHeader ?? '');
    const tunnelCookie = rawCookie.split(';', 1)[0] ?? '';

    const getRes = await requestRaw(`${running.baseUrl}/api/app-studio/preview/proxy-read`, {
      method: 'POST',
      headers: {
        host: 'proxy-read.example.test',
        'content-type': 'application/json',
        authorization: 'Bearer host-openchamber-secret',
        cookie: `${tunnelCookie}; oc_ui_session=host-ui-secret`,
      },
      body: JSON.stringify({
        workspaceKey: 'ws-read',
        method: 'GET',
        path: '/api/v1/users/?skip=0&limit=50',
        appAuthorization: 'Bearer app-admin-jwt',
        appHeaders: {
          'X-Tenant-Id': 'tenant-42',
          Cookie: 'evil=1',
          Authorization: 'Bearer override-attempt',
          'X-Forwarded-For': '1.2.3.4',
          'X-App-Studio-Sync-Token': 'sync-leak',
        },
      }),
    });
    expect(getRes.status).toBe(200);
    const getBody = proxyReadResultSchema.parse(JSON.parse(getRes.body.toString('utf8')));
    expect(getBody.status).toBe(200);
    expect(getBody.ok).toBe(true);
    expect(getBody.redirected).toBe(false);
    expect(getBody.redirectLocation).toBeNull();
    expect(getBody.contentType).toContain('application/json');
    expect(JSON.parse(getBody.bodyText)).toEqual({ items: [{ id: 1, email: 'alice@example.com' }] });
    expect(lastMethod).toBe('GET');
    expect(lastUrl).toBe('/api/v1/users/?skip=0&limit=50');
    expect(lastAuth).toBe('Bearer app-admin-jwt');
    expect(lastCookie).toBeUndefined();
    expect(lastTenant).toBe('tenant-42');
    expect(lastForwardedFor).toBeUndefined();
    expect(lastSyncToken).toBeUndefined();

    const noAppAuthRes = await requestRaw(`${running.baseUrl}/api/app-studio/preview/proxy-read`, {
      method: 'POST',
      headers: {
        host: 'proxy-read.example.test',
        'content-type': 'application/json',
        authorization: 'Bearer host-openchamber-secret',
        cookie: `${tunnelCookie}; oc_ui_session=host-ui-secret`,
      },
      body: JSON.stringify({
        workspaceKey: 'fallback-ws',
        method: 'HEAD',
        path: '/api/v1/users/',
      }),
    });
    expect(noAppAuthRes.status).toBe(200);
    const headBody = proxyReadResultSchema.parse(JSON.parse(noAppAuthRes.body.toString('utf8')));
    expect(headBody.status).toBe(200);
    expect(headBody.ok).toBe(true);
    expect(headBody.bodyText).toBe('');
    expect(lastMethod).toBe('HEAD');
    expect(lastAuth).toBeUndefined();
    expect(lastCookie).toBeUndefined();

    const redirectRes = await requestRaw(`${running.baseUrl}/api/app-studio/preview/proxy-read`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workspaceKey: 'ws-read',
        method: 'GET',
        path: '/api/v1/redirect',
      }),
    });
    expect(redirectRes.status).toBe(200);
    const redirectBody = proxyReadResultSchema.parse(JSON.parse(redirectRes.body.toString('utf8')));
    expect(redirectBody).toMatchObject({
      status: 302,
      ok: false,
      redirected: true,
      redirectLocation: 'https://evil.example/steal',
    });

    const notModifiedRes = await requestRaw(`${running.baseUrl}/api/app-studio/preview/proxy-read`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workspaceKey: 'ws-read',
        method: 'GET',
        path: '/api/v1/not-modified',
        appHeaders: { 'If-None-Match': '"v1"' },
      }),
    });
    expect(notModifiedRes.status).toBe(200);
    const notModifiedBody = proxyReadResultSchema.parse(JSON.parse(notModifiedRes.body.toString('utf8')));
    expect(notModifiedBody).toMatchObject({
      status: 304,
      ok: false,
      bodyText: '',
      redirected: false,
      redirectLocation: null,
    });

    const hugeRes = await requestRaw(`${running.baseUrl}/api/app-studio/preview/proxy-read`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        workspaceKey: 'ws-read',
        method: 'GET',
        path: '/api/v1/huge',
      }),
    });
    expect(hugeRes.status).toBe(502);
    expect(JSON.parse(hugeRes.body.toString('utf8'))).toMatchObject({
      ok: false,
      code: 'preview_response_too_large',
    });

    const invalidPayloads = [
      { workspaceKey: 'ws-read', method: 'POST', path: '/api/v1/users/' },
      { workspaceKey: 'ws-read', method: 'GET', path: 'https://evil.example/x' },
      { workspaceKey: 'ws-read', method: 'GET', path: '//evil.example/x' },
      { workspaceKey: 'ws-read', method: 'GET', path: '/\\evil.example/x' },
      { workspaceKey: 'ws-read', method: 'GET', path: '/api/v1/x\r\nX-Inject: 1' },
      { workspaceKey: 'ws-read', method: 'GET', path: '/api/v1/x?next=https://evil.example' },
      { workspaceKey: 'ws-read', method: 'GET', path: '/api/v1/users?q=alice smith' },
      { workspaceKey: 'ws-read', method: 'GET', path: '/api/v1/users?q=张' },
      {
        workspaceKey: 'ws-read',
        method: 'GET',
        path: '/api/v1/users/',
        appAuthorization: 'Bearer token-张',
      },
      {
        workspaceKey: 'ws-read',
        method: 'GET',
        path: '/api/v1/users/',
        appHeaders: { 'X-Tenant-Id': 'tenant-张' },
      },
    ];
    for (const payload of invalidPayloads) {
      const badRes = await requestRaw(`${running.baseUrl}/api/app-studio/preview/proxy-read`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      expect(badRes.status).toBe(400);
      expect(JSON.parse(badRes.body.toString('utf8'))).toMatchObject({
        ok: false,
        code: 'invalid_preview_read_request',
      });
    }

    const noDefaultApp = express();
    const noDefaultServer = http.createServer(noDefaultApp);
    const noDefaultStudio = registerAppStudioRoutes(noDefaultApp, noDefaultServer, {
      express,
      fdaDaemon: createFdaDaemonManager({
        fdaBin: process.execPath,
        fdaArgsPrefix: ['-e', 'process.exit(0)'],
      }),
    });
    cleanups.push(async () => noDefaultStudio.dispose());
    const noDefaultRunning = await listenLoopback(noDefaultServer);
    cleanups.push(noDefaultRunning.close);

    const unknownRes = await requestRaw(`${noDefaultRunning.baseUrl}/api/app-studio/preview/proxy-read`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ workspaceKey: 'missing-ws', method: 'GET', path: '/api/v1/users/' }),
    });
    expect(unknownRes.status).toBe(404);
  });
  it('injects inline draft sandbox bridge into GET /api/fda/studio/prototype HTML while keeping CSP sandbox intact and handles pick + annotation snapshot in opaque origin', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-app-studio-draft-bridge-'));
    cleanups.push(async () => fs.rmSync(tempDir, { recursive: true, force: true }));
    const mockScript = writeMockFdaScript(tempDir);

    const daemon = createFdaDaemonManager({
      fdaBin: process.execPath,
      fdaArgsPrefix: [mockScript],
      startupTimeoutMs: 5_000,
    });
    const app = express();
    const httpServer = http.createServer(app);
    const studio = registerAppStudioRoutes(app, httpServer, {
      express,
      fdaDaemon: daemon,
    });
    cleanups.push(async () => studio.dispose());
    const running = await listenLoopback(httpServer);
    cleanups.push(running.close);

    const protoResp = await requestRaw(`${running.baseUrl}/api/fda/studio/prototype?target_dir=%2Ftmp%2Fproj&slice_id=s1`);
    expect(protoResp.status).toBe(200);
    expect(protoResp.headers['content-security-policy']).toBe('sandbox allow-scripts allow-forms');
    const html = protoResp.body.toString('utf8');
    expect(html).toContain('<script data-draft-sandbox="true">');
    expect(html.indexOf('<script data-draft-sandbox="true">')).toBeLessThan(html.indexOf('</body>'));
    expect(Number(protoResp.headers['content-length'])).toBe(protoResp.body.length);

    const { PREVIEW_BRIDGE_SCRIPT } = await import('./preview-bridge-client.js');
    const posted: Array<{ message: BridgePostedMessage; targetOrigin: string }> = [];
    interface FakeSandboxEvent {
      source?: object;
      origin?: string;
      data?: object;
      detail?: number;
      target?: object;
      composedPath?: () => object[];
      preventDefault?: () => void;
      stopPropagation?: () => void;
    }
    const listeners = new Map<string, Array<(event: FakeSandboxEvent) => void>>();
    const addListener = (type: string, fn: (event: FakeSandboxEvent) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    };
    let assignCalls = 0;
    let storageWrites = 0;
    const parentPeer = {
      postMessage: (msg: BridgePostedMessage, targetOrigin: string) => {
        posted.push({ message: msg, targetOrigin });
      },
    };
    const fakeElStyle: Record<string, string> = {};
    const fakeEl = {
      nodeType: 1,
      id: 'hero-buy',
      tagName: 'BUTTON',
      className: 'cta-btn',
      textContent: '立即下单',
      outerHTML: '<button id="hero-buy" class="cta-btn">立即下单</button>',
      parentElement: null,
      children: [],
      isConnected: true,
      style: fakeElStyle,
      closest: () => null,
      getBoundingClientRect: () => ({ x: 40, y: 80, left: 40, top: 80, right: 160, bottom: 120, width: 120, height: 40 }),
      getAttribute: () => null,
    };
    const fakeWindow = {
      innerWidth: 800,
      innerHeight: 600,
      location: {
        origin: 'null',
        pathname: '/api/fda/studio/prototype',
        search: '?slice_id=s1',
        hash: '',
        assign: () => {
          assignCalls += 1;
        },
        reload: () => {},
      },
      parent: parentPeer,
      localStorage: {
        getItem: () => null,
        setItem: () => {
          storageWrites += 1;
        },
        removeItem: () => {
          storageWrites += 1;
        },
      },
      addEventListener: addListener,
      getComputedStyle: () => ({
        fontFamily: 'Inter',
        fontSize: '14px',
        fontWeight: '600',
        lineHeight: '20px',
        letterSpacing: '0px',
        textAlign: 'center',
        color: 'rgb(15, 23, 42)',
        backgroundColor: 'rgb(255, 255, 255)',
        borderTopWidth: '1px',
        borderStyle: 'solid',
        borderColor: 'rgb(0, 0, 0)',
        borderRadius: '8px',
        padding: '8px 16px',
        margin: '0px',
        display: 'inline-flex',
        visibility: 'visible',
        gap: '8px',
        width: '120px',
        height: '40px',
      }),
      CSS: { escape: (v: string) => v },
      requestAnimationFrame: (cb: () => void) => {
        cb();
        return 1;
      },
      setTimeout,
      clearTimeout,
    };
    const fakeDocument = {
      title: 'Draft',
      currentScript: { getAttribute: (name: string) => (name === 'data-draft-sandbox' ? 'true' : null) },
      documentElement: { style: { cursor: '' } },
      body: {
        appendChild: () => {},
        querySelector: () => fakeEl,
        querySelectorAll: () => [fakeEl],
      },
      elementFromPoint: (x: number, y: number) => (x >= 40 && x <= 160 && y >= 80 && y <= 120 ? fakeEl : null),
      getElementById: () => null,
      addEventListener: addListener,
      createElement: () => {
        const createdStyle: Record<string, string> = {};
        return {
          id: '',
          isConnected: true,
          style: createdStyle,
          setAttribute: () => {},
          appendChild: () => {},
        };
      },
      querySelector: () => null,
    };

    vm.runInNewContext(PREVIEW_BRIDGE_SCRIPT, {
      window: fakeWindow,
      document: fakeDocument,
      history: { pushState: () => {}, replaceState: () => {} },
      CSS: fakeWindow.CSS,
    });

    expect(posted.some((entry) => entry.message.type === 'route-changed')).toBe(false);

    const onMessage = listeners.get('message')?.[0];
    expect(onMessage).toBeTypeOf('function');

    onMessage?.({
      source: parentPeer,
      origin: 'https://studio.example.test',
      data: { source: 'oc-app-preview-host', type: 'set-pick-mode', payload: { enabled: true } },
    });
    const onClick = listeners.get('click')?.[0];
    onClick?.({
      detail: 1,
      target: fakeEl,
      composedPath: () => [fakeEl],
      preventDefault: () => {},
      stopPropagation: () => {},
    });
    const picked = posted.find((entry) => entry.message.type === 'element-picked');
    expect(picked?.targetOrigin).toBe('https://studio.example.test');
    expect(picked?.message.payload).toMatchObject({ selector: '#hero-buy' });

    onMessage?.({
      source: parentPeer,
      origin: 'https://studio.example.test',
      data: {
        source: 'oc-app-preview-host',
        type: 'capture-annotation-snapshot',
        payload: { requestId: 'req-1', points: [[100, 100]], width: 800, height: 600 },
      },
    });
    const snapshot = posted.find((entry) => entry.message.type === 'annotation-snapshot-result');
    expect(snapshot?.targetOrigin).toBe('https://studio.example.test');
    expect(snapshot?.message.payload).toMatchObject({
      requestId: 'req-1',
      touchedElements: [{ selector: '#hero-buy', tag: 'button', text: '立即下单' }],
    });

    onMessage?.({
      source: parentPeer,
      origin: 'https://studio.example.test',
      data: { source: 'oc-app-preview-host', type: 'navigate', payload: { path: '/phones' } },
    });
    onMessage?.({
      source: parentPeer,
      origin: 'https://studio.example.test',
      data: {
        source: 'oc-app-preview-host',
        type: 'apply-auth-token',
        payload: { requestId: 'auth-1', token: 'secret', storageKey: 'access_token', reload: false },
      },
    });
    expect(assignCalls).toBe(0);
    expect(storageWrites).toBe(0);
  });
});
