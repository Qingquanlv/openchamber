import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { registerAppStudioRoutes } from './routes.js';
import { syncWorkspaceToOrigin } from './workspace-sync.js';

const syncResponseSchema = z.object({
  ok: z.boolean(),
  committed: z.boolean(),
});

const previewTargetsResponseSchema = z.object({
  previewOrigin: z.string().nullable().optional(),
});

interface RunningServer {
  baseUrl: string;
  close: () => Promise<void>;
}

const cleanupPaths: string[] = [];
const activeServers: RunningServer[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanupPaths.push(dir);
  return dir;
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

function createRepoWithBareOrigin() {
  const root = createTempDir('oc-ws-sync-');
  const originDir = path.join(root, 'origin.git');
  const workDir = path.join(root, 'workspace');

  fs.mkdirSync(originDir, { recursive: true });
  runGit(originDir, ['init', '--bare']);

  fs.mkdirSync(workDir, { recursive: true });
  runGit(workDir, ['init', '-b', 'main']);
  runGit(workDir, ['config', 'user.name', 'Test User']);
  runGit(workDir, ['config', 'user.email', 'test@example.com']);
  runGit(workDir, ['remote', 'add', 'origin', originDir]);

  fs.writeFileSync(path.join(workDir, '.gitignore'), 'ignored.log\n');
  fs.writeFileSync(path.join(workDir, 'README.md'), '# Initial\n');
  runGit(workDir, ['add', '.gitignore', 'README.md']);
  runGit(workDir, ['commit', '-m', 'Initial commit']);
  runGit(workDir, ['push', '-u', 'origin', 'main']);

  return { workDir, originDir };
}

async function startRouteServer(options: {
  syncToken: string;
  workspaceDir: string;
  previewOrigin?: string | null;
}): Promise<RunningServer> {
  const app = express();
  const httpServer = http.createServer(app);
  const runtime = registerAppStudioRoutes(app, httpServer, {
    express,
    workspaceSyncOptions: {
      syncToken: options.syncToken,
      workspaceDir: options.workspaceDir,
    },
    previewOrigin: options.previewOrigin ?? null,
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const parsedAddr = z.object({ port: z.number() }).safeParse(httpServer.address());
  if (!parsedAddr.success) {
    throw new Error('Failed to bind test HTTP server');
  }
  const server: RunningServer = {
    baseUrl: `http://127.0.0.1:${parsedAddr.data.port}`,
    close: async () => {
      await runtime.dispose();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
  activeServers.push(server);
  return server;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();
    if (server) {
      await server.close();
    }
  }
  while (cleanupPaths.length > 0) {
    const dir = cleanupPaths.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('workspace-sync route and git helper', () => {
  it('returns 401 when X-App-Studio-Sync-Token is missing or wrong', async () => {
    const { workDir } = createRepoWithBareOrigin();
    const server = await startRouteServer({
      syncToken: 'expected-sync-secret',
      workspaceDir: workDir,
    });

    const missingRes = await fetch(`${server.baseUrl}/api/app-studio/workspace/sync`, {
      method: 'POST',
    });
    expect(missingRes.status).toBe(401);

    const wrongRes = await fetch(`${server.baseUrl}/api/app-studio/workspace/sync`, {
      method: 'POST',
      headers: { 'X-App-Studio-Sync-Token': 'wrong-token' },
    });
    expect(wrongRes.status).toBe(401);
  });

  it('stages tracked/new non-ignored files, commits dirty changes, and pushes to origin', async () => {
    const { workDir, originDir } = createRepoWithBareOrigin();
    const server = await startRouteServer({
      syncToken: 'expected-sync-secret',
      workspaceDir: workDir,
    });

    fs.writeFileSync(path.join(workDir, 'app.ts'), 'export const hello = "world";\n');
    fs.writeFileSync(path.join(workDir, 'ignored.log'), 'should not be committed\n');

    const res = await fetch(`${server.baseUrl}/api/app-studio/workspace/sync`, {
      method: 'POST',
      headers: { 'X-App-Studio-Sync-Token': 'expected-sync-secret' },
    });

    expect(res.status).toBe(200);
    const body = syncResponseSchema.parse(await res.json());
    expect(body).toMatchObject({ ok: true, committed: true });

    const remoteFiles = runGit(originDir, ['ls-tree', '-r', '--name-only', 'main']).split('\n');
    expect(remoteFiles).toContain('app.ts');
    expect(remoteFiles).not.toContain('ignored.log');
  });

  it('returns { ok: true, committed: false } on a clean worktree without error', async () => {
    const { workDir } = createRepoWithBareOrigin();
    const server = await startRouteServer({
      syncToken: 'expected-sync-secret',
      workspaceDir: workDir,
    });

    const res = await fetch(`${server.baseUrl}/api/app-studio/workspace/sync`, {
      method: 'POST',
      headers: { 'X-App-Studio-Sync-Token': 'expected-sync-secret' },
    });

    expect(res.status).toBe(200);
    const body = syncResponseSchema.parse(await res.json());
    expect(body).toMatchObject({ ok: true, committed: false });

    const direct = await syncWorkspaceToOrigin({ workspaceDir: workDir });
    expect(direct).toMatchObject({ ok: true, committed: false });
  });

  it('pushes unpushed local commits even when the worktree is clean', async () => {
    const { workDir, originDir } = createRepoWithBareOrigin();
    const server = await startRouteServer({
      syncToken: 'expected-sync-secret',
      workspaceDir: workDir,
    });

    fs.writeFileSync(path.join(workDir, 'committed-locally.ts'), 'export const local = true;\n');
    runGit(workDir, ['add', 'committed-locally.ts']);
    runGit(workDir, ['commit', '-m', 'local commit before sync']);

    const res = await fetch(`${server.baseUrl}/api/app-studio/workspace/sync`, {
      method: 'POST',
      headers: { 'X-App-Studio-Sync-Token': 'expected-sync-secret' },
    });

    expect(res.status).toBe(200);
    const body = syncResponseSchema.parse(await res.json());
    expect(body).toMatchObject({ ok: true, committed: false });

    const remoteFiles = runGit(originDir, ['ls-tree', '-r', '--name-only', 'main']).split('\n');
    expect(remoteFiles).toContain('committed-locally.ts');
  });

  it('exposes previewOrigin on GET /api/app-studio/preview/targets', async () => {
    const { workDir } = createRepoWithBareOrigin();
    const server = await startRouteServer({
      syncToken: 'expected-sync-secret',
      workspaceDir: workDir,
      previewOrigin: 'https://app-123-preview.studio.example.com',
    });

    const res = await fetch(`${server.baseUrl}/api/app-studio/preview/targets`);
    expect(res.status).toBe(200);
    const body = previewTargetsResponseSchema.parse(await res.json());
    expect(body.previewOrigin).toBe('https://app-123-preview.studio.example.com');
  });
});
