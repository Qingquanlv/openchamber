import { describe, expect, test } from 'bun:test';
import type { ProjectRequirementTreeV1 } from '@/lib/app-studio/apiClient';
import {
  buildProjectRequirementTree,
  filterProjectRequirementTree,
  isExternalWorktreePath,
  isHiddenChildOrSpecialistSession,
  resolveDefaultWorkspaceLayoutMode,
  resolveEffectiveWorkspaceLayoutMode,
  type RequirementSessionInput,
  type WorkspaceLayoutMode,
} from './projectRequirementModel';

describe('projectRequirementModel', () => {
  test('test_requirement_tree_merges_external_fda_worktrees_and_hides_child_sessions', () => {
    const projects = [
      { id: 'proj-shop', path: '/workspace/shop-app', label: 'shop-app' },
      { id: 'proj-wt-1', path: '/workspace/.worktrees/shop-app/cart-coupon', label: 'cart-coupon' },
      { id: 'proj-wt-2', path: '/workspace/.worktrees/shop-app/auth-login', label: 'auth-login' },
      { id: 'proj-cli', path: '/workspace/fda-cli', label: 'fda-cli' },
    ];

    const fdaTreesByProject = new Map<string, ProjectRequirementTreeV1>([
      [
        '/workspace/shop-app',
        {
          schema_version: '1',
          project_dir: '/workspace/shop-app',
          project_name: 'shop-app',
          worktrees_bucket: '/workspace/.worktrees/shop-app',
          active: [
            {
              slice_id: 'cart-coupon',
              title: '购物车优惠券',
              requirement: '增加购物车优惠券抵扣',
              track: 'feature',
              scope: 'fullstack',
              status: 'preview_ready',
              lifecycle: 'verified',
              worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
              branch: 'slice/cart-coupon',
              main_session_id: null,
              preview_ready: true,
              preview_dirty: false,
              fast_verify_passed: true,
              deep_acceptance_passed: false,
              started_at: '2026-12-14T10:00:00Z',
              terminal_at: null,
              archived: false,
            },
            {
              slice_id: 'checkout-fix',
              title: '修复结算超时',
              requirement: '修复结算接口 500 超时',
              track: 'bugfix',
              scope: 'backend',
              status: 'finalized',
              lifecycle: 'finalized',
              worktree_dir: '/workspace/.worktrees/shop-app/checkout-fix',
              branch: 'slice/checkout-fix',
              main_session_id: 'ses-checkout-main',
              preview_ready: false,
              preview_dirty: false,
              fast_verify_passed: false,
              deep_acceptance_passed: false,
              started_at: '2026-12-14T09:00:00Z',
              terminal_at: null,
              archived: false,
            },
          ],
          archived: [
            {
              slice_id: 'auth-login',
              title: '用户登录认证',
              requirement: '实现登录鉴权',
              track: 'feature',
              scope: 'fullstack',
              status: 'finalized',
              lifecycle: 'finalized',
              worktree_dir: '/workspace/.worktrees/shop-app/auth-login',
              branch: 'slice/auth-login',
              main_session_id: 'ses-auth-main',
              preview_ready: true,
              preview_dirty: false,
              fast_verify_passed: true,
              deep_acceptance_passed: true,
              started_at: '2026-12-13T10:00:00Z',
              terminal_at: '2026-12-13T15:00:00Z',
              archived: true,
            },
          ],
        },
      ],
    ]);

    const sessions: RequirementSessionInput[] = [
      {
        id: 'ses-global-old',
        directory: '/workspace/shop-app',
        title: '调整按钮颜色',
        time: { created: 100, updated: 150 },
      },
      {
        id: 'ses-global-latest',
        directory: '/workspace/shop-app',
        title: '首页样式微调',
        time: { created: 200, updated: 300 },
      },
      {
        id: 'ses-cart-main',
        directory: '/workspace/.worktrees/shop-app/cart-coupon',
        title: '购物车优惠券',
        time: { created: 250, updated: 400 },
      },
      {
        id: 'ses-cart-child-parentid',
        parentID: 'ses-cart-main',
        directory: '/workspace/.worktrees/shop-app/cart-coupon',
        title: 'implement subagent',
        agent: 'fda-v1-implementer',
        time: { created: 260, updated: 410 },
      },
      {
        id: 'ses-cart-child-camel',
        parentId: 'ses-cart-main',
        directory: '/workspace/.worktrees/shop-app/cart-coupon',
        title: 'spec author subagent',
        time: { created: 270, updated: 420 },
      },
      {
        id: 'ses-fda-specialist-no-parent',
        directory: '/workspace/.worktrees/shop-app/cart-coupon',
        title: 'Task Reviewer',
        agent: 'fda-v1-task-reviewer',
        metadata: { fda_role: 'review-plan-task' },
        time: { created: 280, updated: 430 },
      },
      {
        id: 'ses-unlinked-worktree-slice',
        directory: '/workspace/.worktrees/shop-app/orphan-hotfix',
        title: '热修复列表分页',
        time: { created: 290, updated: 440 },
      },
      {
        id: 'ses-cli-main',
        directory: '/workspace/fda-cli',
        title: 'CLI debug',
        time: { created: 120, updated: 220 },
      },
    ];

    const groups = buildProjectRequirementTree(projects, sessions, fdaTreesByProject);

    expect(groups.map((g) => g.projectId)).toEqual(['proj-shop', 'proj-cli']);
    expect(isExternalWorktreePath('/workspace/.worktrees/shop-app/cart-coupon')).toBe(true);
    expect(isExternalWorktreePath('/workspace/shop-app')).toBe(false);

    const shopGroup = groups[0];
    expect(shopGroup.directory).toBe('/workspace/shop-app');
    expect(shopGroup.globalChat).toMatchObject({
      kind: 'global-chat',
      projectId: 'proj-shop',
      directory: '/workspace/shop-app',
      sessionId: 'ses-global-latest',
    });
    expect(shopGroup.globalChat.sessions.map((s) => s.id)).toEqual([
      'ses-global-latest',
      'ses-global-old',
    ]);
    expect(shopGroup.newRequirementAction).toEqual({
      kind: 'new-requirement',
      projectId: 'proj-shop',
      directory: '/workspace/shop-app',
    });

    expect(shopGroup.activeRequirements.map((r) => r.sliceId)).toEqual([
      'cart-coupon',
      'checkout-fix',
      'orphan-hotfix',
    ]);
    const cartReq = shopGroup.activeRequirements[0];
    expect(cartReq).toMatchObject({
      kind: 'requirement',
      sliceId: 'cart-coupon',
      status: 'preview_ready',
      worktreeDir: '/workspace/.worktrees/shop-app/cart-coupon',
      sessionId: 'ses-cart-main',
      archived: false,
    });
    expect(shopGroup.activeRequirements[1]).toMatchObject({status:'finalized', archived:false});
    expect(shopGroup.activeRequirements[1].sessionId).toBe('ses-checkout-main');
    expect(shopGroup.activeRequirements[2]).toMatchObject({
      sliceId: 'orphan-hotfix',
      status: 'clarifying',
      worktreeDir: '/workspace/.worktrees/shop-app/orphan-hotfix',
      sessionId: 'ses-unlinked-worktree-slice',
    });

    const allAssignedSessionIds = [
      ...shopGroup.globalChat.sessions.map((s) => s.id),
      ...shopGroup.activeRequirements.map((r) => r.sessionId).filter(Boolean),
      ...shopGroup.archivedRequirements.map((r) => r.sessionId).filter(Boolean),
    ];
    expect(allAssignedSessionIds).not.toContain('ses-cart-child-parentid');
    expect(allAssignedSessionIds).not.toContain('ses-cart-child-camel');
    expect(allAssignedSessionIds).not.toContain('ses-fda-specialist-no-parent');

    expect(shopGroup.archivedRequirements).toHaveLength(1);
    expect(shopGroup.archivedRequirements[0]).toMatchObject({
      sliceId: 'auth-login',
      status: 'finalized',
      archived: true,
      sessionId: 'ses-auth-main',
    });
  });

  test('test_default_layout_mode_detects_web_or_fda_projects_and_preserves_user_override', () => {
    expect(
      resolveDefaultWorkspaceLayoutMode({
        hasFrontendPackageJson: true,
        hasPackageJson: false,
        hasFdaMetadata: false,
      }),
    ).toBe('app-studio');

    expect(
      resolveDefaultWorkspaceLayoutMode({
        hasFrontendPackageJson: false,
        hasPackageJson: true,
        hasFdaMetadata: false,
      }),
    ).toBe('app-studio');

    expect(
      resolveDefaultWorkspaceLayoutMode({
        hasFrontendPackageJson: false,
        hasPackageJson: false,
        hasFdaMetadata: true,
      }),
    ).toBe('app-studio');

    expect(
      resolveDefaultWorkspaceLayoutMode({
        hasFrontendPackageJson: false,
        hasPackageJson: false,
        hasFdaMetadata: false,
      }),
    ).toBe('standard-ide');

    const overrides = {
      'proj-web': 'standard-ide',
      'proj-cli': 'app-studio',
    } satisfies Record<string, WorkspaceLayoutMode>;

    expect(
      resolveEffectiveWorkspaceLayoutMode(
        'proj-web',
        { hasFrontendPackageJson: true, hasFdaMetadata: true },
        overrides,
      ),
    ).toBe('standard-ide');

    expect(
      resolveEffectiveWorkspaceLayoutMode(
        'proj-cli',
        { hasFrontendPackageJson: false, hasPackageJson: false, hasFdaMetadata: false },
        overrides,
      ),
    ).toBe('app-studio');

    expect(
      resolveEffectiveWorkspaceLayoutMode(
        'proj-new-web',
        { hasFrontendPackageJson: true },
        overrides,
      ),
    ).toBe('app-studio');
  });

  test('filters requirement tree groups by query matching project, title, or slice id', () => {
    const groups = buildProjectRequirementTree(
      [{ id: 'proj-shop', path: '/workspace/shop-app', label: 'shop-app' }],
      [],
      {
        '/workspace/shop-app': {
          schema_version: '1',
          project_dir: '/workspace/shop-app',
          project_name: 'shop-app',
          worktrees_bucket: '/workspace/.worktrees/shop-app',
          active: [
            {
              slice_id: 'cart-coupon',
              title: '购物车优惠券',
              requirement: '优惠券',
              track: 'feature',
              scope: 'fullstack',
              status: 'building',
              lifecycle: 'active',
              worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
              branch: 'slice/cart-coupon',
              preview_ready: false,
              preview_dirty: false,
              fast_verify_passed: false,
              deep_acceptance_passed: false,
              archived: false,
            },
            {
              slice_id: 'orders-export',
              title: '订单导出 CSV',
              requirement: '导出',
              track: 'feature',
              scope: 'backend',
              status: 'clarifying',
              lifecycle: 'clarifying',
              worktree_dir: '/workspace/.worktrees/shop-app/orders-export',
              branch: 'slice/orders-export',
              preview_ready: false,
              preview_dirty: false,
              fast_verify_passed: false,
              deep_acceptance_passed: false,
              archived: false,
            },
          ],
          archived: [],
        },
      },
    );

    const filtered = filterProjectRequirementTree(groups, '优惠券');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].activeRequirements.map((r) => r.sliceId)).toEqual(['cart-coupon']);
  });

  test('detects child and fda specialist sessions cleanly', () => {
    expect(isHiddenChildOrSpecialistSession({ id: 's1', parentID: 'root' })).toBe(true);
    expect(isHiddenChildOrSpecialistSession({ id: 's2', parentId: 'root' })).toBe(true);
    expect(isHiddenChildOrSpecialistSession({ id: 's3', agent: 'fda-task-runner' })).toBe(true);
    expect(isHiddenChildOrSpecialistSession({ id: 's4', metadata: { fda_role: 'verifier' } })).toBe(true);
    expect(isHiddenChildOrSpecialistSession({ id: 's5', metadata: { subagent: false, empty: '' } })).toBe(false);
    expect(isHiddenChildOrSpecialistSession({ id: 's6', agent: 'build' })).toBe(false);
  });
});
