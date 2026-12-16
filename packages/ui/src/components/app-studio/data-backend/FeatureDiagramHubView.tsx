import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useFeatureDiagramHub, type FlatCaseFlowItem } from '@/hooks/useAppStudioDataBackend';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import {
  useInlineCommentDraftStore,
  type InlineCommentDraftTarget,
} from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import {
  buildComponentC4Layout,
  sanitizeInlineSvg,
  type C4ChangeTag,
} from './componentC4Parser';
import { FeatureComponentC4Canvas } from './FeatureComponentC4Canvas';

type CaseOriginFilter = 'all' | 'current' | 'existing';

const CASE_CHANGE_BADGE_MAP = new Map<
  FlatCaseFlowItem['change'],
  { label: string; dotClassName: string }
>([
  ['added', { label: '本次新增', dotClassName: 'bg-emerald-500' }],
  ['modified', { label: '本次修改', dotClassName: 'bg-amber-500' }],
  ['existing', { label: '存量', dotClassName: 'bg-muted-foreground/50' }],
]);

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

const CASE_VERDICT_BADGE_MAP = new Map<
  FlatCaseFlowItem['verdict'],
  { label: string; dotClassName: string }
>([
  ['passed', { label: '通过', dotClassName: 'bg-emerald-500' }],
  ['failed', { label: '失败', dotClassName: 'bg-rose-500' }],
  ['unrecorded', { label: '未运行', dotClassName: 'bg-muted-foreground/50' }],
]);

