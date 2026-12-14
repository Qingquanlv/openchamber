import type { EffectiveTestOutcome, TestCategoryTab, TestFamily } from '@/hooks/useAppStudioTestsHub';

export interface OutcomeBadgeStyle {
  label: string;
  className: string;
  dotClassName: string;
}

export const TEST_CATEGORY_TABS: ReadonlyArray<{
  id: TestCategoryTab;
  label: string;
}> = [
  { id: 'all', label: '全部' },
  { id: 'api', label: '接口测试' },
  { id: 'e2e', label: 'E2E 测试' },
  { id: 'fuzz', label: '模糊测试' },
  { id: 'exploratory', label: '探索性测试' },
];

export const TEST_FAMILY_BADGE_MAP = new Map<
  TestFamily,
  { label: string; className: string }
>([
  ['api', { label: '接口测试', className: 'border-sky-500/30 bg-sky-500/10 text-sky-700' }],
  ['e2e', { label: 'E2E 测试', className: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700' }],
  ['fuzz', { label: '模糊测试', className: 'border-amber-500/30 bg-amber-500/10 text-amber-700' }],
  ['exploratory', { label: '探索性测试', className: 'border-violet-500/30 bg-violet-500/10 text-violet-700' }],
]);

export const TEST_OUTCOME_BADGE_MAP = new Map<EffectiveTestOutcome, OutcomeBadgeStyle>([
  [
    'passed',
    {
      label: '通过',
      className: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700',
      dotClassName: 'bg-emerald-500',
    },
  ],
  [
    'failed',
    {
      label: '失败',
      className: 'border-destructive/40 bg-destructive/15 text-destructive',
      dotClassName: 'bg-destructive',
    },
  ],
  [
    'running',
    {
      label: '运行中',
      className: 'border-sky-500/40 bg-sky-500/15 text-sky-700',
      dotClassName: 'bg-sky-500',
    },
  ],
  [
    'unrecorded',
    {
      label: '未执行',
      className: 'border-border bg-muted text-muted-foreground',
      dotClassName: 'bg-muted-foreground/60',
    },
  ],
]);

export function getOutcomeBadgeStyle(outcome: EffectiveTestOutcome): OutcomeBadgeStyle {
  return (
    TEST_OUTCOME_BADGE_MAP.get(outcome) ?? {
      label: '未执行',
      className: 'border-border bg-muted text-muted-foreground',
      dotClassName: 'bg-muted-foreground/60',
    }
  );
}

export function getFamilyBadgeStyle(family: TestFamily): { label: string; className: string } {
  return (
    TEST_FAMILY_BADGE_MAP.get(family) ?? {
      label: family,
      className: 'border-border bg-muted text-muted-foreground',
    }
  );
}
