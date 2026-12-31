import { EventEmitter } from 'node:events';
import { describe, expect, test } from 'bun:test';

import { createDevServerScanner, registerDevServerRoutes } from './routes.js';

/** A spawn that answers each command from a table, as the real tools would. */
const fakeSpawn = (answers) => {
  const calls = [];
  const spawn = (command, args) => {
    calls.push([command, ...args].join(' '));
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.kill = () => {};
    const answer = answers(command, args);
    queueMicrotask(() => {
      if (answer === null) {
        child.emit('close', 1);
        return;
      }
      child.stdout.emit('data', answer);
      child.emit('close', 0);
    });
    return child;
  };
  return { spawn, calls };
};

const LISTENERS = ['p10', 'cnode', 'n*:5173', 'p11', 'cControlCenter', 'n*:7000'].join('\n');

const procTable = (...localAddresses) => [
  '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode',
  ...localAddresses.map((address, index) => `   ${index}: ${address} 00000000:0000 0A 00000000:00000000 00:00000000 00000000     0        0 ${index + 1} 1 0000 100 0`),
].join('\n');

/** Serves the given /proc tables; any other path fails as it does on macOS. */
const proc = (tables) => async (path) => {
  const table = tables[path];
  if (table === undefined) throw new Error(`ENOENT: no such file, open '${path}'`);
  return table;
};

const emptyReaddir = async () => [];
const emptyReadlink = async () => '';

const discover = ({ lsofOutput, procTables, ownPorts, cwdOutput = null }) => {
  const { spawn } = fakeSpawn((_command, args) => (args.includes('cwd') ? cwdOutput : lsofOutput));
  return createDevServerScanner({
    spawn,
    platform: 'linux',
    readFile: proc(procTables),
    readdir: emptyReaddir,
    readlink: emptyReadlink,
  }).discover({ ownPorts });
};

describe('dev server scanner', () => {
  test('keeps other app and OpenCode servers out of the tunnel candidates', async () => {
    const { spawn } = fakeSpawn((command, args) => {
      if (command === 'ps') return '10 bun /home/u/.bun/bin/openchamber serve --foreground\n11 /usr/bin/opencode serve\n12 node /projects/openchamber/site/node_modules/vite/bin/vite.js';
      return args.includes('cwd') ? null : 'p10\ncbun\nn*:3002\np11\ncopencode\nn*:4096\np12\ncnode\nn*:5173';
    });
    const scanner = createDevServerScanner({
      spawn,
      platform: 'linux',
      readFile: proc({}),
      readdir: emptyReaddir,
      readlink: emptyReadlink,
    });
    expect((await scanner.discover()).servers.map(({ port }) => port)).toEqual([5173]);
    expect((await scanner.discover({ ownPorts: [5173] })).servers).toEqual([]);
  });

  test('finds a Windows server that listens only on IPv6 loopback', async () => {
    const { spawn } = fakeSpawn((_command, args) => (args.includes('TCP')
      ? '  TCP    127.0.0.1:3000    0.0.0.0:0    LISTENING    1'
      : '  TCP    127.0.0.1:3000    0.0.0.0:0    LISTENING    1\n  TCP    [::1]:5173    [::]:0    LISTENING    2\n  UDP    0.0.0.0:5353    *:*    3'));
    const scanner = createDevServerScanner({ spawn, platform: 'win32', readFile: proc({}) });
    expect((await scanner.discover()).servers.map(({ port }) => port).sort()).toEqual([3000, 5173]);
  });

  test('reports the folder each server runs in', async () => {
    const { spawn, calls } = fakeSpawn((_command, args) => (
      args.includes('cwd') ? ['p10', 'fcwd', 'n/Users/me/site', 'p11', 'fcwd', 'n/'].join('\n') : LISTENERS
    ));
    const scanner = createDevServerScanner({ spawn, platform: 'darwin', readFile: proc({}) });

    const result = await scanner.discover();

    expect(result.servers.map(({ port, directory }) => ({ port, directory }))).toEqual([
      { port: 5173, directory: '/Users/me/site' },
      { port: 7000, directory: '/' },
    ]);
    // One extra call for all processes together, never one per process.
    expect(calls.filter((call) => call.includes('cwd'))).toEqual(['lsof -a -d cwd -p 10,11 -F pn']);
  });

  test('still lists the servers when their folders cannot be read', async () => {
    const { spawn } = fakeSpawn((_command, args) => (args.includes('cwd') ? null : LISTENERS));
    const scanner = createDevServerScanner({ spawn, platform: 'darwin', readFile: proc({}) });

    const result = await scanner.discover();

    expect(result.servers.map((server) => server.port)).toEqual([5173, 7000]);
    expect(result.servers.every((server) => server.directory === undefined)).toBe(true);
  });
});

