import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useFeatureDiagramHub, type FlatCaseFlowItem } from '@/hooks/useAppStudioDataBackend';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import {
  buildComponentC4Layout,
  sanitizeInlineSvg,
  type C4ChangeTag,
} from './componentC4Parser';

interface FeatureDiagramHubViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

const FEATURE_CHANGE_BADGE_MAP = new Map<
  C4ChangeTag,
  { label: string; dotClassName: string }
>([
  ['added', { label: '新增', dotClassName: 'bg-emerald-500' }],
  ['modified', { label: '修改', dotClassName: 'bg-amber-500' }],
  ['deprecated', { label: '废弃', dotClassName: 'bg-rose-500' }],
  ['existing', { label: '已有', dotClassName: 'bg-muted-foreground/50' }],
]);

const C4_SVG_NODE_STYLE_MAP = new Map<
  C4ChangeTag,
  { stroke: string; fill: string; badgeBg: string; badgeText: string }
>([
  ['added', { stroke: '#10b981', fill: '#ecfdf5', badgeBg: '#d1fae5', badgeText: '#065f46' }],
  ['modified', { stroke: '#f59e0b', fill: '#fffbeb', badgeBg: '#fef3c7', badgeText: '#92400e' }],
  ['deprecated', { stroke: '#ef4444', fill: '#fef2f2', badgeBg: '#fee2e2', badgeText: '#991b1b' }],
  ['existing', { stroke: '#94a3b8', fill: '#ffffff', badgeBg: '#f1f5f9', badgeText: '#475569' }],
]);

const CASE_VERDICT_BADGE_MAP = new Map<
  FlatCaseFlowItem['verdict'],
  { label: string; dotClassName: string }
>([
  ['passed', { label: '通过', dotClassName: 'bg-emerald-500' }],
  ['failed', { label: '失败', dotClassName: 'bg-rose-500' }],
  ['unrecorded', { label: '未运行', dotClassName: 'bg-muted-foreground/50' }],
]);

function truncateLabel(text: string, maxLen: number): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

