import type { IconName } from '@/components/icon/icons';
import type {
  EvalMetric,
  EvalMetricGroup,
  EvalMetricStatus,
  RetroLayer,
  RetroState,
  WorkflowStepStatus,
} from '@/hooks/useAppStudioRunInsights';

export type InsightsSectionId = 'workflow' | 'quality' | 'eval' | 'retro';

export type EvalMetricStatusFilter = 'all' | EvalMetricStatus;

interface InsightsNavItem {
  id: InsightsSectionId;
  label: string;
  icon: IconName;
}

export const INSIGHTS_NAV_ITEMS: ReadonlyArray<InsightsNavItem> = [
  { id: 'workflow', label: 'Workflow 执行流', icon: 'git-branch' },
  { id: 'quality', label: '', icon:'bar-chart-box' },
  { id: 'eval', label: 'Eval 评测指标', icon: 'bar-chart-2' },
  { id: 'retro', label: 'Retro 复盘指标', icon: 'sparkling' },
];

interface BadgeMeta {
  label: string;
  className: string;
  dotClassName: string;
}

export const WORKFLOW_STEP_STATUS_META = new Map<WorkflowStepStatus, BadgeMeta>([
  [
    'passed',
    {
      label: '通过',
      className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700',
      dotClassName: 'bg-emerald-500',
    },
  ],
  [
    'running',
    {
      label: '运行中',
      className: 'border-sky-500/40 bg-sky-500/10 text-sky-700',
      dotClassName: 'bg-sky-500',
    },
  ],
  [
    'failed',
    {
      label: '失败',
      className: 'border-destructive/40 bg-destructive/10 text-destructive',
      dotClassName: 'bg-destructive',
    },
  ],
  [
    'blocked',
    {
      label: '已阻断',
      className: 'border-amber-500/40 bg-amber-500/10 text-amber-700',
      dotClassName: 'bg-amber-500',
    },
  ],
  [
    'waiting',
    {
      label: '等待门禁',
      className: 'border-violet-500/40 bg-violet-500/10 text-violet-700',
      dotClassName: 'bg-violet-500',
    },
  ],
  [
    'stale',
    {
      label: '需重验',
      className: 'border-amber-500/40 bg-amber-500/10 text-amber-700',
      dotClassName: 'bg-amber-500',
    },
  ],
  [
    'skipped',
    {
      label: '已跳过',
      className: 'border-border bg-muted text-muted-foreground',
      dotClassName: 'bg-muted-foreground/60',
    },
  ],
  [
    'pending',
    {
      label: '待执行',
      className: 'border-border bg-muted/60 text-muted-foreground',
      dotClassName: 'bg-muted-foreground/40',
    },
  ],
]);

