import type { PreviewRuntimeErrorState } from '@/stores/useAppStudioStageStore';
import type { RequirementStatus } from '@/lib/app-studio/apiSchemas';
import type { ActiveStageTab } from '../sidebar/projectRequirementModel';

export interface NextStepSuggestion {
  id: string;
  label: string;
  prompt: string;
}

export interface NextStepSuggestionContext {
  projectName?: string | null;
  sessionTitle?: string | null;
  requirementTitle?: string | null;
  latestAssistantText?: string | null;
  previewPath?: string | null;
  hasRuntimeError?: boolean;
  runtimeError?: PreviewRuntimeErrorState | null;
  previewDirty?: boolean;
  deepAcceptancePassed?: boolean;
  isArchived?: boolean;
  activeStageTab?: ActiveStageTab;
  primaryCta?: string | null;
  requirementStatus?: RequirementStatus | null;
  lifecycle?: string | null;
}

function includesAny(haystack: string, needles: readonly string[]): boolean {
  const lower = haystack.toLowerCase();
  return needles.some((needle) => lower.includes(needle.toLowerCase()));
}

export function buildProjectNextStepSuggestions(
  context: NextStepSuggestionContext,
): NextStepSuggestion[] {
  const results: NextStepSuggestion[] = [];
  const pushUnique = (item: NextStepSuggestion) => {
    if (results.some((existing) => existing.id === item.id || existing.label === item.label)) {
      return;
    }
    results.push(item);
  };

  if (context.hasRuntimeError || context.runtimeError) {
    const errMsg = context.runtimeError?.message?.slice(0, 120) || '页面运行时报错';
    pushUnique({
      id: 'fix-runtime-error',
      label: '修复预览报错',
      prompt: `请定位并修复当前预览页面（${context.previewPath || '/'}）的报错：${errMsg}`,
    });
  }

  const combinedText = [
    context.projectName ?? '',
    context.sessionTitle ?? '',
    context.requirementTitle ?? '',
    context.latestAssistantText ?? '',
  ].join('\n');

  const isEcommerce = includesAny(combinedText, [
    '电商',
    '商店',
    '商城',
    '商品',
    '购物车',
    'cart',
    'checkout',
    'product',
    'store',
    'shop',
    'volt',
  ]);
  const isAdminOrDashboard = includesAny(combinedText, [
    '后台',
    '管理',
    '仪表盘',
    'dashboard',
    'admin',
    'crm',
    'saas',
  ]);
  const isApiOrBackend = includesAny(combinedText, [
    'fastapi',
    'openapi',
    '数据库',
    'schema',
    'migration',
    'api',
  ]);

  if (includesAny(context.latestAssistantText ?? '', ['未接入支付', '在线支付', 'payment', 'checkout'])) {
    pushUnique({
      id: 'add-checkout-flow',
      label: '补全结算与订单',
      prompt: '请为当前项目补全订单确认、收货地址填写、支付状态流转与订单列表查询流程，并保持本地持久化。',
    });
  }

  if (isEcommerce) {
    pushUnique({
      id: 'ecommerce-product-data',
      label: '商品详情与筛选',
      prompt: '请补充商品多图画廊、规格/颜色切换、价格区间与库存状态筛选，并确保加入购物车时带入所选规格。',
    });
    pushUnique({
      id: 'ecommerce-checkout',
      label: '结算与订单页',
      prompt: '请新增结算确认页与我的订单页，支持填写收货信息、优惠码计算和订单状态查看。',
    });
    pushUnique({
      id: 'ecommerce-mobile-polish',
      label: '移动端适配',
      prompt: '请检查手机视口下的导航栏、商品卡片网格与底部加购操作栏，消除溢出和遮挡并补充对应验证。',
    });
  } else if (isAdminOrDashboard) {
    pushUnique({
      id: 'admin-search-filter',
      label: '列表筛选与分页',
      prompt: '请为管理后台核心数据表增加关键词搜索、状态筛选、排序与分页，并补齐空态和错误提示。',
    });
    pushUnique({
      id: 'admin-role-guard',
      label: '角色权限校验',
      prompt: '请检查各角色页面访问权限与关键写操作二次确认，确保无权限操作有明确反馈。',
    });
    pushUnique({
      id: 'admin-metrics',
      label: '完善统计指标',
      prompt: '请优化仪表盘关键指标卡与趋势图表的数据联动，支持时间范围切换。',
    });
  } else if (isApiOrBackend) {
    pushUnique({
      id: 'api-contract-tests',
      label: '接口回归测试',
      prompt: '请为当前项目的关键接口补充正常路径与异常边界测试用例，并运行验证确保全部通过。',
    });
    pushUnique({
      id: 'api-error-handling',
      label: '统一报错提示',
      prompt: '请检查前端对接口 4xx/5xx 报错的处理，确保表单校验与失败重试提示清晰可读。',
    });
  }

  const serverCta = context.primaryCta?.trim() || null;
  const isRunning = serverCta === 'running';
  const showGenerateArchitecture =
    !context.isArchived &&
    !isRunning &&
    (serverCta
      ? serverCta === 'generate-architecture'
      : context.activeStageTab === 'preview' && context.requirementStatus !== 'preview_ready');

  if (showGenerateArchitecture) {
    pushUnique({
      id: 'preview-generate-architecture',
      label: '基于页面生成架构设计',
      prompt: '前端页面原型已确认，请基于当前页面设计反推架构设计与用例流程。',
    });
  }

  const showGenerateCode =
    !context.isArchived &&
    !isRunning &&
    (serverCta
      ? serverCta === 'generate-code'
      : context.activeStageTab === 'spec' &&
        (context.lifecycle ?? '').trim().toLowerCase() !== 'clarifying');

  if (context.activeStageTab === 'spec' && !context.isArchived && !isRunning) {
    pushUnique({
      id: 'spec-derive-edge-cases',
      label: '补充异常分支用例',
      prompt: '请检查当前架构设计的流程图，为关键接口和表单操作补充异常与边界分支场景。',
    });
  }
  if (showGenerateCode) {
    pushUnique({
      id: 'spec-generate-code',
      label: '确认架构并生成代码',
      prompt: '架构设计已确认，请基于当前架构设计与用例流程开始生成前后端代码并执行自测验证。',
    });
  }

  if (context.previewDirty && !context.deepAcceptancePassed && !context.isArchived) {
    pushUnique({
      id: 'run-deep-check',
      label: '自查准备验收',
      prompt: '请对照当前需求逐项自查页面交互、接口状态与回归测试，修复遗留问题以便通过深度验收。',
    });
  }

  pushUnique({
    id: 'polish-ui-responsive',
    label: '桌面手机排版',
    prompt: `请检查当前项目（优先看 ${context.previewPath || '/'}）在桌面与手机视口下的视觉层级、间距与交互反馈，并修复发现的问题。`,
  });
  pushUnique({
    id: 'add-unit-e2e-tests',
    label: '补充交互测试',
    prompt: '请为当前项目最核心的用户操作路径补充自动化测试，并运行测试确认通过。',
  });

  return results.slice(0, 3);
}