describe('dev-server discovery on Linux', () => {
  test('adds listeners that lsof could not see and keeps lsof metadata and folders for the rest', async () => {
    const result = await discover({
      lsofOutput: ['p10', 'cnode', 'n*:5173'].join('\n'),
      cwdOutput: ['p10', 'fcwd', 'n/project'].join('\n'),
      procTables: {
        // 5173 from the IPv4 table, and the root-owned docker-proxy on 127.0.0.1:8080.
        '/proc/net/tcp': procTable('00000000:1435', '0100007F:1F90'),
        '/proc/net/tcp6': procTable('00000000000000000000000000000000:1435'),
      },
    });

    expect(result).toEqual({
      ok: true,
      servers: [
        { port: 5173, pid: 10, command: 'node', directory: '/project', url: 'http://localhost:5173/' },
        { port: 8080, pid: null, command: '', url: 'http://localhost:8080/' },
      ],
    });
  });

  test('still drops OpenChamber listeners and ignored ports that /proc reports', async () => {
    const result = await discover({
      lsofOutput: [`p${process.pid}`, 'cnode', 'n127.0.0.1:4100'].join('\n'),
      procTables: {
        // 4100 is this process, 4096 an own port, 5432 postgres, 8080 a dev server.
        '/proc/net/tcp': procTable('0100007F:1004', '0100007F:1000', '00000000:1538', '0100007F:1F90'),
      },
      ownPorts: [4096],
    });

    expect(result.ok && result.servers.map((entry) => entry.port)).toEqual([8080]);
  });

  test('reports what one source found when the other is unavailable', async () => {
    const withoutLsof = await discover({
      lsofOutput: null,
      procTables: { '/proc/net/tcp': procTable('0100007F:1F90') },
    });
    const withoutProc = await discover({
      lsofOutput: ['p10', 'cnode', 'n*:5173'].join('\n'),
      procTables: {},
    });

    expect(withoutLsof.ok && withoutLsof.servers.map((entry) => entry.port)).toEqual([8080]);
    expect(withoutProc.ok && withoutProc.servers.map((entry) => entry.port)).toEqual([5173]);
  });

  test('reports failure, never an empty list, when neither source answers', async () => {
    expect(await discover({ lsofOutput: null, procTables: {} }))
      .toEqual({ ok: false, reason: 'no-listener-source' });
  });

  test('resolves pid, command, directory, and excludes own servers from /proc when lsof and ps are unavailable', async () => {
    const procFiles = {
      // 8EFF=36607 (preview), 0BC2=3010 (openchamber), 1F90=8080 (unreadable), 1538=5432 (ignored postgres)
      '/proc/net/tcp': procTable('0100007F:8EFF', '0100007F:0BC2', '0100007F:1F90', '0100007F:1538'),
      '/proc/200/comm': 'python\n',
      '/proc/200/cmdline': ['/opt/fda/.venv/bin/python', '-m', 'fastapi_dev_agent.engine.spa_preview_server', '--port', '36607', ''].join('\x00'),
      '/proc/300/comm': 'node\n',
      '/proc/300/cmdline': ['node', '/opt/openchamber/node_modules/.bin/openchamber', 'serve', '--port', '3010', ''].join('\x00'),
    };
    const procDirs = {
      '/proc': ['1', '200', '300', 'self'],
      '/proc/200/fd': ['0', '3'],
      '/proc/300/fd': ['4'],
    };
    const procLinks = {
      '/proc/200/fd/3': 'socket:[1]',
      '/proc/200/cwd': '/var/lib/demoso-state/fda/worktrees/app/3-5/frontend/dist',
      '/proc/300/fd/4': 'socket:[2]',
      '/proc/300/cwd': '/workspace/app',
    };
    const { spawn } = fakeSpawn(() => null);
    const scanner = createDevServerScanner({
      spawn,
      platform: 'linux',
      readFile: proc(procFiles),
      readdir: async (target) => {
        const entries = procDirs[target];
        if (!entries) throw new Error(`ENOENT: ${target}`);
        return entries;
      },
      readlink: async (target) => {
        const link = procLinks[target];
        if (!link) throw new Error(`ENOENT: ${target}`);
        return link;
      },
    });

    const result = await scanner.discover();
    expect(result).toEqual({
      ok: true,
      servers: [
        // Port 3010 (inode 2, openchamber serve) and 5432 (ignored postgres) are excluded; port 8080 stays listed.
        { port: 8080, pid: null, command: '', url: 'http://localhost:8080/' },
        {
          port: 36607,
          pid: 200,
          command: 'python',
          directory: '/var/lib/demoso-state/fda/worktrees/app/3-5/frontend/dist',
          url: 'http://localhost:36607/',
        },
      ],
    });
  });

  test('stops scanning /proc once non-ignored sockets are matched even when ignored system ports exist', async () => {
    const procFiles = {
      // 8EFF=36607 (preview), 1538=5432 (ignored postgres owned by another uid)
      '/proc/net/tcp': procTable('0100007F:8EFF', '0100007F:1538'),
      '/proc/200/comm': 'python\n',
      '/proc/200/cmdline': ['python', '-m', 'http.server', '36607', ''].join('\x00'),
    };
    const scannedFds = [];
    const { spawn } = fakeSpawn(() => null);
    const scanner = createDevServerScanner({
      spawn,
      platform: 'linux',
      readFile: proc(procFiles),
      readdir: async (target) => {
        if (target === '/proc') return ['200', '999'];
        scannedFds.push(target);
        if (target === '/proc/200/fd') return ['3'];
        return ['0', '1', '2'];
      },
      readlink: async (target) => {
        if (target === '/proc/200/fd/3') return 'socket:[1]';
        if (target === '/proc/200/cwd') return '/workspace/dist';
        throw new Error(`ENOENT: ${target}`);
      },
    });

    const result = await scanner.discover();
    expect(result).toEqual({
      ok: true,
      servers: [{ port: 36607, pid: 200, command: 'python', directory: '/workspace/dist', url: 'http://localhost:36607/' }],
    });
    expect(scannedFds).toEqual(['/proc/200/fd']);
  });
});

