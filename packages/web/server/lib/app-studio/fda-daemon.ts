import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import type { Request, Response } from '../shared/http-contracts.js';
import { isNumber, isRecord, isString } from '../shared/object-guards.js';
import { injectDraftSandboxBridge } from './preview-bridge-client.js';

export interface FdaDaemonOptions {
  fdaBin?: string | undefined;
  fdaArgsPrefix?: readonly string[] | undefined;
  projectDir?: string | undefined;
  idleMs?: number | undefined;
  startupTimeoutMs?: number | undefined;
  env?: NodeJS.ProcessEnv | undefined;
  logger?: Pick<Console, 'warn' | 'error'> | undefined;
}

export interface FdaDaemonEndpoint {
  host: string;
  port: number;
  token: string;
  pid: number | null;
}

export interface FdaLaunchSpec {
  bin: string;
  args: string[];
}

export interface FdaDaemonManager {
  ensureStarted: () => Promise<FdaDaemonEndpoint>;
  proxyRequest: (req: Request, res: Response) => Promise<void>;
  getEndpoint: () => FdaDaemonEndpoint | null;
  stop: () => Promise<void>;
}

const isChildProcessAlive = (proc: ChildProcess | null): boolean => {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null || proc.killed) {
    return false;
  }
  if (!isNumber(proc.pid)) return false;
  try {
    process.kill(proc.pid, 0);
    return true;
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ESRCH');
  }
};

const isRetryableUpstreamDisconnect = (error: Error): boolean =>
  'code' in error && (error.code === 'ECONNREFUSED' || error.code === 'ECONNRESET' || error.code === 'EPIPE');

const DEFAULT_STARTUP_TIMEOUT_MS = 15_000;
const STOP_TERM_GRACE_MS = 1_500;
const MAX_CONSECUTIVE_CRASHES = 5;
const HEALTHY_UPTIME_RESET_MS = 5_000;
const MAX_STDERR_TAIL_BYTES = 4_096;
const MAX_DRAFT_BRIDGE_HTML_BYTES = 16 * 1024 * 1024;

const readyLineSchema = z.object({
  type: z.string().optional(),
  event: z.string().optional(),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  pid: z.number().int().positive().optional(),
});

const fdaConfigSchema = z.object({
  fdaRepoRoot: z.string().optional(),
});

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'proxy-authorization',
  'authorization',
  'cookie',
  'accept-encoding',
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'set-cookie',
  'www-authenticate',
]);

interface FlushableResponse extends Response {
  flush?: () => void;
}

const isFlushableResponse = (res: Response): res is FlushableResponse => {
  const candidate = res;
  return 'flush' in candidate && typeof candidate.flush === 'function';
};

export const isLoopbackHost = (host: string): boolean => {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (normalized === 'localhost' || normalized === '::1') return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(normalized);
};

const formatHostHeader = (host: string, port: number): string => {
  const cleaned = host.trim().replace(/^\[|\]$/g, '');
  return cleaned.includes(':') ? `[${cleaned}]:${port}` : `${cleaned}:${port}`;
};

export const stripFdaApiPrefix = (rawUrl: string): string => {
  const trimmed = rawUrl.trim() || '/';
  const queryIndex = trimmed.indexOf('?');
  const rawPath = queryIndex >= 0 ? trimmed.slice(0, queryIndex) : trimmed;
  const rawQuery = queryIndex >= 0 ? trimmed.slice(queryIndex) : '';
  let nextPath = rawPath;
  if (nextPath === '/api/fda') {
    nextPath = '/';
  } else if (nextPath.startsWith('/api/fda/')) {
    nextPath = nextPath.slice('/api/fda'.length);
  }
  if (!nextPath.startsWith('/')) {
    nextPath = `/${nextPath}`;
  }
  return `${nextPath}${rawQuery}`;
};