const FeatureDiagramHubContent: React.FC<FeatureDiagramHubViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const [selectedFeatureId, setSelectedFeatureId] = React.useState<string | null>(null);
  const [diagramMode, setDiagramMode] = React.useState<'flowchart' | 'component'>('flowchart');
  const [caseOriginFilter, setCaseOriginFilter] = React.useState<CaseOriginFilter>('all');
  const [selectedCaseId, setSelectedCaseId] = React.useState<string | null>(null);
  const [selectedC4NodeId, setSelectedC4NodeId] = React.useState<string | null>(null);
  const [lastPinnedHint, setLastPinnedHint] = React.useState<string | null>(null);

  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const setActiveStageTab = useAppStudioStore((state) => state.setActiveStageTab);
  const setPreviewPath = useAppStudioStore((state) => state.setPreviewPath);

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

  const allFeatureCases = React.useMemo(() => {
    if (!data || isStaleFeaturePayload) return [];
    const all = data.cases;
    if (!activeFeatureId) return all;
    return all.filter((item) => !item.feature_id || item.feature_id === activeFeatureId);
  }, [activeFeatureId, data, isStaleFeaturePayload]);

  const caseOriginCounts = React.useMemo(() => {
    let current = 0;
    let existing = 0;
    for (const item of allFeatureCases) {
      if (item.change === 'added' || item.change === 'modified') {
        current += 1;
      } else {
        existing += 1;
      }
    }
    return { all: allFeatureCases.length, current, existing };
  }, [allFeatureCases]);

  const flatCases = React.useMemo(() => {
    if (caseOriginFilter === 'current') {
      return allFeatureCases.filter(
        (item) => item.change === 'added' || item.change === 'modified',
      );
    }
    if (caseOriginFilter === 'existing') {
      return allFeatureCases.filter((item) => item.change === 'existing');
    }
    return allFeatureCases;
  }, [allFeatureCases, caseOriginFilter]);

  const activeCase = React.useMemo(() => {
    if (flatCases.length === 0) return null;
    return flatCases.find((item) => item.case_id === selectedCaseId) ?? flatCases[0];
  }, [flatCases, selectedCaseId]);

  const componentLayout = React.useMemo(() => {
    if (isStaleFeaturePayload) return null;
    const dsl = data?.component_c4_dsl ?? '';
    return dsl.trim() ? buildComponentC4Layout(dsl) : null;
  }, [data?.component_c4_dsl, isStaleFeaturePayload]);

  const selectedC4Node = React.useMemo(() => {
    if (!componentLayout || !selectedC4NodeId) return null;
    return componentLayout.nodes.find((n) => n.id === selectedC4NodeId) ?? null;
  }, [componentLayout, selectedC4NodeId]);

  const sanitizedVerticalSvg = React.useMemo(
    () => (activeCase?.vertical_svg ? sanitizeInlineSvg(activeCase.vertical_svg) : ''),
    [activeCase?.vertical_svg],
  );

  const handleSelectFeature = (featureId: string) => {
    setSelectedFeatureId(featureId);
    setSelectedCaseId(null);
    setSelectedC4NodeId(null);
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

  const handleAttachSpecToChat = React.useCallback(
    (label: string, codeLines: string[], promptText?: string) => {
      const composerInline = useInputStore.getState().composerAddress?.inline ?? null;
      const inlineTarget: InlineCommentDraftTarget | null =
        composerInline ?? (targetDirectory ? { directory: targetDirectory, sessionKey: 'draft' } : null);
      if (inlineTarget) {
        useInlineCommentDraftStore.getState().addDraft(inlineTarget, {
          source: 'plan',
          fileLabel: label,
          startLine: 1,
          endLine: 1,
          language: 'yaml',
          code: codeLines.join('\n'),
          text: '',
        });
      }
      if (promptText) {
        useInputStore.getState().setPendingInputText(promptText, 'append');
      }
      setLastPinnedHint(`已引用到左侧对话：${label}`);
    },
    [targetDirectory],
  );

  const handleJumpToPreviewRoute = React.useCallback(
    (rawRoute: string | null | undefined) => {
      const cleaned = (rawRoute ?? '').trim().replace(/^ui-route:/, '');
      if (!cleaned) return;
      setPreviewPath(cleaned);
      setActiveStageTab('preview');
    },
    [setActiveStageTab, setPreviewPath],
  );

  const activeCaseUiRoute = React.useMemo(() => {
    if (activeCase?.ui_route) return activeCase.ui_route;
    const rawFromFeature = activeFeature?.ui_routes?.[0];
    return rawFromFeature ? rawFromFeature.replace(/^ui-route:/, '') : null;
  }, [activeCase?.ui_route, activeFeature?.ui_routes]);

  return (
    <div data-feature-diagram-hub="true" className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-foreground">
            {activeFeature ? activeFeature.title : '需求文档'}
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

        <div className="flex flex-wrap items-center gap-1.5">
          {diagramMode === 'flowchart' ? (
            <div
              role="group"
              aria-label="用例来源筛选"
              data-case-origin-filter-bar="true"
              className="inline-flex items-center gap-0.5 rounded-md bg-muted/50 p-0.5"
            >
              {(
                [
                  { id: 'all', label: `全部 (${caseOriginCounts.all})` },
                  { id: 'current', label: `本次新增 (${caseOriginCounts.current})` },
                  { id: 'existing', label: `存量 (${caseOriginCounts.existing})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={caseOriginFilter === opt.id}
                  data-case-origin-filter={opt.id}
                  onClick={() => setCaseOriginFilter(opt.id)}
                  className={cn(
                    'shrink-0 whitespace-nowrap rounded px-2 py-1 text-[0.6875rem] font-medium transition-colors',
                    caseOriginFilter === opt.id
                      ? 'bg-background text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}

          <div
            role="tablist"
            aria-label="视图模式切换"
            className="inline-flex items-center gap-0.5 rounded-md bg-muted/50 p-0.5"
          >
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
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="刷新需求文档"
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

      {lastPinnedHint ? (
        <div
          data-spec-pinned-hint="true"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-3 py-1 text-[0.6875rem] text-muted-foreground"
        >
          <span className="truncate">{lastPinnedHint}</span>
          <button
            type="button"
            onClick={() => setLastPinnedHint(null)}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            关闭
          </button>
        </div>
      ) : null}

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
          className="flex w-40 shrink-0 flex-col overflow-y-auto border-e border-border/60 bg-muted/10 p-2 lg:w-52"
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
          <FeatureComponentC4Canvas
            layout={componentLayout}
            loading={status === 'loading'}
            selectedNodeId={selectedC4NodeId}
            selectedNode={selectedC4Node}
            onSelectNode={(node) => {
              setSelectedC4NodeId(node.id);
              handleAttachSpecToChat(
                `组件 · ${node.title}`,
                [
                  `Component: ${node.title}`,
                  node.fdaId ? `ID: ${node.fdaId}` : `Kind: ${node.kind}`,
                  `Change: ${node.change}`,
                  node.source ? `Source: ${node.source}` : '',
                ].filter(Boolean),
              );
              if (node.source) handleOpenSourceFile(node.source);
            }}
            onOpenSourceFile={handleOpenSourceFile}
            onJumpToPreviewRoute={handleJumpToPreviewRoute}
          />
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <aside
              data-case-tree="true"
              aria-label="单级 Case 列表"
              className="flex w-44 shrink-0 flex-col overflow-y-auto border-e border-border/60 bg-muted/10 p-2 lg:w-60"
            >
              <div className="mb-1.5 px-2 text-[0.6875rem] font-semibold text-muted-foreground">
                用例流程列表 ({flatCases.length})
              </div>
              {flatCases.length === 0 ? (
                <div className="space-y-2 px-2 py-4 text-xs text-muted-foreground">
                  <p>
                    {caseOriginFilter === 'current'
                      ? '当前 Feature 下暂无本次新增用例。'
                      : caseOriginFilter === 'existing'
                        ? '当前 Feature 下暂无存量用例。'
                        : '当前 Feature 下暂无关联 Case。'}
                  </p>
                  {caseOriginFilter !== 'all' && allFeatureCases.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setCaseOriginFilter('all')}
                      className="text-foreground underline"
                    >
                      查看全部 ({allFeatureCases.length})
                    </button>
                  ) : null}
                </div>
              ) : (
                <ul className="flex flex-col gap-0.5">
                  {flatCases.map((item) => {
                    const selected = activeCase?.case_id === item.case_id;
                    const verdictMeta = CASE_VERDICT_BADGE_MAP.get(item.verdict) ?? {
                      label: item.verdict,
                      dotClassName: 'bg-muted-foreground/50',
                    };
                    const changeMeta = CASE_CHANGE_BADGE_MAP.get(item.change) ?? {
                      label: '存量',
                      dotClassName: 'bg-muted-foreground/50',
                    };
                    return (
                      <li key={item.case_id}>
                        <button
                          type="button"
                          data-case-item={item.case_id}
                          data-case-change={item.change}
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
                              <span className={cn('size-1.5 rounded-full', changeMeta.dotClassName)} />
                              <span>{changeMeta.label}</span>
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate font-mono text-[0.625rem] text-muted-foreground">
                              {item.case_id}
                            </span>
                            <span className="inline-flex shrink-0 items-center gap-1 text-[0.5625rem] text-muted-foreground">
                              <span className={cn('size-1.5 rounded-full', verdictMeta.dotClassName)} />
                              <span>{verdictMeta.label}</span>
                            </span>
                          </div>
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

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-case-derive-branch="true"
                        onClick={() =>
                          handleAttachSpecToChat(
                            `用例 · ${activeCase.title}`,
                            [
                              `Case: ${activeCase.case_id} (${activeCase.title})`,
                              `Capability: ${activeCase.capability_id}`,
                              `Source: ${activeCase.source_path}`,
                            ],
                            `请基于需求用例「${activeCase.title}」派生异常/边界分支场景，并同步更新对应的流程图。`,
                          )
                        }
                        className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
                      >
                        <Icon name="sparkling" className="size-3.5 shrink-0 text-muted-foreground" />
                        <span>派生异常分支</span>
                      </Button>

                      {activeCaseUiRoute ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          data-case-jump-preview="true"
                          onClick={() => handleJumpToPreviewRoute(activeCaseUiRoute)}
                          className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
                        >
                          <Icon name="global" className="size-3.5 shrink-0 text-muted-foreground" />
                          <span>跳到页面预览</span>
                        </Button>
                      ) : null}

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
                      步骤契约摘要 ({activeCase.steps.length}) · 点击步骤可引用到左侧对话
                    </h5>
                    <div className="flex flex-col gap-1.5">
                      {activeCase.steps.map((step, idx) => (
                        <button
                          key={`${step.step_id}-${idx}`}
                          type="button"
                          data-case-step={step.step_id}
                          onClick={() =>
                            handleAttachSpecToChat(
                              `步骤 · ${activeCase.title} > ${step.step_id}`,
                              [
                                `Case: ${activeCase.case_id} (${activeCase.title})`,
                                `Step #${idx + 1}: ${step.step_id} [${step.kind}/${step.phase}]`,
                                `Ref: ${step.def_ref}`,
                                step.summary ? `Summary: ${step.summary}` : '',
                                `Source: ${activeCase.source_path}`,
                              ].filter(Boolean),
                            )
                          }
                          className={cn(
                            'w-full cursor-pointer rounded-md border px-3 py-2 text-start text-xs transition-colors hover:border-foreground/40',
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
                        </button>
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
