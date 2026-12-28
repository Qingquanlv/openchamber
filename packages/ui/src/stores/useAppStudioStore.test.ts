import { beforeEach, describe, expect, test } from 'bun:test';
import { directoryEnvironment } from './test-support/directoryEnvironment';
import { buildProjectRequirementTree } from '@/components/app-studio/sidebar/projectRequirementModel';
import { useProjectsStore } from './useProjectsStore';
import { useDirectoryStore } from './useDirectoryStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useAppStudioStore } from './useAppStudioStore';

const env = directoryEnvironment();

describe('useAppStudioStore', () => {
  beforeEach(() => {
    useAppStudioStore.getState().resetStudioStateForTests();
    env.storage.clear();
    env.respond(async (url) => {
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
          archived: [],
        });
      }
      if (url.pathname === '/api/fda/studio/slices/intake') {
        return Response.json({
          ok: true,
          slice_id: 'wishlist',
          title: '增加商品收藏夹',
          scope: 'fullstack',
          track: 'feature',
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
