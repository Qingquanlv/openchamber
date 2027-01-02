import { beforeEach, describe, expect, test } from 'bun:test';
import { z } from 'zod';
import { opencodeClient } from '@/lib/opencode/client';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { ChildStoreManager } from '@/sync/child-store';
import { setSyncRefs } from '@/sync/sync-refs';
import { directoryEnvironment } from './test-support/directoryEnvironment';
import { buildProjectRequirementTree } from '@/components/app-studio/sidebar/projectRequirementModel';
import { useProjectsStore } from './useProjectsStore';
import { useDirectoryStore } from './useDirectoryStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';

const env = directoryEnvironment();
// Register runtime change listeners against the test window.
const { useAppStudioStore } = await import('./useAppStudioStore');

describe('useAppStudioStore', () => {
  const project = { projectId: 'proj-shop', projectDirectory: '/workspace/shop-app' };
  const prompts: string[] = [];
  const intakes: unknown[] = [];
  let modelText: string;
  let modelStatus: number;
  let archivedTitle: string;

  beforeEach(() => {
    prompts.length = intakes.length = 0;
    modelText = 'feature';
    modelStatus = 200;
    archivedTitle = '';
    useAppStudioStore.getState().resetStudioStateForTests();
    env.storage.clear();
    env.respond(async (url, init) => {
      if (url.pathname === '/api/git/toplevel') return Response.json({ root: '/workspace/shop-app', prefix: '' });
      if (url.pathname === '/api/fs/home') {
        return Response.json({ home: '/workspace', chatsRoot: '/workspace/chats' });
      }
      if (url.pathname === '/api/fs/directory-stats') {
        return Response.json({ results: [] });
      }
      if (url.pathname === '/api/fda/projects/requirements') {
        return Response.json({
          schema_version: '1',
          project_dir: '/workspace/shop-app',
          project_name: 'shop-app',
          worktrees_bucket: '/workspace/.worktrees/shop-app',
          active: [
            {
              slice_id: 'cart-coupon',
              title: '购物车优惠券',
              requirement: '增加购物车优惠券',
              track: 'feature',
              scope: 'fullstack',
              status: 'preview_ready',
              lifecycle: 'verified',
              worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
              branch: 'slice/cart-coupon',
              main_session_id: 'ses-cart-main',
              preview_ready: true,
              preview_dirty: false,
              fast_verify_passed: true,
              deep_acceptance_passed: false,
              archived: false,
            },
          ],
          archived: archivedTitle ? [{
            slice_id: 'login', title: archivedTitle, scope: 'fullstack', status: 'finalized',
            lifecycle: 'finalized', worktree_dir: '/private/login', branch: 'slice/login', archived: true,
          }] : [],
        });
      }
      if (url.pathname === '/api/small-model/generate') {
        const request = z.object({ prompt: z.string(), directory: z.string() }).parse(JSON.parse(String(init?.body)));
        expect(request.directory).toBe(project.projectDirectory);
        prompts.push(request.prompt);
        return Response.json({ text: modelText }, { status: modelStatus });
      }
      if (url.pathname === '/api/fda/studio/slices/intake') {
        const body = z.object({ track: z.string(), first_message: z.string() }).parse(JSON.parse(String(init?.body)));
        intakes.push(body);
        return Response.json({
          ok: true,
          slice_id: 'wishlist',
          title: '增加商品收藏夹',
          scope: 'fullstack',
          track: body.track,
          worktree_dir: '/workspace/.worktrees/shop-app/wishlist',
          draft_intent_path: '.fda/drafts/wishlist/intent.json',
          draft_c4_path: '.fda/drafts/wishlist/intent.c4',
        });
      }
      return Response.json({ ok: true });
    });
  });

  test('restores the previous Tests tab inside Insights and remembers that selection on reload', () => {
    const { merge, partialize } = useAppStudioStore.persist.getOptions();
    const initial = useAppStudioStore.getInitialState();
    const restored = merge?.({ activeStageTab: 'tests' }, initial);
    expect(restored?.activeStageTab).toBe('insights');
    expect(restored?.activeInsightsSection).toBe('tests');

    const store = useAppStudioStore.getState();
    store.setActiveInsightsSection('tests');
    const saved = partialize?.(useAppStudioStore.getState());
    expect(merge?.(saved, initial)?.activeInsightsSection).toBe('tests');
    store.setActiveStageTab('preview');
    expect(merge?.(partialize?.(useAppStudioStore.getState()), initial)?.activeStageTab).toBe('preview');
    expect(merge?.({ activeStageTab: 'unknown' }, initial)?.activeStageTab).toBe('preview');
  });

  test('selecting a requirement atomically updates activeTargetDirectory, activeSliceId, and currentSessionId', async () => {
    useProjectsStore.setState({
      projects: [{ id: 'proj-shop', path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: 'proj-shop',
    });

    const store = useAppStudioStore.getState();
    store.selectRequirement({
      kind: 'requirement',
      sliceId: 'cart-coupon',
      title: '购物车优惠券',
      requirement: '增加购物车优惠券',
      track: 'feature',
      scope: 'fullstack',
      status: 'preview_ready',
      lifecycle: 'verified',
      projectId: 'proj-shop',
      projectDirectory: '/workspace/shop-app',
      worktreeDir: '/workspace/.worktrees/shop-app/cart-coupon',
      branch: 'slice/cart-coupon',
      sessionId: 'ses-cart-main',
      previewReady: true,
      previewDirty: false,
      fastVerifyPassed: true,
      deepAcceptancePassed: false,
      startedAt: null,
      terminalAt: null,
      archived: false,
    });

    expect(useAppStudioStore.getState().activeTargetDirectory).toBe('/workspace/.worktrees/shop-app/cart-coupon');
    expect(useAppStudioStore.getState().activeSliceId).toBe('cart-coupon');
    expect(useAppStudioStore.getState().activeChatScopeKind).toBe('requirement');
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses-cart-main');
    expect(useDirectoryStore.getState().currentDirectory).toBe('/workspace/.worktrees/shop-app/cart-coupon');

    store.selectGlobalChat({
      projectId: 'proj-shop',
      projectDirectory: '/workspace/shop-app',
      sessionId: 'ses-global-main',
    });
    expect(useAppStudioStore.getState().activeTargetDirectory).toBe('/workspace/shop-app');
    expect(useAppStudioStore.getState().activeSliceId).toBeNull();
    expect(useAppStudioStore.getState().activeChatScopeKind).toBe('global-chat');
    expect(useSessionUIStore.getState().currentSessionId).toBe('ses-global-main');
    expect(useProjectsStore.getState().projects.map((p) => p.id)).toEqual(['proj-shop']);
  });

  test('restores the selected worktree when one host conversation drives two FDA requirements', async () => {
    const project = { id: 'proj-shop', path: '/workspace/shop-app', label: 'shop-app' };
    useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
    const store = useAppStudioStore.getState();
    await store.loadProjectRequirements(project.path);
    const groups = buildProjectRequirementTree([project], [], useAppStudioStore.getState().requirementsByProject);
    const current = groups[0].activeRequirements[0];
    const old = { ...current, sliceId: 'previous', worktreeDir: '/workspace/.worktrees/shop-app/previous' };
    const shared = [{ ...groups[0], activeRequirements: [old, current] }];
    store.selectRequirement(current);
    store.setPreviewPath('/catalog');
    useAppStudioStore.setState({ activeSliceId: null, activeTargetDirectory: null });
    store.syncScopeFromDirectory(old.worktreeDir, shared, { currentSessionId: current.sessionId });
    expect(useAppStudioStore.getState().activeSliceId).toBe(current.sliceId);
    expect(useAppStudioStore.getState().activeTargetDirectory).toBe(current.worktreeDir);
    expect(useAppStudioStore.getState().previewPath).toBe('/catalog');
    const archived = [{ ...groups[0], activeRequirements: [old], archivedRequirements: [{ ...current, archived: true }] }];
    store.syncScopeFromDirectory(old.worktreeDir, archived, { currentSessionId: current.sessionId });
    expect(useAppStudioStore.getState().activeSliceId).toBe(current.sliceId);
    store.syncScopeFromDirectory(project.path, shared, { currentSessionId: 'ses-unrelated' });
    expect(useAppStudioStore.getState().activeSliceId).toBeNull();
    store.selectGlobalChat({ projectId: project.id, projectDirectory: project.path, sessionId: current.sessionId });
    store.syncScopeFromDirectory(project.path, shared, { currentSessionId: current.sessionId });
    expect(useAppStudioStore.getState().activeSliceId).toBeNull();
  });

  test('loadProjectRequirements keeps external worktrees out of top-level projects and syncScopeFromDirectory follows host switches', async () => {
    useProjectsStore.setState({
      projects: [{ id: 'proj-shop', path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: 'proj-shop',
    });

    const store = useAppStudioStore.getState();
    const tree = await store.loadProjectRequirements('/workspace/shop-app');
    expect(tree?.active).toHaveLength(1);
    expect(useProjectsStore.getState().projects.map((p) => p.id)).toEqual(['proj-shop']);

    const groups = buildProjectRequirementTree(
      useProjectsStore.getState().projects,
      [],
      useAppStudioStore.getState().requirementsByProject,
    );
    store.syncScopeFromDirectory('/workspace/.worktrees/shop-app/cart-coupon', groups);
    expect(useAppStudioStore.getState().activeSliceId).toBe('cart-coupon');
    expect(useAppStudioStore.getState().activeChatScopeKind).toBe('requirement');

    store.syncScopeFromDirectory('/workspace/shop-app', groups);
    expect(useAppStudioStore.getState().activeSliceId).toBeNull();
    expect(useAppStudioStore.getState().activeChatScopeKind).toBe('global-chat');
  });

  for (const [firstMessage, history, track] of [
    ['验收条件：金额非法时返回 HTTP 422', '', 'feature'],
    ['新增的登录页打开后返回 HTTP 500', '登录页已上线', 'bugfix'],
  ]) {
    test(`passes the host decision for ${firstMessage} to intake`, async () => {
      archivedTitle = history;
      modelText = track + '\n';
      const result = await useAppStudioStore.getState().createRequirementFromMessage({ ...project, firstMessage });
      expect(prompts).toHaveLength(1);
      expect(prompts[0]).toContain(firstMessage);
      expect(prompts[0]).toContain('购物车优惠券');
      if (history) expect(prompts[0]).toContain(history);
      expect(prompts[0]).not.toContain('/private/');
      expect(prompts[0]).not.toContain('ses-cart-main');
      expect(intakes).toEqual([{ track, first_message: firstMessage }]);
      expect(result?.track).toBe(track);
    });
  }

  test('includes only visible text from the promoted conversation in this project', async () => {
    const stores = new ChildStoreManager();
    const sdk = opencodeClient.getSdkClient();
    setSyncRefs(sdk, stores, '/other');
    try {
      const sessionID = 'chat';
      const messageID = 'msg';
      const base = { sessionID, messageID };
      for (const directory of [project.projectDirectory, '/other']) {
        stores.ensureChild(directory, { bootstrap: false }).setState({
          message: { chat: [{ id: messageID, sessionID, role: 'user', time: { created: 1 } }] },
          part: { msg: [
            { ...base, id: 'text', type: 'text', text: directory === '/other' ? 'unrelated' : '正在定义金额校验规则' },
            { ...base, id: 'reason', type: 'reasoning', text: 'hidden', time: { start: 1 } },
          ] },
        });
      }
      await useAppStudioStore.getState().createRequirementFromMessage({
        ...project, firstMessage: '验收条件：金额非法时返回 HTTP 422', sourceSessionId: sessionID,
      });
      expect(prompts[0]).toContain('正在定义金额校验规则');
      expect(prompts[0]).not.toContain('unrelated');
      expect(prompts[0]).not.toContain('hidden');
      expect(intakes).toHaveLength(1);
    } finally {
      stores.disposeAll();
      setSyncRefs(sdk, new ChildStoreManager(), '');
    }
  });

  test('an explicit track bypasses the model', async () => {
    const firstMessage = '修复登录页 500';
    const result = await useAppStudioStore.getState().createRequirementFromMessage({
      ...project, firstMessage, track: 'refactor',
    });
    expect(prompts).toHaveLength(0);
    expect(intakes).toEqual([{ track: 'refactor', first_message: firstMessage }]);
    expect(result?.track).toBe('refactor');
  });

  for (const [status, text] of [[200, 'probably bugfix'], [503, 'feature']] as const) {
    test(`does not start a workflow for an unusable model response (${status})`, async () => {
      modelStatus = status;
      modelText = text;
      const result = await useAppStudioStore.getState().createRequirementFromMessage({
        ...project, firstMessage: 'GET /orders always returns HTTP 500',
      });
      expect(result).toBeNull();
      expect(prompts).toHaveLength(1);
      expect(intakes).toEqual([]);
      expect(useAppStudioStore.getState().createRequirementError).toBeTruthy();
      expect(useAppStudioStore.getState().creatingRequirement).toBe(false);
    });
  }

  test('does not treat a failed history read as an empty project', async () => {
    const requests: string[] = [];
    env.respond(async (url) => {
      requests.push(url.pathname);
      return Response.json({ error: 'offline' }, { status: 503 });
    });
    const node = await useAppStudioStore.getState().createRequirementFromMessage({ ...project, firstMessage: '新需求' });
    expect(node).toBeNull();
    expect(requests).toEqual(['/api/fda/projects/requirements']);
    expect(useAppStudioStore.getState().createRequirementError).toBeTruthy();
  });

  test('discards a classification after switching runtimes', async () => {
    const previous = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    await useAppStudioStore.getState().loadProjectRequirements(project.projectDirectory);
    const requests: string[] = [];
    env.respond(async (url) => {
      requests.push(url.pathname);
      if (url.pathname === '/api/small-model/generate') {
        switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'other' });
      }
      return Response.json({ text: 'bugfix' });
    });
    try {
      const node = await useAppStudioStore.getState().createRequirementFromMessage({ ...project, firstMessage: '登录失败' });
      expect(node).toBeNull();
      expect(requests).toContain('/api/small-model/generate');
      expect(requests).not.toContain('/api/fda/studio/slices/intake');
      expect(useAppStudioStore.getState().creatingRequirement).toBe(false);
    } finally {
      switchRuntimeEndpoint(previous);
    }
  });

  test('createRequirementFromMessage calls intake endpoint and opens new requirement scope', async () => {
    useProjectsStore.setState({
      projects: [{ id: 'proj-shop', path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: 'proj-shop',
    });

    const created = await useAppStudioStore.getState().createRequirementFromMessage({
      projectId: 'proj-shop',
      projectDirectory: '/workspace/shop-app',
      firstMessage: '增加商品收藏夹',
    });

    expect(created).not.toBeNull();
    expect(created?.sliceId).toBe('wishlist');
    expect(useAppStudioStore.getState().activeSliceId).toBe('wishlist');
    expect(useAppStudioStore.getState().activeTargetDirectory).toBe('/workspace/.worktrees/shop-app/wishlist');
    expect(useSessionUIStore.getState().newSessionDraft.open).toBe(true);
    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe(
      '/workspace/.worktrees/shop-app/wishlist',
    );
    expect(useInputStore.getState().pendingInputText).toBeNull();
    expect(useInputStore.getState().pendingDraftSubmit).toEqual({
      draftId: useSessionUIStore.getState().newSessionDraft.draftId,
      text: '增加商品收藏夹',
    });
    let bound = false;
    env.respond(async (url) => {
      if (url.pathname === '/api/git/toplevel') return Response.json({ root: '/workspace/shop-app', prefix: '' });
      expect(url.pathname).toBe('/api/fda/studio/slices/wishlist/main-session');
      bound = true;
      return Response.json({ slice_id: 'wishlist', worktree_dir: '/workspace/.worktrees/shop-app/wishlist', main_session_id: 'new-session' });
    });
    await useSessionUIStore.getState().newSessionDraft.beforeFirstPrompt?.('new-session', '/workspace/.worktrees/shop-app/wishlist');
    expect(bound).toBe(true);
    await env.settle();
  });

  test('syncScopeFromDirectory keeps global-chat on non-git wt_dir collision and clears stale slice on scratch chats', () => {
    useProjectsStore.setState({
      projects: [{ id: 'proj-nongit', path: '/workspace/non-git-app', label: 'non-git-app' }],
      activeProjectId: 'proj-nongit',
    });

    const groups = buildProjectRequirementTree(
      [{ id: 'proj-nongit', path: '/workspace/non-git-app', label: 'non-git-app' }],
      [
        {
          id: 'ses-global-main',
          directory: '/workspace/non-git-app',
          title: '全局样式',
          time: { created: 100, updated: 200 },
        },
      ],
      {
        '/workspace/non-git-app': {
          schema_version: '1',
          project_dir: '/workspace/non-git-app',
          project_name: 'non-git-app',
          worktrees_bucket: '/workspace/.worktrees/non-git-app',
          active: [
            {
              slice_id: 'notes-ui',
              title: '便签面板',
              requirement: '添加便签',
              track: 'feature',
              scope: 'frontend',
              status: 'preview_ready',
              lifecycle: 'verified',
              worktree_dir: '/workspace/non-git-app',
              branch: 'slice/notes-ui',
              main_session_id: 'ses-notes-main',
              prototype_ready: false,
              preview_ready: true,
              preview_dirty: false,
              fast_verify_passed: true,
              deep_acceptance_passed: false,
              archived: false,
            },
          ],
          archived: [],
        },
      },
    );

    const store = useAppStudioStore.getState();
    store.selectGlobalChat({
      projectId: 'proj-nongit',
      projectDirectory: '/workspace/non-git-app',
      sessionId: 'ses-global-main',
    });
    store.syncScopeFromDirectory('/workspace/non-git-app', groups, { currentSessionId: 'ses-global-main' });
    expect(useAppStudioStore.getState().activeChatScopeKind).toBe('global-chat');
    expect(useAppStudioStore.getState().activeSliceId).toBeNull();

    const notesReq = groups[0].activeRequirements[0];
    store.selectRequirement(notesReq);
    store.syncScopeFromDirectory('/workspace/non-git-app', groups);
    expect(useAppStudioStore.getState().activeChatScopeKind).toBe('requirement');
    expect(useAppStudioStore.getState().activeSliceId).toBe('notes-ui');

    store.syncScopeFromDirectory('/workspace/chats/scratch-42', groups);
    expect(useAppStudioStore.getState().activeSliceId).toBeNull();
    expect(useAppStudioStore.getState().activeChatScopeKind).toBe('global-chat');
    expect(useAppStudioStore.getState().activeTargetDirectory).toBe('/workspace/chats/scratch-42');
    expect(useAppStudioStore.getState().activeProjectId).toBeNull();
    expect(useAppStudioStore.getState().activeRequirementTitle).toBeNull();
  });

  test('isolates previewPathByScope across different projects sharing the same sliceId', () => {
    useProjectsStore.setState({
      projects: [
        { id: 'proj-a', path: '/workspace/app-a', label: 'app-a' },
        { id: 'proj-b', path: '/workspace/app-b', label: 'app-b' },
      ],
      activeProjectId: 'proj-a',
    });

    const store = useAppStudioStore.getState();
    const makeReq = (projectId: string, projectDirectory: string, worktreeDir: string) => ({
      kind: 'requirement' as const,
      sliceId: 'cart-coupon',
      title: '购物车优惠券',
      requirement: '优惠券',
      track: 'feature' as const,
      scope: 'fullstack' as const,
      status: 'preview_ready' as const,
      lifecycle: 'verified',
      projectId,
      projectDirectory,
      worktreeDir,
      branch: 'slice/cart-coupon',
      sessionId: null,
      previewReady: true,
      previewDirty: false,
      fastVerifyPassed: true,
      deepAcceptancePassed: false,
      startedAt: null,
      terminalAt: null,
      archived: false,
    });

    const reqA = makeReq('proj-a', '/workspace/app-a', '/workspace/.worktrees/app-a/cart-coupon');
    const reqB = makeReq('proj-b', '/workspace/app-b', '/workspace/.worktrees/app-b/cart-coupon');

    store.selectRequirement(reqA);
    store.setPreviewPath('/orders/alpha');
    expect(useAppStudioStore.getState().previewPath).toBe('/orders/alpha');

    store.selectRequirement(reqB);
    expect(useAppStudioStore.getState().previewPath).toBe('/');
    store.setPreviewPath('/checkout/beta');
    expect(useAppStudioStore.getState().previewPath).toBe('/checkout/beta');

    store.selectRequirement(reqA);
    expect(useAppStudioStore.getState().previewPath).toBe('/orders/alpha');
  });

  test('ignores stale loadProjectRequirements completion after a newer force reload and retries failed warmup', async () => {
    const firstDeferred: { resolve?: (res: Response) => void } = {};
    let loadCalls = 0;
    let warmupCalls = 0;

    env.respond(async (url) => {
      if (url.pathname === '/api/fda/projects/requirements') {
        loadCalls += 1;
        if (loadCalls === 1) {
          return new Promise<Response>((resolve) => {
            firstDeferred.resolve = resolve;
          });
        }
        return Response.json({
          schema_version: '1',
          project_dir: '/workspace/shop-app',
          project_name: 'shop-app-fresh',
          worktrees_bucket: '/workspace/.worktrees/shop-app',
          active: [],
          archived: [],
        });
      }
      if (url.pathname === '/api/fda/projects/warmup') {
        warmupCalls += 1;
        if (warmupCalls === 1) {
          return Response.json({ ok: false, error: 'starting' }, { status: 503 });
        }
        return Response.json({ ok: true, status: 'warmed', project_dir: '/workspace/shop-app' });
      }
      return Response.json({ ok: true });
    });

    const store = useAppStudioStore.getState();
    const firstPromise = store.loadProjectRequirements('/workspace/shop-app');
    const secondPromise = store.loadProjectRequirements('/workspace/shop-app', { force: true });
    const freshTree = await secondPromise;
    expect(freshTree?.project_name).toBe('shop-app-fresh');

    firstDeferred.resolve?.(
      Response.json({
        schema_version: '1',
        project_dir: '/workspace/shop-app',
        project_name: 'shop-app-stale',
        worktrees_bucket: '/workspace/.worktrees/shop-app',
        active: [],
        archived: [],
      }),
    );
    const staleResult = await firstPromise;
    expect(staleResult).toBeNull();
    expect(useAppStudioStore.getState().requirementsByProject['/workspace/shop-app']?.project_name).toBe(
      'shop-app-fresh',
    );

    await store.warmupProjectSilent('/workspace/shop-app');
    expect(useAppStudioStore.getState().warmedProjectDirs['/workspace/shop-app']).toBeUndefined();
    await store.warmupProjectSilent('/workspace/shop-app');
    expect(useAppStudioStore.getState().warmedProjectDirs['/workspace/shop-app']).toBe(true);
    expect(warmupCalls).toBe(2);
  });
});
