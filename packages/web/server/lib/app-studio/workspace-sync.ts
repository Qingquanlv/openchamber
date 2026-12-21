import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import { promisify } from 'node:util';

import type { RequestHandler } from '../shared/http-contracts.js';

const execFileAsync = promisify(execFile);

export interface WorkspaceSyncOptions {
  syncToken?: string | undefined;
  workspaceDir?: string | undefined;
  gitExec?: ((args: string[], cwd: string) => Promise<string>) | undefined;
  logger?: Pick<Console, 'warn' | 'error'> | undefined;
}

export interface WorkspaceSyncResult {
  ok: true;
  committed: boolean;
}

async function defaultGitExec(args: string[], cwd: string): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.trim();
}

function tokensMatch(expected: string, provided: string): boolean {
  if (!expected || !provided) return false;
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export function resolvePreviewOriginFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  logger?: Pick<Console, 'warn'>,
): string | null {
  const raw = env.OPENCHAMBER_PREVIEW_ORIGIN?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      logger?.warn?.('[app-studio] ignoring OPENCHAMBER_PREVIEW_ORIGIN with non-http(s) protocol');
      return null;
    }
    return parsed.origin;
  } catch {
    logger?.warn?.('[app-studio] ignoring invalid OPENCHAMBER_PREVIEW_ORIGIN');
    return null;
  }
}

export async function syncWorkspaceToOrigin(
  options: Pick<WorkspaceSyncOptions, 'workspaceDir' | 'gitExec'> = {},
): Promise<WorkspaceSyncResult> {
  const cwd = options.workspaceDir ?? process.env.WORKSPACE_DIR ?? process.cwd();
  const git = options.gitExec ?? defaultGitExec;

  await git(['add', '-A'], cwd);
  const statusOutput = await git(['status', '--porcelain'], cwd);
  if (!statusOutput.trim()) {
    await git(['push', 'origin', 'HEAD'], cwd);
    return { ok: true, committed: false };
  }

  await git(['commit', '-m', 'chore(workspace): sync workspace snapshot'], cwd);
  await git(['push', 'origin', 'HEAD'], cwd);
  return { ok: true, committed: true };
}

export function createWorkspaceSyncHandler(
  options: WorkspaceSyncOptions = {},
): RequestHandler {
  let inFlightSync: Promise<WorkspaceSyncResult> | null = null;

  return (req, res) => {
    const expectedToken = options.syncToken ?? process.env.APP_STUDIO_SYNC_TOKEN ?? '';
    const headerValue = req.headers['x-app-studio-sync-token'];
    const providedToken = Array.isArray(headerValue) ? (headerValue[0] ?? '') : (headerValue ?? '');

    if (!tokensMatch(expectedToken, providedToken)) {
      res.status(401).json({
        ok: false,
        code: 'unauthorized',
        error: 'Invalid or missing X-App-Studio-Sync-Token',
      });
      return;
    }

    const run = inFlightSync ?? syncWorkspaceToOrigin(options);
    if (!inFlightSync) {
      inFlightSync = run.finally(() => {
        inFlightSync = null;
      });
    }

    void run
      .then((result) => {
        res.status(200).json(result);
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        options.logger?.error?.('[app-studio] workspace sync failed:', message);
        res.status(500).json({
          ok: false,
          code: 'workspace_sync_failed',
          error: message,
        });
      });
  };
}
