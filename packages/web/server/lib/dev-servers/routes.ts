import fsPromises from 'node:fs/promises';
import type { spawn as nodeSpawn, ChildProcess } from 'node:child_process';
import type { IncomingMessage } from 'node:http';
import type { DevServerExclusions, DevServerListener } from './parse.js';
import type { DevServerPageProbe, DevServerPageProber } from './page-probe.js';

import { createDevServerPageProber } from './page-probe.js';

import {
  isIgnoredDevPort,
  parseLsofCwds,
  parseLsofListeners,
  parseNetstatListeners,
  parseProcNetTcpInodes,
  parseProcNetTcpListeners,
  selectDevServerCandidates,
} from './parse.js';

const SCAN_TIMEOUT_MS = 2_500;
const CACHE_TTL_MS = 3_000;

export interface DevServer extends DevServerListener {
  url: string;
}

type ScanFailure = { ok: false; reason: 'netstat-unavailable' | 'no-listener-source' };
type ScanResult = { ok: true; listeners: DevServerListener[] } | ScanFailure;
export type DevServerDiscoveryResult = { ok: true; servers: DevServer[] } | ScanFailure;

type DiscoverOptions = Pick<DevServerExclusions, 'ownPorts'>;

export interface DevServerScannerOptions {
  spawn: typeof nodeSpawn;
  platform: NodeJS.Platform;
  readFile?: (path: string, encoding: 'utf8') => Promise<string>;
  readdir?: (path: string) => Promise<string[]>;
  readlink?: (path: string) => Promise<string>;
}

export interface DevServerScanner {
  discover: (options?: DiscoverOptions) => Promise<DevServerDiscoveryResult>;
}

export interface DevServerRouteOptions {
  scanner: DevServerScanner;
  getOwnPorts: () => number[];
  pageProber?: DevServerPageProber;
}

type DevServerWithPage = DevServer & { page?: DevServerPageProbe };

interface DevServerResponse {
  status: (code: number) => DevServerResponse;
  json: (body: { servers: DevServerWithPage[] } | { error: unknown; reason?: ScanFailure['reason'] }) => void;
}

export interface DevServerRouteApp {
  get: (path: string, handler: (req: IncomingMessage, res: DevServerResponse) => Promise<void>) => void;
}

const runCommand = (spawn: typeof nodeSpawn, command: string, args: string[], timeoutMs: number) => new Promise<string | null>((resolve) => {
  let child: ChildProcess;
  try {
    child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    resolve(null);
    return;
  }

  let stdout = '';
  let settled = false;
  const finish = (value: string | null) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    try { child.kill(); } catch { resolve(value); return; }
    resolve(value);
  };

  const timer = setTimeout(() => finish(null), timeoutMs);
  child.stdout?.on('data', (chunk) => { stdout += String(chunk); });
  child.on('error', () => finish(null));
  child.on('close', (code) => finish(code === 0 || stdout ? stdout : null));
});

const SERVER_COMMAND_PATTERN = /(?:^|[\s/])(?:(?:openchamber|opencode)\s+(?:serve|web)\b|(?:@openchamber\/web|openchamber\/packages\/web)\/(?:build\/)?bin\/cli\.js\s+serve\b|opencode-server\/serve\.mjs\b)/i;

const readProcTables = async (readFile: NonNullable<DevServerScannerOptions['readFile']>) => {
  const tables = await Promise.all(['/proc/net/tcp', '/proc/net/tcp6'].map(
    (path) => readFile(path, 'utf8').catch(() => null),
  ));
  if (tables.every((table) => table === null)) return null;
  const listeners = tables.flatMap((table) => (table === null ? [] : parseProcNetTcpListeners(table)));
  const inodesByPort = new Map<number, string>();
  for (const table of tables) {
    if (table === null) continue;
    for (const [port, inode] of parseProcNetTcpInodes(table)) {
      if (!inodesByPort.has(port)) inodesByPort.set(port, inode);
    }
  }
  return { listeners, inodesByPort };
};

