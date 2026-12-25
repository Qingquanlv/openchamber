import { studioBadge } from '../studioStatus';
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
      ...studioBadge('success'),
    },
  ],
  [
    'failed',
    {
      label: '失败',
      ...studioBadge('error'),
    },
  ],
  [
    'running',
    {
      label: '运行中',
      ...studioBadge('info'),
    },
  ],
  [
    'unrecorded',
    {
      label: '未执行',
      ...studioBadge('neutral'),
    },
  ],
]);

export function getOutcomeBadgeStyle(outcome: EffectiveTestOutcome): OutcomeBadgeStyle {
  return (
    TEST_OUTCOME_BADGE_MAP.get(outcome) ?? {
      label: '未执行',
      ...studioBadge('neutral'),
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
