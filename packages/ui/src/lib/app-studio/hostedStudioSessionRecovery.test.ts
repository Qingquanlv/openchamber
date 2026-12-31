import { describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { OpencodeApiError, opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { clearLastActiveSession, persistLastActiveSession } from '@/sync/last-session-cache';
import { useSessionUIStore } from '@/sync/session-ui-store';
import {
  recoverHostedStudioMissingDirectory,
  relocateHostedStudioSessionIfDirectoryMissing,
  resolveHostedStudioProjectRoot,
  useHostedStudioAutoOpenDraft,
  type HostedStudioRelocationDeps,
} from './hostedStudioSessionRecovery';

const WORKTREE = '/var/lib/demoso-state/fda/worktrees/app/slice-28fa3228';
const PROJECT = '/workspace/app';

const makeSession = (id: string, overrides: Partial<Session> = {}): Session => ({
  id,
  projectID: 'proj-app',
  title: id,
  directory: WORKTREE,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  ...overrides,
});

const setup = (options: {
  sessions: Session[];
  availability: Record<string, 'available' | 'missing' | 'unknown'>;
  currentDirectory?: string;
  busyIds?: string[];
  windowed?: boolean;
  failMoveFor?: Record<string, Error>;
  runtimeStaysCurrent?: boolean;
  placedDirectory?: string;
}) => {
  const moves: Array<{ id: string; from: string; to: string }> = [];
  const refreshed: string[] = [];
  const busy = new Set(options.busyIds ?? []);
  let currentDirectory = options.currentDirectory ?? WORKTREE;
  let lineageLoads = 0;

  const deps: HostedStudioRelocationDeps = {
    getActiveSessions: () => options.sessions,
    getDirectoryAvailability: async (directory) => options.availability[directory] ?? 'unknown',
    areChildrenWindowed: () => options.windowed === true,
    ensureLineageLoaded: async () => {
      lineageLoads += 1;
      return true;
    },
    isSessionBusy: (id) => busy.has(id),
    moveSession: async (moved, from, to) => {
      const error = options.failMoveFor?.[moved.id];
      if (error) throw error;
      moves.push({ id: moved.id, from, to });
      return options.placedDirectory ?? to;
    },
    getCurrentDirectory: () => currentDirectory,
    setCurrentDirectory: (directory) => {
      currentDirectory = directory;
    },
    refreshMovedDirectory: async (directory) => {
      refreshed.push(directory);
    },
    captureRuntime: () => () => options.runtimeStaysCurrent !== false,
    getRuntimeKey: () => 'test-runtime',
  };

  return {
    deps,
    moves,
    refreshed,
    getCurrentDirectory: () => currentDirectory,
    getLineageLoads: () => lineageLoads,
  };
};

describe('hostedStudioSessionRecovery', () => {
  test('resolveHostedStudioProjectRoot skips external worktree entries in favor of the main app project', () => {
    expect(
      resolveHostedStudioProjectRoot(
        [
          { id: 'wt', path: '/var/lib/demoso-state/fda/worktrees/app/slice-1' },
          { id: 'main', path: '/workspace/app' },
        ],
        'wt',
      ),
    ).toBe('/workspace/app');
  });

  test('moves a session and its descendants in a deleted worktree deepest-first and heals currentDirectory', async () => {
    const root = makeSession('root');
    const child = makeSession('child', { parentID: 'root' });
    const grandchild = makeSession('grandchild', { parentID: 'child' });
    const elsewhere = makeSession('elsewhere', { parentID: 'root', directory: '/workspace/other' });
    const ctx = setup({
      sessions: [root, child, grandchild, elsewhere],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' },
      windowed: true,
    });

    const result = await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, ctx.deps);
    expect(result).toEqual({ outcome: 'moved', directory: PROJECT });
    expect(ctx.getLineageLoads()).toBe(1);
    expect(ctx.moves).toEqual([
      { id: 'grandchild', from: WORKTREE, to: PROJECT },
      { id: 'child', from: WORKTREE, to: PROJECT },
      { id: 'root', from: WORKTREE, to: PROJECT },
    ]);
    expect(ctx.getCurrentDirectory()).toBe(PROJECT);
    expect(ctx.refreshed).toEqual([PROJECT]);
  });

  test('leaves sessions untouched when source directory is available or unknown, or target is unavailable', async () => {
    const root = makeSession('root');
    const available = setup({
      sessions: [root],
      availability: { [WORKTREE]: 'available', [PROJECT]: 'available' },
    });
    expect(await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, available.deps)).toEqual({
      outcome: 'kept',
    });

    const unknown = setup({
      sessions: [root],
      availability: { [PROJECT]: 'available' },
    });
    expect(await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, unknown.deps)).toEqual({
      outcome: 'unknown',
    });

    const unknownTarget = setup({
      sessions: [root],
      availability: { [WORKTREE]: 'missing' },
    });
    expect(await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, unknownTarget.deps)).toEqual({
      outcome: 'unknown',
    });

    const missingTarget = setup({
      sessions: [root],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'missing' },
    });
    expect(await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, missingTarget.deps)).toEqual({
      outcome: 'kept',
    });
    expect([...available.moves, ...unknown.moves, ...unknownTarget.moves, ...missingTarget.moves]).toEqual([]);
  });

  test('refuses to relocate while the root or a descendant is busy', async () => {
    const root = makeSession('root');
    const child = makeSession('child', { parentID: 'root' });
    const ctx = setup({
      sessions: [root, child],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' },
      busyIds: ['child'],
    });

    expect(await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, ctx.deps)).toEqual({
      outcome: 'busy',
    });
    expect(ctx.moves).toEqual([]);
  });

  test('skips an already-deleted 404 child session and still moves the root session', async () => {
    const root = makeSession('root');
    const child = makeSession('child', { parentID: 'root' });
    const notFoundError = new OpencodeApiError('session.move', 'Session not found', { status: 404 });
    const ctx = setup({
      sessions: [root, child],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' },
      failMoveFor: { child: notFoundError },
    });

    expect(await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, ctx.deps)).toEqual({
      outcome: 'moved',
      directory: PROJECT,
    });
    expect(ctx.moves).toEqual([{ id: 'root', from: WORKTREE, to: PROJECT }]);
  });

  test('reports failure when moving the root session fails', async () => {
    const root = makeSession('root');
    const ctx = setup({
      sessions: [root],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' },
      failMoveFor: { root: new Error('server rejected move') },
    });

    const result = await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, ctx.deps);
    expect(result.outcome).toBe('failed');
    if (result.outcome === 'failed') {
      expect(result.error.message).toBe('server rejected move');
    }
    expect(ctx.getCurrentDirectory()).toBe(WORKTREE);
  });

  test('deduplicates concurrent relocation attempts for the same session and worktree', async () => {
    const root = makeSession('root');
    let releaseMove!: () => void;
    const moveGate = new Promise<void>((resolve) => {
      releaseMove = resolve;
    });
    const ctx = setup({
      sessions: [root],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' },
    });
    const baseMove = ctx.deps.moveSession;
    ctx.deps.moveSession = async (moved, from, to, isCurrent) => {
      await moveGate;
      return baseMove(moved, from, to, isCurrent);
    };

    const first = relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, ctx.deps);
    const second = relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, ctx.deps);
    releaseMove();
    const [r1, r2] = await Promise.all([first, second]);
    expect(r1).toEqual({ outcome: 'moved', directory: PROJECT });
    expect(r2).toEqual({ outcome: 'moved', directory: PROJECT });
    expect(ctx.moves).toHaveLength(1);
  });

  test('aborts relocation cleanly when runtime switches mid-flight', async () => {
    const root = makeSession('root');
    const ctx = setup({
      sessions: [root],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' },
      runtimeStaysCurrent: false,
    });

    expect(await relocateHostedStudioSessionIfDirectoryMissing(root, PROJECT, ctx.deps)).toEqual({
      outcome: 'kept',
    });
    expect(ctx.moves).toEqual([]);
  });

  test('recoverHostedStudioMissingDirectory heals a missing currentDirectory back to project root only', async () => {
    const missingCtx = setup({
      sessions: [],
      availability: { [WORKTREE]: 'missing', [PROJECT]: 'available' },
      currentDirectory: WORKTREE,
    });
    expect(await recoverHostedStudioMissingDirectory(WORKTREE, PROJECT, missingCtx.deps)).toBe(true);
    expect(missingCtx.getCurrentDirectory()).toBe(PROJECT);

    const existingCtx = setup({
      sessions: [],
      availability: { [WORKTREE]: 'available', [PROJECT]: 'available' },
      currentDirectory: WORKTREE,
    });
    expect(await recoverHostedStudioMissingDirectory(WORKTREE, PROJECT, existingCtx.deps)).toBe(false);
    expect(existingCtx.getCurrentDirectory()).toBe(WORKTREE);

    const unknownCtx = setup({
      sessions: [],
      availability: { [PROJECT]: 'available' },
      currentDirectory: WORKTREE,
    });
    expect(await recoverHostedStudioMissingDirectory(WORKTREE, PROJECT, unknownCtx.deps)).toBe(false);
    expect(unknownCtx.getCurrentDirectory()).toBe(WORKTREE);
  });
});

