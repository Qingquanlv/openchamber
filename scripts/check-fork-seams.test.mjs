import { describe, expect, test } from 'bun:test';
import { evaluateSeamPolicy, parseGitDiffRows } from './check-fork-seams.mjs';

const basePolicy = {
  upstreamBase: '85e99ca0',
  forbiddenGlobs: [
    'packages/ui/src/lib/i18n/messages/*.ts',
    'packages/ui/src/components/chat/composer/**',
    'packages/ui/src/components/chat/ChatInput.tsx',
    'packages/ui/src/components/chat/SessionGoalButton.tsx',
    'packages/ui/src/components/session/SessionSwitcherDropdown.tsx',
    'packages/ui/src/components/session/SessionSidebar.tsx',
    'packages/ui/src/index.css',
    'packages/ui/src/styles/design-system.css',
  ],
  forbiddenExceptions: [
    'packages/ui/src/lib/i18n/messages/studio-quality.i18n.ts',
  ],
  seams: {
    'packages/ui/src/components/chat/column/ComposerSlot.tsx': { maxChangedLines: 50 },
    'packages/ui/src/components/views/ChatView.tsx': { maxChangedLines: 10 },
  },
};

describe('evaluateSeamPolicy', () => {
  test('allows budgeted modified seams at or under maxChangedLines', () => {
    const result = evaluateSeamPolicy(
      [
        { status: 'M', path: 'packages/ui/src/components/chat/column/ComposerSlot.tsx', added: 42, deleted: 6 },
        { status: 'M', path: 'packages/ui/src/components/views/ChatView.tsx', added: 10, deleted: 0 },
      ],
      basePolicy,
    );

    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  test('rejects every forbidden upstream glob pattern', () => {
    const forbiddenPaths = [
      'packages/ui/src/lib/i18n/messages/en.ts',
      'packages/ui/src/lib/i18n/messages/zh-CN.ts',
      'packages/ui/src/components/chat/composer/DraftComposer.tsx',
      'packages/ui/src/components/chat/composer/nested/Bar.tsx',
      'packages/ui/src/components/chat/ChatInput.tsx',
      'packages/ui/src/components/chat/SessionGoalButton.tsx',
      'packages/ui/src/components/session/SessionSwitcherDropdown.tsx',
      'packages/ui/src/components/session/SessionSidebar.tsx',
      'packages/ui/src/index.css',
      'packages/ui/src/styles/design-system.css',
    ];

    for (const filePath of forbiddenPaths) {
      const result = evaluateSeamPolicy(
        [{ status: 'M', path: filePath, added: 1, deleted: 0 }],
        basePolicy,
      );
      expect(result.ok).toBe(false);
      expect(result.violations).toEqual([
        expect.objectContaining({ type: 'forbidden', path: filePath }),
      ]);
    }
  });

  test('rejects forbidden files even if listed in seams or marked added', () => {
    const policy = {
      ...basePolicy,
      seams: {
        ...basePolicy.seams,
        'packages/ui/src/index.css': { maxChangedLines: 100 },
      },
    };
    const result = evaluateSeamPolicy(
      [
        { status: 'M', path: 'packages/ui/src/index.css', added: 1, deleted: 0 },
        { status: 'A', path: 'packages/ui/src/lib/i18n/messages/custom.ts', added: 20, deleted: 0 },
      ],
      policy,
    );

    expect(result.ok).toBe(false);
    expect(result.violations.map((v) => ({ type: v.type, path: v.path }))).toEqual([
      { type: 'forbidden', path: 'packages/ui/src/index.css' },
      { type: 'forbidden', path: 'packages/ui/src/lib/i18n/messages/custom.ts' },
    ]);
  });

  test('allows studio-quality.i18n.ts and purely added App Studio files', () => {
    const result = evaluateSeamPolicy(
      [
        { status: 'A', path: 'packages/ui/src/lib/i18n/messages/studio-quality.i18n.ts', added: 120, deleted: 0 },
        { status: 'A', path: 'packages/ui/src/components/app-studio/composer/HostedComposer.tsx', added: 300, deleted: 0 },
        { status: 'A', path: 'packages/ui/src/lib/app-studio/hostCapabilities.ts', added: 40, deleted: 0 },
        { status: 'A', path: 'packages/web/server/lib/app-studio/routes.ts', added: 500, deleted: 0 },
      ],
      basePolicy,
    );

    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  test('rejects over-budget seam modifications', () => {
    const result = evaluateSeamPolicy(
      [{ status: 'M', path: 'packages/ui/src/components/views/ChatView.tsx', added: 7, deleted: 4 }],
      basePolicy,
    );

    expect(result.ok).toBe(false);
    expect(result.violations).toEqual([
      expect.objectContaining({
        type: 'over_budget',
        path: 'packages/ui/src/components/views/ChatView.tsx',
        changedLines: 11,
        maxChangedLines: 10,
      }),
    ]);
  });

  test('rejects unlisted modified upstream files', () => {
    const result = evaluateSeamPolicy(
      [{ status: 'M', path: 'packages/ui/src/components/layout/Unlisted.tsx', added: 2, deleted: 1 }],
      basePolicy,
    );

    expect(result.ok).toBe(false);
    expect(result.violations).toEqual([
      expect.objectContaining({
        type: 'unlisted',
        path: 'packages/ui/src/components/layout/Unlisted.tsx',
        changedLines: 3,
      }),
    ]);
  });

  test('rejects deleted or renamed upstream paths that touch forbidden globs or unlisted seams', () => {
    const result = evaluateSeamPolicy(
      [
        { status: 'D', path: 'packages/ui/src/components/chat/ChatInput.tsx', added: 0, deleted: 500 },
        { status: 'R100', oldPath: 'packages/ui/src/components/chat/SessionGoalButton.tsx', path: 'packages/ui/src/components/app-studio/Moved.tsx', added: 0, deleted: 0 },
      ],
      basePolicy,
    );

    expect(result.ok).toBe(false);
    expect(result.violations).toEqual([
      expect.objectContaining({ type: 'forbidden', path: 'packages/ui/src/components/chat/ChatInput.tsx' }),
      expect.objectContaining({ type: 'forbidden', path: 'packages/ui/src/components/chat/SessionGoalButton.tsx' }),
    ]);
  });

  test('supports numeric string budgets omitted via non-negative check and parses git diff outputs', () => {
    const rows = parseGitDiffRows(
      [
        'M\tpackages/ui/src/components/views/ChatView.tsx',
        'A\tpackages/ui/src/components/app-studio/New.tsx',
        'R095\tpackages/ui/src/old.ts\tpackages/ui/src/new.ts',
        'M\tpackages/web/assets/icon.png',
      ].join('\n'),
      [
        '10\t0\tpackages/ui/src/components/views/ChatView.tsx',
        '25\t0\tpackages/ui/src/components/app-studio/New.tsx',
        '2\t3\tpackages/ui/src/old.ts => packages/ui/src/new.ts',
        '-\t-\tpackages/web/assets/icon.png',
      ].join('\n'),
    );

    expect(rows).toEqual([
      { status: 'M', path: 'packages/ui/src/components/views/ChatView.tsx', added: 10, deleted: 0, binary: false },
      { status: 'A', path: 'packages/ui/src/components/app-studio/New.tsx', added: 25, deleted: 0, binary: false },
      { status: 'R095', oldPath: 'packages/ui/src/old.ts', path: 'packages/ui/src/new.ts', added: 2, deleted: 3, binary: false },
      { status: 'M', path: 'packages/web/assets/icon.png', added: 0, deleted: 0, binary: true },
    ]);
  });
});