const FeatureDiagramHubContent: React.FC<FeatureDiagramHubViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const [selectedFeatureId, setSelectedFeatureId] = React.useState<string | null>(null);
  const [diagramMode, setDiagramMode] = React.useState<'component' | 'flowchart'>('component');
  const [selectedCaseId, setSelectedCaseId] = React.useState<string | null>(null);
  const [showRawDsl, setShowRawDsl] = React.useState(false);

  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  const { status, data, error, refresh } = useFeatureDiagramHub({
    enabled: true,
    targetDirectory,
    sliceId,
    selectedFeatureId,
  });

  const features = data?.features ?? [];
  const activeFeatureId =
    selectedFeatureId && features.some((feat) => feat.feature_id === selectedFeatureId)
      ? selectedFeatureId
      : (data?.selected_feature_id ?? features[0]?.feature_id ?? null);

  const activeFeature =
    features.find((feat) => feat.feature_id === activeFeatureId) ?? null;

  const isStaleFeaturePayload = Boolean(
    activeFeatureId &&
      data?.selected_feature_id &&
      data.selected_feature_id !== activeFeatureId,
  );

  const flatCases = React.useMemo(() => {
    if (!data || isStaleFeaturePayload) return [];
    const all = data.cases;
    if (!activeFeatureId) return all;
    return all.filter((item) => !item.feature_id || item.feature_id === activeFeatureId);
  }, [activeFeatureId, data, isStaleFeaturePayload]);

  const activeCase = React.useMemo(() => {
    if (flatCases.length === 0) return null;
    return flatCases.find((item) => item.case_id === selectedCaseId) ?? flatCases[0];
  }, [flatCases, selectedCaseId]);

  const componentLayout = React.useMemo(() => {
    if (isStaleFeaturePayload) return null;
    const dsl = data?.component_c4_dsl ?? '';
    return dsl.trim() ? buildComponentC4Layout(dsl) : null;
  }, [data?.component_c4_dsl, isStaleFeaturePayload]);

  const sanitizedVerticalSvg = React.useMemo(
    () => (activeCase?.vertical_svg ? sanitizeInlineSvg(activeCase.vertical_svg) : ''),
    [activeCase?.vertical_svg],
  );

  const handleSelectFeature = (featureId: string) => {
    setSelectedFeatureId(featureId);
    setSelectedCaseId(null);
  };

  const handleOpenSourceFile = (sourcePath: string) => {
    const cleanedPath = sourcePath.trim().replace(/(?::\d+)+$/, '');
    if (!cleanedPath) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleanedPath,
      targetDirectory,
    });
  };

  return (
    <div data-feature-diagram-hub="true" className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-foreground">
            {activeFeature ? activeFeature.title : '组件图与流程图'}
          </span>
          {activeFeature ? (
            <div className="flex flex-wrap items-center gap-1 text-[0.6875rem] text-muted-foreground">
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono">
                {activeFeature.route_ids.length} API
              </span>
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono">
                {activeFeature.table_ids.length} 表
              </span>
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono">
                {activeFeature.case_count} Cases
              </span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          <div
            role="tablist"
            aria-label="视图模式切换"
            className="inline-flex items-center gap-0.5 rounded-md bg-muted/50 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={diagramMode === 'component'}
              data-diagram-mode="component"
              onClick={() => setDiagramMode('component')}
              className={cn(
                'shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-[0.6875rem] font-medium transition-colors',
                diagramMode === 'component'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              组件图
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={diagramMode === 'flowchart'}
              data-diagram-mode="flowchart"
              onClick={() => setDiagramMode('flowchart')}
              className={cn(
                'shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-[0.6875rem] font-medium transition-colors',
                diagramMode === 'flowchart'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              流程图
            </button>
          </div>

          {diagramMode === 'component' && !isStaleFeaturePayload && data?.component_c4_dsl ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowRawDsl((prev) => !prev)}
              className="h-7 shrink-0 whitespace-nowrap px-2 text-[0.6875rem]"
            >
              {showRawDsl ? '隐藏 DSL' : 'DSL'}
            </Button>
          ) : null}

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="刷新架构与流程图"
            onClick={refresh}
            className="h-7 w-7 shrink-0"
          >
            <Icon
              name={status === 'loading' ? 'loader-4' : 'refresh'}
              className={cn('size-3.5', status === 'loading' && 'animate-spin')}
            />
          </Button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="m-3 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          data-feature-tree="true"
          className="flex w-56 shrink-0 flex-col overflow-y-auto border-e border-border/60 bg-muted/10 p-2"
        >
          <div className="mb-1.5 px-2 text-[0.6875rem] font-semibold text-muted-foreground">
            Feature 树 ({features.length})
          </div>
          {status === 'loading' && features.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>正在加载 Feature...</span>
            </div>
          ) : features.length === 0 ? (
            <div className="px-2 py-4 text-xs text-muted-foreground">
              暂无可展示的 Feature 模块。
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {features.map((feat) => {
                const selected = feat.feature_id === activeFeatureId;
                const badge = FEATURE_CHANGE_BADGE_MAP.get(feat.change) ?? {
                  label: feat.change,
                  dotClassName: 'bg-muted-foreground/50',
                };
                return (
                  <button
                    key={feat.feature_id}
                    type="button"
                    data-feature-node={feat.feature_id}
                    aria-pressed={selected}
                    onClick={() => handleSelectFeature(feat.feature_id)}
                    className={cn(
                      'flex flex-col gap-1 rounded-md px-2.5 py-1.5 text-start transition-colors',
                      selected
                        ? 'bg-interactive-selection text-foreground'
                        : 'hover:bg-interactive-hover',
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-medium text-foreground">
                        {feat.title}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.5625rem] font-medium text-muted-foreground">
                        <span className={cn('size-1.5 rounded-full', badge.dotClassName)} />
                        <span>{badge.label}</span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 font-mono text-[0.625rem] text-muted-foreground">
                      <span className="truncate">{feat.feature_id}</span>
                      <span className="shrink-0 tabular-nums">{feat.case_count} cases</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {diagramMode === 'component' ? (
          <div
            data-component-c4-panel="true"
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border/60 bg-muted/10 px-3 py-1.5 text-[0.6875rem] text-muted-foreground">
              <span>LikeC4 Component 视图（仅组件层）</span>
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-emerald-500" />
                  新增
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-amber-500" />
                  修改
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-full bg-rose-500" />
                  废弃
                </span>
              </div>
            </div>

            {showRawDsl && !isStaleFeaturePayload && data?.component_c4_dsl ? (
              <pre className="max-h-48 shrink-0 overflow-auto border-b border-border/70 bg-muted/30 p-3 font-mono text-[0.6875rem] text-foreground">
                {data.component_c4_dsl}
              </pre>
            ) : null}

            <div className="min-h-0 flex-1 overflow-auto bg-muted/20 p-4">
              {componentLayout && componentLayout.nodes.length > 0 ? (
                <svg
                  data-component-c4-diagram="true"
                  role="img"
                  aria-label={componentLayout.title}
                  viewBox={`0 0 ${componentLayout.width} ${componentLayout.height}`}
                  width={componentLayout.width}
                  height={componentLayout.height}
                  className="rounded-lg border border-border/60 bg-background"
                >
                  <defs>
                    <marker
                      id="c4-component-arrow"
                      markerWidth="8"
                      markerHeight="8"
                      refX="7"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0 0 L8 4 L0 8 Z" fill="#64748b" />
                    </marker>
                  </defs>

                  {componentLayout.groups.map((group) => (
                    <g key={group.id} data-c4-group={group.id}>
                      <rect
                        x={group.x}
                        y={group.y}
                        width={group.width}
                        height={group.height}
                        rx={10}
                        fill="#f8fafc"
                        stroke="#cbd5e1"
                        strokeDasharray="5 3"
                        strokeWidth={1.2}
                      />
                      <text
                        x={group.x + 12}
                        y={group.y + 15}
                        fontSize={11}
                        fontWeight={600}
                        fill="#475569"
                      >
                        {group.title}
                      </text>
                    </g>
                  ))}

                  {componentLayout.edges.map((edge) => {
                    const midX = (edge.x1 + edge.x2) / 2;
                    const midY = (edge.y1 + edge.y2) / 2 - 6;
                    const edgeColor =
                      edge.change === 'added'
                        ? '#10b981'
                        : edge.change === 'modified'
                          ? '#f59e0b'
                          : edge.change === 'deprecated'
                            ? '#ef4444'
                            : '#64748b';
                    return (
                      <g key={edge.id} data-c4-edge={edge.id}>
                        <path
                          d={`M ${edge.x1} ${edge.y1} C ${midX} ${edge.y1}, ${midX} ${edge.y2}, ${edge.x2} ${edge.y2}`}
                          fill="none"
                          stroke={edgeColor}
                          strokeWidth={1.5}
                          strokeDasharray={edge.change === 'deprecated' ? '4 3' : undefined}
                          markerEnd="url(#c4-component-arrow)"
                        />
                        {edge.label ? (
                          <text
                            x={midX}
                            y={midY}
                            textAnchor="middle"
                            fontSize={10}
                            fill="#475569"
                          >
                            {truncateLabel(edge.label, 24)}
                          </text>
                        ) : null}
                      </g>
                    );
                  })}

                  {componentLayout.nodes.map((node) => {
                    const style = C4_SVG_NODE_STYLE_MAP.get(node.change) ?? {
                      stroke: '#94a3b8',
                      fill: '#ffffff',
                      badgeBg: '#f1f5f9',
                      badgeText: '#475569',
                    };
                    const clickable = Boolean(node.source);
                    return (
                      <g
                        key={node.id}
                        transform={`translate(${node.x} ${node.y})`}
                        data-c4-component-node={node.id}
                        onClick={() => {
                          if (node.source) handleOpenSourceFile(node.source);
                        }}
                        style={clickable ? { cursor: 'pointer' } : undefined}
                      >
                        <rect
                          width={node.width}
                          height={node.height}
                          rx={8}
                          fill={style.fill}
                          stroke={style.stroke}
                          strokeWidth={1.5}
                          strokeDasharray={node.change === 'deprecated' ? '4 3' : undefined}
                        />
                        <text
                          x={12}
                          y={24}
                          fontSize={12}
                          fontWeight={700}
                          fill="#0f172a"
                        >
                          {truncateLabel(node.title, 22)}
                        </text>
                        <text
                          x={12}
                          y={44}
                          fontSize={10}
                          fill="#64748b"
                          fontFamily="ui-monospace, SFMono-Regular, monospace"
                        >
                          {truncateLabel(node.fdaId ?? node.kind, 26)}
                        </text>
                        {node.change !== 'existing' ? (
                          <>
                            <rect
                              x={node.width - 44}
                              y={10}
                              width={34}
                              height={16}
                              rx={4}
                              fill={style.badgeBg}
                            />
                            <text
                              x={node.width - 27}
                              y={21}
                              textAnchor="middle"
                              fontSize={9}
                              fontWeight={600}
                              fill={style.badgeText}
                            >
                              {FEATURE_CHANGE_BADGE_MAP.get(node.change)?.label ?? node.change}
                            </text>
                          </>
                        ) : null}
                        <title>
                          {[node.title, node.fdaId, node.source ? `点击查看 ${node.source}` : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </title>
                      </g>
                    );
                  })}
                </svg>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  {status === 'loading'
                    ? '正在编译 Component 组件图...'
                    : '当前 Feature 暂无 LikeC4 组件拓扑。'}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <aside
              data-case-tree="true"
              aria-label="单级 Case 列表"
              className="flex w-64 shrink-0 flex-col overflow-y-auto border-e border-border/60 bg-muted/10 p-2"
            >
              <div className="mb-1.5 px-2 text-[0.6875rem] font-semibold text-muted-foreground">
                用例流程列表 ({flatCases.length})
              </div>
              {flatCases.length === 0 ? (
                <div className="px-2 py-4 text-xs text-muted-foreground">
                  当前 Feature 下暂无关联 Case。
                </div>
              ) : (
                <ul className="flex flex-col gap-0.5">
                  {flatCases.map((item) => {
                    const selected = activeCase?.case_id === item.case_id;
                    const verdictMeta = CASE_VERDICT_BADGE_MAP.get(item.verdict) ?? {
                      label: item.verdict,
                      dotClassName: 'bg-muted-foreground/50',
                    };
                    return (
                      <li key={item.case_id}>
                        <button
                          type="button"
                          data-case-item={item.case_id}
                          aria-pressed={selected}
                          onClick={() => setSelectedCaseId(item.case_id)}
                          className={cn(
                            'flex w-full flex-col gap-1 rounded-md px-2.5 py-1.5 text-start transition-colors',
                            selected
                              ? 'bg-interactive-selection text-foreground'
                              : 'hover:bg-interactive-hover',
                          )}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-xs font-medium text-foreground">
                              {item.title}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.5625rem] font-medium text-foreground">
                              <span className={cn('size-1.5 rounded-full', verdictMeta.dotClassName)} />
                              <span>{verdictMeta.label}</span>
                            </span>
                          </div>
                          <span className="truncate font-mono text-[0.625rem] text-muted-foreground">
                            {item.case_id}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </aside>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {!activeCase ? (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  请在左侧选择一个 Case 查看垂直调用链流程图。
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 pb-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <h4 className="truncate text-sm font-semibold text-foreground">
                          {activeCase.title}
                        </h4>
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 text-[0.625rem] font-medium text-foreground">
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              CASE_VERDICT_BADGE_MAP.get(activeCase.verdict)?.dotClassName ??
                                'bg-muted-foreground/50',
                            )}
                          />
                          <span>
                            {CASE_VERDICT_BADGE_MAP.get(activeCase.verdict)?.label ??
                              activeCase.verdict}
                          </span>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[0.6875rem] text-muted-foreground">
                        <span>{activeCase.capability_id}</span>
                        <span>·</span>
                        <span className="truncate">{activeCase.source_path}</span>
                      </div>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-case-open-source="true"
                      onClick={() => handleOpenSourceFile(activeCase.source_path)}
                      className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
                    >
                      <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
                      <span>查看源文件</span>
                    </Button>
                  </div>

                  {activeCase.first_divergence_detail || activeCase.first_divergence_step_id ? (
                    <div
                      role="alert"
                      data-case-divergence="true"
                      className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                    >
                      <Icon name="error-warning" className="mt-0.5 size-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-semibold">
                          首次分叉点
                          {activeCase.first_divergence_step_id
                            ? `（${activeCase.first_divergence_step_id}）`
                            : ''}
                        </div>
                        {activeCase.first_divergence_detail ? (
                          <p className="mt-0.5 break-words">{activeCase.first_divergence_detail}</p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                    {sanitizedVerticalSvg ? (
                      <div
                        data-case-vertical-svg="true"
                        className="overflow-auto"
                        dangerouslySetInnerHTML={{ __html: sanitizedVerticalSvg }}
                      />
                    ) : (
                      <div className="py-8 text-center text-xs text-muted-foreground">
                        该 Case 暂未生成流程图 SVG。
                      </div>
                    )}
                  </div>

                  <div data-case-step-list="true" className="flex flex-col gap-2">
                    <h5 className="text-xs font-semibold text-foreground">
                      步骤契约摘要 ({activeCase.steps.length})
                    </h5>
                    <div className="flex flex-col gap-1.5">
                      {activeCase.steps.map((step, idx) => (
                        <div
                          key={`${step.step_id}-${idx}`}
                          data-case-step={step.step_id}
                          className={cn(
                            'rounded-md border px-3 py-2 text-xs',
                            step.first_divergence
                              ? 'border-destructive/50 bg-destructive/5'
                              : 'border-border/70 bg-background',
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-semibold text-foreground">
                                {idx + 1}. {step.step_id}
                              </span>
                              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
                                {step.kind}
                              </span>
                              <span className="text-[0.6875rem] text-muted-foreground">
                                {step.phase}
                              </span>
                            </div>
                            {step.status ? (
                              <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 font-mono text-[0.625rem] font-medium text-foreground">
                                <span
                                  className={cn(
                                    'size-1.5 rounded-full',
                                    step.status === 'PASS'
                                      ? 'bg-emerald-500'
                                      : step.status === 'FAIL'
                                        ? 'bg-rose-500'
                                        : 'bg-muted-foreground/50',
                                  )}
                                />
                                <span>{step.status}</span>
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1 font-mono text-[0.6875rem] text-muted-foreground">
                            {step.def_ref}
                          </div>
                          {step.summary ? (
                            <div className="mt-1 text-foreground">{step.summary}</div>
                          ) : null}
                          {step.detail ? (
                            <div className="mt-1 text-destructive">{step.detail}</div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const FeatureDiagramHubView: React.FC<FeatureDiagramHubViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  const scopeKey = `${normalizedTargetDirectory}::${sliceId ?? ''}`;
  return (
    <FeatureDiagramHubContent
      key={scopeKey}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