export const WORKFLOW_LIFECYCLE_META = new Map<string, { label: string; className: string }>([
  ['uninitialized', { label: '未初始化', className: 'border-border bg-muted text-muted-foreground' }],
  ['clarifying', { label: '需求澄清中', className: 'border-sky-500/40 bg-sky-500/10 text-sky-700' }],
  ['active', { label: '执行中', className: 'border-sky-500/40 bg-sky-500/10 text-sky-700' }],
  ['spec_sealed', { label: 'Spec 已封存', className: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700' }],
  ['running', { label: '运行中', className: 'border-sky-500/40 bg-sky-500/10 text-sky-700' }],
  ['paused', { label: '已暂停（待处理）', className: 'border-amber-500/40 bg-amber-500/10 text-amber-700' }],
  ['interrupted', { label: '已中断', className: 'border-amber-500/40 bg-amber-500/10 text-amber-700' }],
  ['stopped', { label: '已停止', className: 'border-border bg-muted text-muted-foreground' }],
  ['aborted', { label: '已中止', className: 'border-destructive/40 bg-destructive/10 text-destructive' }],
  ['verified', { label: '验证通过', className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700' }],
  ['finalized', { label: '已交付归档', className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700' }],
  ['failed', { label: '执行失败', className: 'border-destructive/40 bg-destructive/10 text-destructive' }],
  ['idle', { label: '待启动', className: 'border-border bg-muted text-muted-foreground' }],
]);

export const ATTEMPT_STATE_META = new Map<
  'running' | 'completed' | 'failed',
  { label: string; className: string }
>([
  ['running', { label: '运行中', className: 'border-sky-500/40 bg-sky-500/10 text-sky-700' }],
  ['completed', { label: '完成', className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700' }],
  ['failed', { label: '失败', className: 'border-destructive/40 bg-destructive/10 text-destructive' }],
]);

export const EVAL_GROUP_META: ReadonlyArray<{
  id: EvalMetricGroup;
  label: string;
  description: string;
}> = [
  { id: 'readiness', label: '环境与就绪度', description: '冷启动点火、工作区整洁度与环境中断' },
  { id: 'spec_quality', label: 'Spec 规范质量', description: 'Spec 审查首过率、审查轮次与重确认' },
  { id: 'implementation', label: '实现与代码门禁', description: '单元测试覆盖、契约锁定与实现轮次' },
  { id: 'verification', label: '闭环验证覆盖', description: '端到端场景通过率、可执行率与 Trace 严格匹配' },
  { id: 'orchestration', label: '编排与资源效率', description: '阶段封装、预算占用率与执行耗时' },
];

export const EVAL_METRIC_LABELS = new Map<string, string>([
  ['ignition_ready_rate', '点火检查就绪率'],
  ['ignition_first_pass_rate', '首次冷点火通过率'],
  ['product_diff_hygiene_pass_rate', '产物 Diff 清洁通过率'],
  ['env_interruption_count', '环境阻断中断次数'],
  ['spec_review_first_pass_rate', 'Spec 审查首过率'],
  ['spec_review_rounds', 'Spec 审查轮次'],
  ['spec_blocking_findings_caught', 'Spec 拦截阻断问题数'],
  ['post_seal_reconfirm_count', '封存后重确认次数'],
  ['ut_pass_rate', '单元测试通过率'],
  ['ut_added_count', '新增测试文件数'],
  ['defs_lock_compliance_rate', '契约锁合规率'],
  ['impl_rounds', '实现迭代轮次'],
  ['end_to_end_pass_rate', '端到端总通过率'],
  ['backend_scenario_pass_rate', '后端场景通过率'],
  ['fullstack_scenario_pass_rate', '全栈场景通过率'],
  ['scenario_executable_rate', '场景可执行率'],
  ['strict_span_match_rate', 'Trace Span 严格匹配率'],
  ['full_run_completed_rate', '全流程闭环交付率'],
  ['required_stages_sealed_rate', '必选阶段封存率'],
  ['stage_first_pass_rate', '阶段首派通过率'],
  ['total_delegations', '子任务派发总次数'],
  ['ui_heal_rounds', 'UI 自愈修复轮次'],
  ['budget_utilization_max', '最高预算占用率'],
  ['active_execution_seconds', '活跃执行总时长'],
  ['wall_time_seconds', '端到端墙钟总耗时'],
]);

export const EVAL_STATUS_FILTER_OPTIONS: ReadonlyArray<{
  id: EvalMetricStatusFilter;
  label: string;
}> = [
  { id: 'all', label: '全部指标' },
  { id: 'measured', label: '已采集' },
  { id: 'not_applicable', label: '不适用' },
  { id: 'unavailable', label: '暂无数据' },
];

export const EVAL_STATUS_META = new Map<
  EvalMetricStatus,
  { label: string; className: string }
>([
  ['measured', { label: '已采集', className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700' }],
  ['not_applicable', { label: '不适用', className: 'border-border bg-muted text-muted-foreground' }],
  ['unavailable', { label: '数据缺失', className: 'border-amber-500/40 bg-amber-500/10 text-amber-700' }],
]);

interface RetroLayerMeta {
  id: RetroLayer;
  title: string;
  subtitle: string;
  icon: IconName;
  badgeClassName: string;
}

export const RETRO_LAYERS: ReadonlyArray<RetroLayerMeta> = [
  {
    id: 'sut_knowledge',
    title: 'SUT 领域知识库 (L1/L2)',
    subtitle: '沉淀到项目 `knowledge/` 的业务不变量与架构约束',
    icon: 'book',
    badgeClassName: 'border-sky-500/40 bg-sky-500/10 text-sky-700',
  },
  {
    id: 'agent_skill',
    title: 'Agent 技能提示与策略 (Skills)',
    subtitle: '沉淀到角色技能补丁的防错检查清单与操作约束',
    icon: 'cpu',
    badgeClassName: 'border-violet-500/40 bg-violet-500/10 text-violet-700',
  },
  {
    id: 'platform_engine',
    title: '平台引擎与校验器 (Platform)',
    subtitle: '上报至引擎侧的运行期缺陷与工具链增强建议',
    icon: 'tools',
    badgeClassName: 'border-amber-500/40 bg-amber-500/10 text-amber-700',
  },
];

export const RETRO_STATE_META = new Map<RetroState, { label: string; className: string }>([
  ['proposed', { label: '待审批', className: 'border-sky-500/40 bg-sky-500/10 text-sky-700' }],
  ['applied_observing', { label: '已应用·观察中', className: 'border-amber-500/40 bg-amber-500/10 text-amber-700' }],
  ['verified_keep', { label: '已验证保留', className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700' }],
  ['ineffective', { label: '未见效', className: 'border-destructive/40 bg-destructive/10 text-destructive' }],
  ['rolled_back', { label: '已回滚', className: 'border-border bg-muted text-muted-foreground' }],
  ['rejected', { label: '已忽略', className: 'border-border bg-muted text-muted-foreground' }],
  ['superseded', { label: '已被取代', className: 'border-border bg-muted text-muted-foreground' }],
  ['reported', { label: '已上报', className: 'border-violet-500/40 bg-violet-500/10 text-violet-700' }],
]);

export function computeIsoDurationSeconds(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
): number | null {
  if (!startedAt || !finishedAt) return null;
  const startMs = Date.parse(startedAt);
  const endMs = Date.parse(finishedAt);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return null;
  }
  return (endMs - startMs) / 1000;
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  if (seconds < 3600) {
    const mins = Math.floor(seconds / 60);
    const rem = Math.floor(seconds % 60);
    return `${mins}m ${String(rem).padStart(2, '0')}s`;
  }
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${String(mins).padStart(2, '0')}m`;
}

export function formatEvalMetricValue(metric: EvalMetric): string {
  if (metric.status !== 'measured' || metric.value === null || !Number.isFinite(metric.value)) {
    return '—';
  }
  if (metric.kind === 'rate') {
    const percent = Math.round(metric.value * 1000) / 10;
    return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`;
  }
  if (metric.kind === 'duration') {
    return formatDurationSeconds(metric.value);
  }
  return Number.isInteger(metric.value) ? String(metric.value) : metric.value.toFixed(1);
}

export function formatEvalRatioDetail(metric: EvalMetric): string | null {
  if (metric.status !== 'measured') return null;
  if (metric.numerator === null || metric.denominator === null) return null;
  if (metric.kind !== 'rate') return null;
  return `${metric.numerator}/${metric.denominator}`;
}

export function formatTokenCount(count: number | null | undefined): string {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 0) {
    return '—';
  }
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(2)}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(1)}K`;
  }
  return String(Math.round(count));
}

export function formatCacheHitPercent(percent: number | null | undefined): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent) || percent < 0) {
    return '—';
  }
  return `${percent.toFixed(1)}%`;
}

export function formatUsdCost(usd: number | null | undefined): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd) || usd < 0) {
    return '—';
  }
  if (usd >= 0.01 || usd === 0) {
    return `$${usd.toFixed(2)}`;
  }
  return `$${usd.toFixed(4)}`;
}

export function formatTimestampCompact(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, 'Z');
}