const HOSTED_STUDIO_URL = 'https://12345678-1234-4234-9234-123456789012-studio.home.example.test/';
const PORTAL_URL = 'https://portal.example.com/';

async function flushAsync() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function withHookTestEnv(
  url: string,
  run: (ctx: {
    render: (element: React.ReactElement | null) => Promise<void>;
    spies: Array<{ mockRestore: () => void }>;
  }) => Promise<void>,
) {
  const dom = new Window({ url });
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    history: dom.history,
    localStorage: dom.localStorage,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    Node: dom.Node,
    Event: dom.Event,
    MutationObserver: dom.MutationObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const prevSessions = useGlobalSessionsStore.getState();
  const prevProjects = useProjectsStore.getState();
  const prevUi = useSessionUIStore.getState();
  const spies: Array<{ mockRestore: () => void }> = [];
  const runtimeKey = getRuntimeKey();
  try {
    await run({
      render: async (element) => {
        await act(async () => {
          root.render(element);
        });
      },
      spies,
    });
  } finally {
    await act(async () => {
      root.unmount();
    });
    for (const spy of spies) spy.mockRestore();
    clearLastActiveSession(runtimeKey);
    useGlobalSessionsStore.setState(prevSessions, true);
    useProjectsStore.setState(prevProjects, true);
    useSessionUIStore.setState(prevUi, true);
    await dom.happyDOM.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

describe('useHostedStudioAutoOpenDraft', () => {
  test('restores the admitted primary session (preferring saved last active session)', async () => {
    await withHookTestEnv(HOSTED_STUDIO_URL, async ({ render }) => {
      const runtimeKey = getRuntimeKey();
      const first = makeSession('ses_first', { directory: PROJECT, time: { created: 2, updated: 2 } });
      const saved = makeSession('ses_saved', { directory: PROJECT, time: { created: 1, updated: 1 } });
      persistLastActiveSession(runtimeKey, { sessionId: saved.id, directory: PROJECT });
      const selected: Array<{ id: string | null; dir: string | null }> = [];
      const openedDrafts: Array<unknown> = [];

      useProjectsStore.setState({
        projects: [{ id: 'proj-app', path: PROJECT }],
        activeProjectId: 'proj-app',
        hasServerSnapshot: true,
        serverSnapshotFailed: false,
      });
      useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionDirectory: null,
        availableWorktreesByProject: new Map(),
        newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: false },
        setCurrentSession: (id, dir) => {
          selected.push({ id, dir: dir ?? null });
          useSessionUIStore.setState({ currentSessionId: id, currentSessionDirectory: dir ?? null });
        },
      });
      useGlobalSessionsStore.getState().applySnapshot([first, saved], [], 'ready');
      useGlobalSessionsStore.setState({ hasLoaded: true });

      let returnValue: boolean | null = null;
      const Probe = () => {
        returnValue = useHostedStudioAutoOpenDraft({
          autoOpenDraft: true,
          liveSessionId: null,
          openNewSessionDraft: (options) => {
            openedDrafts.push(options);
          },
        });
        return null;
      };

      await render(React.createElement(Probe));
      await flushAsync();

      expect(returnValue).toBe(true);
      expect(selected).toEqual([{ id: 'ses_saved', dir: PROJECT }]);
      expect(openedDrafts).toEqual([]);
    });
  });

  test('relocates a missing worktree directory to hostedProjectRoot before selecting', async () => {
    await withHookTestEnv(HOSTED_STUDIO_URL, async ({ render, spies }) => {
      const merged = makeSession('ses_merged', { directory: WORKTREE });
      const events: string[] = [];
      const availSpy = spyOn(opencodeClient, 'getDirectoryAvailability').mockImplementation(
        async (dir: string) => (dir === WORKTREE ? 'missing' : dir === PROJECT ? 'available' : 'unknown'),
      );
      const moveSpy = spyOn(opencodeClient, 'moveSession').mockImplementation(async () => {
        events.push('move');
      });
      const selected: Array<{ id: string | null; dir: string | null }> = [];
      spies.push(availSpy, moveSpy);

      useProjectsStore.setState({
        projects: [{ id: 'proj-app', path: PROJECT }],
        activeProjectId: 'proj-app',
        hasServerSnapshot: true,
        serverSnapshotFailed: false,
      });
      useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionDirectory: null,
        availableWorktreesByProject: new Map(),
        newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: false },
        setCurrentSession: (id, dir) => {
          events.push('select');
          selected.push({ id, dir: dir ?? null });
          useSessionUIStore.setState({ currentSessionId: id, currentSessionDirectory: dir ?? null });
        },
      });
      useGlobalSessionsStore.getState().applySnapshot([merged], [], 'ready');
      useGlobalSessionsStore.setState({ hasLoaded: true });

      const Probe = () => {
        useHostedStudioAutoOpenDraft({
          autoOpenDraft: true,
          liveSessionId: null,
          openNewSessionDraft: () => undefined,
        });
        return null;
      };

      await render(React.createElement(Probe));
      await flushAsync();

      expect(moveSpy).toHaveBeenCalledTimes(1);
      expect(moveSpy.mock.calls[0]).toEqual([
        'ses_merged',
        PROJECT,
        { fromDirectory: WORKTREE },
      ]);
      expect(events).toEqual(['move', 'select']);
      expect(selected).toEqual([{ id: 'ses_merged', dir: PROJECT }]);
    });
  });

  test('opens a draft pinned to hostedProjectRoot when no sessions exist', async () => {
    await withHookTestEnv(HOSTED_STUDIO_URL, async ({ render }) => {
      const openedDrafts: Array<unknown> = [];
      useProjectsStore.setState({
        projects: [{ id: 'proj-app', path: PROJECT }],
        activeProjectId: 'proj-app',
        hasServerSnapshot: true,
        serverSnapshotFailed: false,
      });
      useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionDirectory: null,
        newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: false },
      });
      useGlobalSessionsStore.getState().applySnapshot([], [], 'ready');
      useGlobalSessionsStore.setState({ hasLoaded: true });

      const Probe = () => {
        useHostedStudioAutoOpenDraft({
          autoOpenDraft: true,
          liveSessionId: null,
          openNewSessionDraft: (options) => {
            openedDrafts.push(options);
          },
        });
        return null;
      };

      await render(React.createElement(Probe));
      await flushAsync();

      expect(openedDrafts).toEqual([{ automatic: true, directoryOverride: PROJECT }]);
    });
  });

  test('is a no-op returning false when !isHostedStudio', async () => {
    await withHookTestEnv(PORTAL_URL, async ({ render }) => {
      const openedDrafts: Array<unknown> = [];
      const selected: Array<unknown> = [];
      useProjectsStore.setState({
        projects: [{ id: 'proj-app', path: PROJECT }],
        activeProjectId: 'proj-app',
        hasServerSnapshot: true,
        serverSnapshotFailed: false,
      });
      useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionDirectory: null,
        newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: false },
        setCurrentSession: (id, dir) => {
          selected.push({ id, dir: dir ?? null });
        },
      });
      useGlobalSessionsStore.getState().applySnapshot([], [], 'ready');
      useGlobalSessionsStore.setState({ hasLoaded: true });

      let returnValue: boolean | null = null;
      const Probe = () => {
        returnValue = useHostedStudioAutoOpenDraft({
          autoOpenDraft: true,
          liveSessionId: null,
          openNewSessionDraft: (options) => {
            openedDrafts.push(options);
          },
        });
        return null;
      };

      await render(React.createElement(Probe));
      await flushAsync();

      expect(returnValue).toBe(false);
      expect(openedDrafts).toEqual([]);
      expect(selected).toEqual([]);
    });
  });
});