const resolveFdaRepoRoot = (env: NodeJS.ProcessEnv): string | null => {
  const candidates: string[] = [];
  const envRoot = env.FDA_REPO_ROOT?.trim();
  if (envRoot) {
    candidates.push(path.resolve(envRoot));
  }
  const homeDir = env.HOME?.trim() || os.homedir();
  const configHome = env.XDG_CONFIG_HOME?.trim() || (homeDir ? path.join(homeDir, '.config') : '');
  if (configHome) {
    const configPath = path.join(configHome, 'fda', 'config.json');
    if (fs.existsSync(configPath)) {
      try {
        const parsed = fdaConfigSchema.safeParse(JSON.parse(fs.readFileSync(configPath, 'utf8')));
        const root = parsed.success ? parsed.data.fdaRepoRoot?.trim() : undefined;
        if (root) {
          candidates.push(path.resolve(root));
        }
      } catch {
        void 0;
      }
    }
  }
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'product', 'pyproject.toml'))) {
      return dir;
    }
  }
  return null;
};

export const buildFdaServeLaunchSpec = (
  options: Pick<FdaDaemonOptions, 'fdaBin' | 'fdaArgsPrefix' | 'projectDir' | 'env'>,
  tokenFile: string,
): FdaLaunchSpec => {
  const env = options.env ?? process.env;
  const serveArgs = ['serve', '--host', '127.0.0.1', '--port', '0', '--token-file', tokenFile];
  const projectDir = options.projectDir?.trim();
  if (projectDir) {
    serveArgs.push('--project-dir', projectDir);
  }

  const explicitBin = options.fdaBin?.trim();
  if (explicitBin) {
    return {
      bin: explicitBin,
      args: [...(options.fdaArgsPrefix ?? []), ...serveArgs],
    };
  }

  const envBin = env.FDA_BIN?.trim();
  if (envBin) {
    return {
      bin: envBin,
      args: [...(options.fdaArgsPrefix ?? []), ...serveArgs],
    };
  }

  const repoRoot = resolveFdaRepoRoot(env);
  if (repoRoot) {
    return {
      bin: 'uv',
      args: ['run', '--project', repoRoot, '--no-sync', 'fda', ...serveArgs],
    };
  }

  return {
    bin: 'fda',
    args: serveArgs,
  };
};

const headerIncludesEventStream = (contentType: string | undefined): boolean =>
  isString(contentType) && contentType.toLowerCase().includes('text/event-stream');

const serializeParsedBody = (body: Request['body']): string | Buffer | null => {
  if (body === undefined || body === null) return null;
  if (Buffer.isBuffer(body)) return body;
  if (isString(body)) return body;
  if (isRecord(body) || Array.isArray(body)) return JSON.stringify(body);
  return null;
};