const mergeListenersByPort = (listeners: DevServerListener[]) => {
  const byPort = new Map<number, DevServerListener>();
  for (const entry of listeners) {
    if (!byPort.has(entry.port)) byPort.set(entry.port, entry);
  }
  return [...byPort.values()].sort((left, right) => left.port - right.port);
};

interface ProcProcessInfo {
  pid: number;
  command: string;
  directory?: string;
  isOwnServer: boolean;
}

const resolveProcSocketOwners = async (
  listeners: DevServerListener[],
  inodesByPort: Map<number, string>,
  {
    readFile,
    readdir,
    readlink,
  }: {
    readFile: NonNullable<DevServerScannerOptions['readFile']>;
    readdir: NonNullable<DevServerScannerOptions['readdir']>;
    readlink: NonNullable<DevServerScannerOptions['readlink']>;
  },
): Promise<DevServerListener[]> => {
  const unresolvedInodes = new Set<string>();
  for (const entry of listeners) {
    if (entry.pid !== null || isIgnoredDevPort(entry.port)) continue;
    const inode = inodesByPort.get(entry.port);
    if (inode) unresolvedInodes.add(inode);
  }
  if (unresolvedInodes.size === 0) return listeners;

  let procEntries: string[];
  try {
    procEntries = await readdir('/proc');
  } catch {
    return listeners;
  }

  const pidByInode = new Map<string, number>();
  const pidEntries = procEntries.filter((name) => /^\d+$/.test(name));
  for (const pidName of pidEntries) {
    if (pidByInode.size >= unresolvedInodes.size) break;
    let fdNames: string[];
    try {
      fdNames = await readdir(`/proc/${pidName}/fd`);
    } catch {
      continue;
    }
    const pid = Number.parseInt(pidName, 10);
    await Promise.all(
      fdNames.map(async (fdName) => {
        if (pidByInode.size >= unresolvedInodes.size) return;
        let target: string;
        try {
          target = await readlink(`/proc/${pidName}/fd/${fdName}`);
        } catch {
          return;
        }
        const inode = /^socket:\[(\d+)\]$/.exec(target)?.[1];
        if (inode && unresolvedInodes.has(inode) && !pidByInode.has(inode)) {
          pidByInode.set(inode, pid);
        }
      }),
    );
  }

  if (pidByInode.size === 0) return listeners;

  const infoByPid = new Map<number, ProcProcessInfo>();
  await Promise.all(
    [...new Set(pidByInode.values())].map(async (pid) => {
      const [comm, cmdline, cwd] = await Promise.all([
        readFile(`/proc/${pid}/comm`, 'utf8').catch(() => ''),
        readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => ''),
        readlink(`/proc/${pid}/cwd`).catch(() => ''),
      ]);
      const args = cmdline.replaceAll('\0', ' ').trim();
      const info: ProcProcessInfo = {
        pid,
        command: comm.trim(),
        isOwnServer: Boolean(args) && SERVER_COMMAND_PATTERN.test(args),
      };
      if (cwd.startsWith('/')) info.directory = cwd;
      infoByPid.set(pid, info);
    }),
  );

  const enriched: DevServerListener[] = [];
  for (const entry of listeners) {
    if (entry.pid !== null) {
      enriched.push(entry);
      continue;
    }
    const inode = inodesByPort.get(entry.port);
    const pid = inode ? pidByInode.get(inode) : undefined;
    const info = pid !== undefined ? infoByPid.get(pid) : undefined;
    if (!info) {
      enriched.push(entry);
      continue;
    }
    if (info.isOwnServer) continue;
    const next: DevServerListener = {
      ...entry,
      pid: info.pid,
      command: info.command || entry.command,
    };
    if (info.directory) next.directory = info.directory;
    enriched.push(next);
  }
  return enriched;
};

