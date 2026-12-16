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

const TEST_FAMILY_BADGE_MAP = new Map<
  TestFamily,
  { label: string; className: string }
>([
  ['api', { label: '接口测试', className: 'bg-muted/60 text-muted-foreground' }],
  ['e2e', { label: 'E2E 测试', className: 'bg-muted/60 text-muted-foreground' }],
  ['fuzz', { label: '模糊测试', className: 'bg-muted/60 text-muted-foreground' }],
  ['exploratory', { label: '探索性测试', className: 'bg-muted/60 text-muted-foreground' }],
]);

const TEST_OUTCOME_BADGE_MAP = new Map<EffectiveTestOutcome, OutcomeBadgeStyle>([
  [
    'passed',
    {
      label: '通过',
      className: 'bg-muted/60 text-foreground',
      dotClassName: 'bg-emerald-500',
    },
  ],
  [
    'failed',
    {
      label: '失败',
      className: 'bg-muted/60 text-foreground',
      dotClassName: 'bg-rose-500',
    },
  ],
  [
    'running',
    {
      label: '运行中',
      className: 'bg-muted/60 text-foreground',
      dotClassName: 'bg-amber-500',
    },
  ],
  [
    'unrecorded',
    {
      label: '未执行',
      className: 'bg-muted/60 text-muted-foreground',
      dotClassName: 'bg-muted-foreground/50',
    },
  ],
]);

export function getOutcomeBadgeStyle(outcome: EffectiveTestOutcome): OutcomeBadgeStyle {
  return (
    TEST_OUTCOME_BADGE_MAP.get(outcome) ?? {
      label: '未执行',
      className: 'bg-muted/60 text-muted-foreground',
      dotClassName: 'bg-muted-foreground/50',
    }
  );
}

export function getFamilyBadgeStyle(family: TestFamily): { label: string; className: string } {
  return (
    TEST_FAMILY_BADGE_MAP.get(family) ?? {
      label: family,
      className: 'bg-muted/60 text-muted-foreground',
    }
  );
}