export function createFdaDaemonManager(options: FdaDaemonOptions = {}): FdaDaemonManager {
  const startupTimeoutMs = options.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
  const idleMs = options.idleMs ?? 0;
  const logger = options.logger ?? console;
  const env = options.env ?? process.env;

  let tokenDir: string | null = null;
  let tokenFilePath: string | null = null;
  let currentToken = '';
  let childProcess: ChildProcess | null = null;
  let endpoint: FdaDaemonEndpoint | null = null;
  let startPromise: Promise<FdaDaemonEndpoint> | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let healthyResetTimer: ReturnType<typeof setTimeout> | null = null;
  let activeRequests = 0;
  let consecutiveCrashes = 0;
  let hasStartedOnce = false;
  let disposed = false;
  const intentionallyStopped = new WeakSet<ChildProcess>();

  const clearTimers = () => {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (healthyResetTimer) {
      clearTimeout(healthyResetTimer);
      healthyResetTimer = null;
    }
  };

  const ensureTokenFile = (): string => {
    if (tokenDir && tokenFilePath && fs.existsSync(tokenFilePath)) {
      return tokenFilePath;
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-fda-'));
    fs.chmodSync(dir, 0o700);
    const filePath = path.join(dir, 'serve-token');
    const token = crypto.randomBytes(32).toString('base64url');
    fs.writeFileSync(filePath, `${token}\n`, { mode: 0o600 });
    fs.chmodSync(filePath, 0o600);
    tokenDir = dir;
    tokenFilePath = filePath;
    currentToken = token;
    return filePath;
  };

  const readTokenFromDiskOrFallback = (filePath: string): string => {
    try {
      const text = fs.readFileSync(filePath, 'utf8').trim();
      if (text) return text;
    } catch {
      void 0;
    }
    return currentToken;
  };

  const terminateChild = async (proc: ChildProcess | null) => {
    if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        resolve();
      };
      proc.once('exit', done);
      const killTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          void 0;
        }
        done();
      }, STOP_TERM_GRACE_MS);
      killTimer.unref?.();
      try {
        proc.kill('SIGTERM');
      } catch {
        done();
      }
    });
  };

  const scheduleIdleStop = () => {
    if (idleMs <= 0 || disposed || activeRequests > 0 || !childProcess) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (disposed || activeRequests > 0) return;
      const proc = childProcess;
      if (!proc) return;
      intentionallyStopped.add(proc);
      childProcess = null;
      endpoint = null;
      void terminateChild(proc);
    }, idleMs);
    idleTimer.unref?.();
  };

  const spawnAndWaitReady = (): Promise<FdaDaemonEndpoint> => {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (disposed) {
      return Promise.reject(new Error('FDA daemon manager has been disposed'));
    }

    const tokenFile = ensureTokenFile();
    const launch = buildFdaServeLaunchSpec(
      {
        fdaBin: options.fdaBin,
        fdaArgsPrefix: options.fdaArgsPrefix,
        projectDir: options.projectDir,
        env,
      },
      tokenFile,
    );

    return new Promise<FdaDaemonEndpoint>((resolve, reject) => {
      let settled = false;
      let stdoutBuffer = '';
      let stderrTail = '';

      let proc: ChildProcess;
      try {
        proc = spawn(launch.bin, launch.args, {
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }

      childProcess = proc;

      const failStartup = (cause: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(startupTimer);
        intentionallyStopped.add(proc);
        if (childProcess === proc) {
          childProcess = null;
          endpoint = null;
        }
        void terminateChild(proc);
        reject(cause);
      };

      const startupTimer = setTimeout(() => {
        failStartup(new Error(`Timed out waiting for fda serve readiness (${startupTimeoutMs}ms)`));
      }, startupTimeoutMs);
      startupTimer.unref?.();

      proc.stderr?.setEncoding('utf8');
      proc.stderr?.on('data', (chunk: string) => {
        stderrTail = (stderrTail + chunk).slice(-MAX_STDERR_TAIL_BYTES);
      });

      proc.stdout?.setEncoding('utf8');
      proc.stdout?.on('data', (chunk: string) => {
        if (settled) return;
        stdoutBuffer += chunk;
        let newlineIdx = stdoutBuffer.indexOf('\n');
        while (newlineIdx >= 0) {
          const line = stdoutBuffer.slice(0, newlineIdx).trim();
          stdoutBuffer = stdoutBuffer.slice(newlineIdx + 1);
          newlineIdx = stdoutBuffer.indexOf('\n');
          if (!line) continue;
          let parsedJson: object | null = null;
          try {
            const candidate = JSON.parse(line);
            if (isRecord(candidate)) parsedJson = candidate;
          } catch {
            continue;
          }
          if (!parsedJson) continue;
          const validated = readyLineSchema.safeParse(parsedJson);
          if (!validated.success) continue;
          const isReadyEvent = validated.data.type === 'fda-serve-ready' || validated.data.event === 'fda-serve-ready';
          if (!isReadyEvent) continue;
          if (!isLoopbackHost(validated.data.host)) {
            failStartup(new Error(`Refusing non-loopback fda serve host: ${validated.data.host}`));
            return;
          }

          settled = true;
          clearTimeout(startupTimer);
          const resolvedEndpoint: FdaDaemonEndpoint = {
            host: validated.data.host,
            port: validated.data.port,
            token: readTokenFromDiskOrFallback(tokenFile),
            pid: validated.data.pid ?? proc.pid ?? null,
          };
          endpoint = resolvedEndpoint;
          hasStartedOnce = true;
          if (healthyResetTimer) clearTimeout(healthyResetTimer);
          healthyResetTimer = setTimeout(() => {
            consecutiveCrashes = 0;
          }, HEALTHY_UPTIME_RESET_MS);
          healthyResetTimer.unref?.();
          scheduleIdleStop();
          resolve(resolvedEndpoint);
          return;
        }
      });

      proc.once('error', (error) => {
        failStartup(error);
      });

      proc.once('exit', (code, signal) => {
        if (healthyResetTimer) {
          clearTimeout(healthyResetTimer);
          healthyResetTimer = null;
        }
        if (childProcess === proc) {
          childProcess = null;
          endpoint = null;
        }
        if (!settled) {
          const detail = stderrTail.trim();
          const reason = signal ? `signal ${signal}` : `code ${String(code)}`;
          failStartup(new Error(`fda serve exited before ready (${reason})${detail ? `: ${detail}` : ''}`));
          return;
        }
        if (!disposed && !intentionallyStopped.has(proc) && hasStartedOnce) {
          consecutiveCrashes += 1;
          if (consecutiveCrashes <= MAX_CONSECUTIVE_CRASHES) {
            const backoffMs = Math.min(1_000, 50 * Math.pow(2, consecutiveCrashes - 1));
            logger.warn?.(`[app-studio] fda serve exited unexpectedly; restarting in ${backoffMs}ms`);
            restartTimer = setTimeout(() => {
              restartTimer = null;
              void ensureStarted().catch((err) => {
                logger.error?.('[app-studio] fda serve auto-restart failed:', err instanceof Error ? err.message : String(err));
              });
            }, backoffMs);
            restartTimer.unref?.();
          }
        }
      });
    });
  };

  const ensureStarted = async (): Promise<FdaDaemonEndpoint> => {
    if (disposed) {
      throw new Error('FDA daemon manager is stopped');
    }
    if (endpoint && isChildProcessAlive(childProcess)) {
      return endpoint;
    }
    if (endpoint && !isChildProcessAlive(childProcess)) {
      endpoint = null;
      childProcess = null;
    }
    if (!startPromise) {
      startPromise = spawnAndWaitReady().finally(() => {
        startPromise = null;
      });
    }
    return startPromise;
  };

  const proxyRequest = async (req: Request, res: Response): Promise<void> => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    activeRequests += 1;
    let requestSettled = false;
    const releaseRequest = () => {
      if (requestSettled) return;
      requestSettled = true;
      activeRequests = Math.max(0, activeRequests - 1);
      scheduleIdleStop();
    };

    let target: FdaDaemonEndpoint;
    try {
      target = await ensureStarted();
    } catch (error) {
      releaseRequest();
      if (!res.headersSent && !res.writableEnded) {
        res.status(503).json({
          ok: false,
          code: 'fda_unavailable',
          error: error instanceof Error ? error.message : 'Failed to start fda serve',
        });
      }
      return;
    }

    if (req.destroyed || res.writableEnded || res.destroyed) {
      releaseRequest();
      return;
    }

    const forwardOnce = async (target: FdaDaemonEndpoint, allowRetryOnRefused: boolean): Promise<void> => {
      const targetPath = stripFdaApiPrefix(req.originalUrl || req.url);
      const outgoingHeaders: http.OutgoingHttpHeaders = {};
      for (const [rawName, rawValue] of Object.entries(req.headers)) {
        if (rawValue === undefined) continue;
        const name = rawName.toLowerCase();
        if (HOP_BY_HOP_REQUEST_HEADERS.has(name)) continue;
        outgoingHeaders[name] = rawValue;
      }
      outgoingHeaders.host = formatHostHeader(target.host, target.port);
      outgoingHeaders.authorization = `Bearer ${target.token}`;
      outgoingHeaders['accept-encoding'] = 'identity';

      const serializedBody = req.readableEnded && req.method !== 'GET' && req.method !== 'HEAD'
        ? serializeParsedBody(req.body)
        : null;
      if (serializedBody !== null) {
        const payloadBuf = Buffer.isBuffer(serializedBody) ? serializedBody : Buffer.from(serializedBody, 'utf8');
        delete outgoingHeaders['transfer-encoding'];
        outgoingHeaders['content-length'] = String(payloadBuf.length);
      }

      const canRetryRefused = allowRetryOnRefused && (req.method === 'GET' || req.method === 'HEAD' || serializedBody !== null);

      const outcome = await new Promise<'done' | 'retry'>((resolve) => {
        let finished = false;
        let aborted = false;
        let responseReceived = false;

        const finish = (result: 'done' | 'retry' = 'done') => {
          if (finished) return;
          finished = true;
          cleanup();
          resolve(result);
        };

        const upstreamReq = http.request({
          host: target.host.replace(/^\[|\]$/g, ''),
          port: target.port,
          path: targetPath,
          method: req.method || 'GET',
          headers: outgoingHeaders,
        });

        const onClientAbort = () => {
          if (aborted) return;
          aborted = true;
          upstreamReq.destroy();
          finish('done');
        };

        const onResClose = () => {
          if (!res.writableEnded) onClientAbort();
        };

        const onReqClose = () => {
          if (!req.complete) onClientAbort();
        };

        let activeDrainCleanup: (() => void) | null = null;

        const cleanup = () => {
          activeDrainCleanup?.();
          activeDrainCleanup = null;
          res.off('close', onResClose);
          res.off('finish', onResFinish);
          req.off('aborted', onClientAbort);
          req.off('close', onReqClose);
        };

        const onResFinish = () => finish('done');

        res.on('close', onResClose);
        res.on('finish', onResFinish);
        req.on('aborted', onClientAbort);
        req.on('close', onReqClose);

        upstreamReq.on('error', (error) => {
          if (!aborted && !responseReceived && isRetryableUpstreamDisconnect(error)) {
            if (endpoint === target) {
              const staleProc = childProcess;
              endpoint = null;
              childProcess = null;
              if (staleProc && isChildProcessAlive(staleProc)) {
                intentionallyStopped.add(staleProc);
                void terminateChild(staleProc);
              }
            }
            if (canRetryRefused) {
              finish('retry');
              return;
            }
          }
          if (!aborted && !res.headersSent && !res.writableEnded) {
            res.status(502).json({
              ok: false,
              code: 'fda_proxy_error',
              error: error instanceof Error ? error.message : 'Upstream fda serve error',
            });
          } else if (!res.writableEnded && !res.destroyed) {
            res.end();
          }
          finish('done');
        });

        upstreamReq.on('response', (upstreamRes) => {
          responseReceived = true;
          if (aborted || res.writableEnded || res.destroyed) {
            upstreamRes.destroy();
            finish('done');
            return;
          }

          const contentType = String(upstreamRes.headers['content-type'] ?? '');
          const isEventStream = headerIncludesEventStream(contentType);
          const targetPathname = (targetPath.split('?', 1)[0] ?? '').replace(/\/+$/, '');
          const contentEncoding = String(upstreamRes.headers['content-encoding'] ?? '').trim().toLowerCase();
          const shouldInjectDraftBridge =
            (req.method || 'GET').toUpperCase() === 'GET' &&
            (upstreamRes.statusCode ?? 0) === 200 &&
            targetPathname === '/studio/prototype' &&
            /\btext\/html\b/i.test(contentType) &&
            (!contentEncoding || contentEncoding === 'identity');

          const copyUpstreamHeaders = (skipContentLength: boolean) => {
            res.statusCode = upstreamRes.statusCode ?? 502;
            for (const [rawKey, rawVal] of Object.entries(upstreamRes.headers)) {
              if (rawVal === undefined) continue;
              const key = rawKey.toLowerCase();
              if (HOP_BY_HOP_RESPONSE_HEADERS.has(key) || (skipContentLength && key === 'content-length')) continue;
              res.setHeader(key, rawVal);
            }
          };

          if (shouldInjectDraftBridge) {
            const chunks: Buffer[] = [];
            let totalBytes = 0;
            let overflowed = false;
            upstreamRes.on('data', (chunk: Buffer) => {
              if (overflowed || aborted || res.writableEnded || res.destroyed) return;
              totalBytes += chunk.length;
              if (totalBytes > MAX_DRAFT_BRIDGE_HTML_BYTES) {
                overflowed = true;
                copyUpstreamHeaders(false);
                res.write(Buffer.concat([...chunks, chunk]));
                chunks.length = 0;
                upstreamRes.pipe(res);
                return;
              }
              chunks.push(chunk);
            });
            upstreamRes.on('end', () => {
              if (!overflowed && !aborted && !res.writableEnded && !res.destroyed) {
                const injected = Buffer.from(injectDraftSandboxBridge(Buffer.concat(chunks).toString('utf8')), 'utf8');
                copyUpstreamHeaders(true);
                res.setHeader('content-length', String(injected.length));
                res.end(injected);
              }
              finish('done');
            });
            upstreamRes.on('error', () => {
              if (!res.writableEnded && !res.destroyed) res.end();
              finish('done');
            });
            return;
          }

          copyUpstreamHeaders(isEventStream);

          if (isEventStream) {
            res.setHeader('Content-Type', contentType);
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('X-Accel-Buffering', 'no');
            res.setHeader('Connection', 'keep-alive');
            res.flushHeaders?.();
            res.socket?.setNoDelay?.(true);

            const onDrain = () => upstreamRes.resume();
            activeDrainCleanup = () => res.off('drain', onDrain);
            upstreamRes.on('data', (chunk: Buffer) => {
              if (aborted || res.writableEnded || res.destroyed) return;
              const accepted = res.write(chunk);
              if (isFlushableResponse(res)) {
                res.flush?.();
              }
              if (!accepted) {
                upstreamRes.pause();
                res.once('drain', onDrain);
              }
            });
            upstreamRes.on('end', () => {
              res.off('drain', onDrain);
              if (!res.writableEnded && !res.destroyed) res.end();
              finish('done');
            });
            upstreamRes.on('error', () => {
              res.off('drain', onDrain);
              if (!res.writableEnded && !res.destroyed) res.end();
              finish('done');
            });
            return;
          }

          upstreamRes.on('error', () => {
            if (!res.writableEnded && !res.destroyed) res.end();
            finish('done');
          });
          upstreamRes.on('end', () => finish('done'));
          upstreamRes.pipe(res);
        });

        if (serializedBody !== null) {
          upstreamReq.end(serializedBody);
        } else if (req.method === 'GET' || req.method === 'HEAD' || req.readableEnded) {
          upstreamReq.end();
        } else {
          req.pipe(upstreamReq);
        }
      });

      if (outcome === 'retry' && !req.destroyed && !res.writableEnded && !res.destroyed) {
        const restarted = await ensureStarted();
        await forwardOnce(restarted, false);
      }
    };

    try {
      await forwardOnce(target, true);
    } catch (error) {
      if (!res.headersSent && !res.writableEnded) {
        res.status(503).json({
          ok: false,
          code: 'fda_unavailable',
          error: error instanceof Error ? error.message : 'Failed to restart fda serve',
        });
      }
    } finally {
      releaseRequest();
    }
  };

  const stop = async (): Promise<void> => {
    disposed = true;
    clearTimers();
    const proc = childProcess;
    if (proc) intentionallyStopped.add(proc);
    childProcess = null;
    endpoint = null;
    await terminateChild(proc);
    if (tokenDir) {
      try {
        fs.rmSync(tokenDir, { recursive: true, force: true });
      } catch {
        void 0;
      }
      tokenDir = null;
      tokenFilePath = null;
    }
  };

  return {
    ensureStarted,
    proxyRequest,
    getEndpoint: () => endpoint,
    stop,
  };
}