const withProcessDirectories = async (spawn: typeof nodeSpawn, listeners: DevServerListener[]) => {
  const pids = [...new Set(listeners.map((entry) => entry.pid).filter((pid) => Number.isInteger(pid)))];
  if (pids.length === 0) return listeners;
  const [output, processes] = await Promise.all([
    runCommand(spawn, 'lsof', ['-a', '-d', 'cwd', '-p', pids.join(','), '-F', 'pn'], SCAN_TIMEOUT_MS),
    runCommand(spawn, 'ps', ['-ww', '-p', pids.join(','), '-o', 'pid=,args='], SCAN_TIMEOUT_MS),
  ]);
  const serverPids = new Set<number>();
  for (const line of (processes ?? '').split('\n')) {
    const match = /^\s*(\d+)\s+(.+)$/.exec(line);
    if (match && SERVER_COMMAND_PATTERN.test(match[2] ?? '')) {
      serverPids.add(Number(match[1]));
    }
  }
  const cwdByPid = parseLsofCwds(output);
  return listeners.filter((entry) => entry.pid === null || !serverPids.has(entry.pid)).map((entry) => {
    const directory = entry.pid === null ? undefined : cwdByPid.get(entry.pid);
    return directory && !entry.directory ? { ...entry, directory } : entry;
  });
};

export const createDevServerScanner = ({
  spawn,
  platform,
  readFile = fsPromises.readFile,
  readdir = fsPromises.readdir,
  readlink = fsPromises.readlink,
}: DevServerScannerOptions): DevServerScanner => {
  let cache: { at: number; listeners: DevServerListener[] } | null = null;

  const scan = async (): Promise<ScanResult> => {
    const isWindows = platform === 'win32';
    if (isWindows) {
      const output = await runCommand(spawn, 'netstat', ['-ano', '-p', 'TCP'], SCAN_TIMEOUT_MS);
      if (output === null) return { ok: false, reason: 'netstat-unavailable' };
      return { ok: true, listeners: parseNetstatListeners(output) };
    }

    const [lsofOutput, procData] = await Promise.all([
      runCommand(spawn, 'lsof', ['-iTCP', '-sTCP:LISTEN', '-P', '-n', '-F', 'pcn'], SCAN_TIMEOUT_MS),
      readProcTables(readFile),
    ]);
    if (lsofOutput === null && procData === null) return { ok: false, reason: 'no-listener-source' };

    const lsofListeners = lsofOutput === null ? [] : parseLsofListeners(lsofOutput);
    let listeners = mergeListenersByPort([...lsofListeners, ...(procData?.listeners ?? [])]);
    listeners = await withProcessDirectories(spawn, listeners);
    if (platform === 'linux' && lsofOutput === null && procData && procData.inodesByPort.size > 0) {
      listeners = await resolveProcSocketOwners(listeners, procData.inodesByPort, {
        readFile,
        readdir,
        readlink,
      });
    }
    return { ok: true, listeners };
  };

  return {
    async discover({ ownPorts = [] }: DiscoverOptions = {}): Promise<DevServerDiscoveryResult> {
      const now = Date.now();
      if (!cache || now - cache.at >= CACHE_TTL_MS) {
        const result = await scan();
        if (!result.ok) return result;
        cache = { at: now, listeners: result.listeners };
      }

      const servers = selectDevServerCandidates(cache.listeners, {
        ownPorts,
        ownPids: [process.pid],
      }).map((entry) => ({
        ...entry,
        url: `http://localhost:${entry.port}/`,
      }));

      return { ok: true, servers };
    },
  };
};

const canReadErrorMessage = (value: unknown): value is { message?: unknown } =>
  value !== null && value !== undefined;

export function registerDevServerRoutes(app: DevServerRouteApp, {
  scanner,
  getOwnPorts,
  pageProber = createDevServerPageProber(),
}: DevServerRouteOptions) {
  app.get('/api/dev-servers', async (req, res) => {
    try {
      const ownPorts = getOwnPorts();
      const result = await scanner.discover({ ownPorts });
      if (!result.ok) {
        res.status(503).json({ error: 'Port discovery is unavailable', reason: result.reason });
        return;
      }
      const pages = await pageProber.describe(result.servers);
      res.json({
        servers: result.servers.map((server) => {
          const page = pages.get(server.port);
          return page === undefined ? server : { ...server, page };
        }),
      });
    } catch (error) {
      const message = canReadErrorMessage(error) ? error.message : undefined;
      res.status(500).json({ error: message || 'Port discovery failed' });
    }
  });
}
