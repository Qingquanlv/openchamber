import { beforeEach, describe, expect, test } from 'bun:test';
import { directoryEnvironment } from './test-support/directoryEnvironment';
import { buildProjectRequirementTree } from '@/components/app-studio/sidebar/projectRequirementModel';
import { useProjectsStore } from './useProjectsStore';
import { useDirectoryStore } from './useDirectoryStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useAppStudioStore } from './useAppStudioStore';

const env = directoryEnvironment();

describe('useAppStudioStore', () => {
  beforeEach(() => {
    useAppStudioStore.getState().resetStudioStateForTests();
    env.storage.clear();
    env.respond(async (url) => {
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

  test('detects layout mode from frontend package.json or .fda metadata and preserves user toggle override', async () => {
    const store = useAppStudioStore.getState();

    await store.probeProjectLayoutSignals('proj-web', '/workspace/shop-app', async (dir) => {
      if (dir === '/workspace/shop-app') {
        return { entries: [{ name: 'frontend', isDirectory: true }, { name: 'backend', isDirectory: true }] };
      }
      if (dir === '/workspace/shop-app/frontend') {
        return { entries: [{ name: 'package.json', isFile: true }] };
      }
      return { entries: [] };
    });
    expect(useAppStudioStore.getState().getProjectLayoutMode('proj-web')).toBe('app-studio');

    await store.probeProjectLayoutSignals('proj-cli', '/workspace/cli-tool', async () => ({
      entries: [{ name: 'pyproject.toml', isFile: true }],
    }));
    expect(useAppStudioStore.getState().getProjectLayoutMode('proj-cli')).toBe('standard-ide');

    store.toggleProjectLayoutMode('proj-web');
    expect(useAppStudioStore.getState().getProjectLayoutMode('proj-web')).toBe('standard-ide');
    store.toggleProjectLayoutMode('proj-cli');
    expect(useAppStudioStore.getState().getProjectLayoutMode('proj-cli')).toBe('app-studio');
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

  test('loadProjectRequirements keeps external worktrees out of top-level projects and syncScopeFromDirectory follows host switches', async () => {
    useProjectsStore.setState({
      projects: [{ id: 'proj-shop', path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: 'proj-shop',
    });

    const store = useAppStudioStore.getState();
    const tree = await store.loadProjectRequirements('/workspace/shop-app');
    expect(tree?.active).toHaveLength(1);
    expect(useProjectsStore.getState().projects.map((p) => p.id)).toEqual(['proj-shop']);
    expect(useAppStudioStore.getState().getProjectLayoutMode('proj-shop')).toBe('app-studio');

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
    await env.settle();
  });
});