describe('dev-server routes', () => {
  const request = async (scanner, ownPorts = [], pages = new Map()) => {
    let handler;
    let status = 200;
    let body;
    registerDevServerRoutes({ get: (_path, callback) => { handler = callback; } }, {
      scanner,
      getOwnPorts: () => ownPorts,
      pageProber: { describe: async () => pages },
    });
    const response = {
      status(code) { status = code; return response; },
      json(value) { body = value; },
    };
    await handler({}, response);
    return { status, body };
  };

  test('passes own ports to the scanner and returns its servers', async () => {
    const servers = [{ port: 5173, pid: null, command: '', url: 'http://localhost:5173/' }];
    expect(await request({
      discover: async (options) => {
        expect(options).toEqual({ ownPorts: [4096] });
        return { ok: true, servers };
      },
    }, [4096])).toEqual({ status: 200, body: { servers } });
  });

  test('adds what each port serves, and nothing for a port that has not answered yet', async () => {
    const servers = [
      { port: 5173, pid: 10, command: 'node', url: 'http://localhost:5173/' },
      { port: 7000, pid: 11, command: 'ControlCenter', url: 'http://localhost:7000/' },
      { port: 8080, pid: 12, command: 'java', url: 'http://localhost:8080/' },
    ];
    const pages = new Map([[5173, { title: 'My app', icon: null }], [7000, null]]);
    expect(await request({ discover: async () => ({ ok: true, servers }) }, [], pages)).toEqual({
      status: 200,
      body: {
        servers: [
          { ...servers[0], page: { title: 'My app', icon: null } },
          { ...servers[1], page: null },
          servers[2],
        ],
      },
    });
  });

  test('reports a failed scan as unavailable', async () => {
    expect(await request({ discover: async () => ({ ok: false, reason: 'no-listener-source' }) }))
      .toEqual({
        status: 503,
        body: { error: 'Port discovery is unavailable', reason: 'no-listener-source' },
      });
  });

  test.each([
    [new Error('scan failed'), 'scan failed'],
    [{ message: 'plain error' }, 'plain error'],
    [{ message: 42 }, 42],
    [Object.create({ message: 'inherited error' }), 'inherited error'],
    [new Proxy({}, { get: () => 'proxy error', has: () => false }), 'proxy error'],
    [{ message: '' }, 'Port discovery failed'],
    ['scan failed', 'Port discovery failed'],
    [null, 'Port discovery failed'],
    [undefined, 'Port discovery failed'],
  ])('preserves the response for thrown value %p', async (error, message) => {
    expect(await request({ discover: async () => { throw error; } }))
      .toEqual({ status: 500, body: { error: message } });
  });
});
