import React from 'react';
import { StudioQueryBody } from './StudioQueryBody';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useFeatureDiagramHub, type FlatCaseFlowItem } from '@/hooks/useAppStudioDataBackend';
import { useAppStudioRunInsights } from '@/hooks/useAppStudioRunInsights';
import { resolveFilePathWithinDirectory } from '@/hooks/useAppStudioUiUtils';
import { stripSourceLineSuffix } from '@/lib/app-studio/appStudioUtils';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { currentWorkflowStep, useWorkflowLabels } from '../insights/workflowProgress';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { resolvePreviewWorkspaceKey, useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { MobileStudioChatContext } from '../host/mobileStudio';
import { useFilesViewTabsStore } from '@/stores/useFilesViewTabsStore';
import {
  useInlineCommentDraftStore,
  type InlineCommentDraftTarget,
} from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import { diagramRoleId, diagramRoles, scopeDiagram } from '../diagramRoles';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { CaseAaTextStepsView } from './CaseAaTextStepsView';
import { CaseSequenceDiagramView } from './CaseSequenceDiagramView';
import { DiagramFilterDropdowns } from './DiagramFilterDropdowns';
import { FeatureComponentC4Canvas } from './FeatureComponentC4Canvas';

type CaseOriginFilter = 'all' | 'current' | 'existing';
type CaseRenderMode = 'sequence' | 'aa-text';

const CASE_CHANGE_BADGE_MAP = new Map<
  FlatCaseFlowItem['change'],
  { label: string; dotClassName: string }
>([
  ['added', { label: '本次新增', dotClassName: 'bg-[var(--status-warning)]' }],
  ['modified', { label: '本次修改', dotClassName: 'bg-[var(--status-warning)]' }],
  ['existing', { label: '存量', dotClassName: 'bg-muted-foreground/50' }],
]);

function basenameOf(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

interface FeatureDiagramHubViewProps {
  targetDirectory: string;
  sliceId: string | null;
  previewMode?: 'live' | 'draft' | 'detached';
}

const FeatureDiagramHubContent: React.FC<FeatureDiagramHubViewProps & { workspace: string }> = ({
  targetDirectory,
  sliceId,
  previewMode,
  workspace,
}) => {
  const { t } = useI18n();
  const [diagramMode, setDiagramMode] = React.useState<'flowchart' | 'component'>('component');
  const [caseRenderMode, setCaseRenderMode] = React.useState<CaseRenderMode>('sequence');
  const [caseOriginFilter, setCaseOriginFilter] = React.useState<CaseOriginFilter>('all');
  const [foldAuthMiddleware, setFoldAuthMiddleware] = React.useState(true);
  const [selectedFeaturesOverride, setSelectedFeaturesOverride] = React.useState<Set<string> | null>(null);
  const [selectedCaseId, setSelectedCaseId] = React.useState<string | null>(null);
  const [lastPinnedHint, setLastPinnedHint] = React.useState<string | null>(null);

  const mobile = React.useContext(MobileStudioChatContext);
  const setActiveStageTab = useAppStudioStore((state) => state.setActiveStageTab);
  const setPreviewPath = useAppStudioStore((state) => state.setPreviewPath);

  const { status, data, error, refresh } = useFeatureDiagramHub({
    enabled: true,
    targetDirectory,
    sliceId,
    selectedFeatureId: null,
    featureIds: '*',
  });

  const detached = previewMode === 'detached';
  const { data: insightsData } = useAppStudioRunInsights({
    enabled: Boolean(sliceId && targetDirectory && !detached),
    targetDirectory,
    sliceId,
  });
  const { stageLabel } = useWorkflowLabels();
  const architectureBanner = React.useMemo(() => {
    if (detached || !sliceId || !insightsData || insightsData.sliceId !== sliceId || !insightsData.workflowStepsComplete) {
      return null;
    }
    const steps = insightsData.workflowSteps;
    const clarify = steps.find((entry) => entry.stage === 'clarify');
    const spec = steps.find((entry) => entry.stage === 'spec' || entry.stage === 'repro' || entry.stage === 'pin');
    const review = steps.find((entry) => entry.stage === 'spec-review');
    const current = currentWorkflowStep(steps);
    const clarifySettled = !clarify || clarify.status === 'passed' || clarify.status === 'skipped';
    if (!clarifySettled) {
      const hasDraftDelta = Boolean(
        data?.features.some((feature) => feature.change === 'added' || feature.change === 'modified'),
      );
      return hasDraftDelta
        ? {
            tone: 'draft' as const,
            title: 'S0 架构草稿 · 待确认页面',
            detail: '当前仅展示初步架构草稿；在「页面预览」确认页面并点击「生成架构设计」后，将生成完整骨架与时序用例。',
          }
        : {
            tone: 'draft' as const,
            title: '页面原型阶段 · 尚未生成系统架构',
            detail: '下方仅展示项目存量基线结构。请先在「页面预览」确认页面原型并点击「生成架构设计」，系统将基于确认页面生成完整架构、骨架与时序用例。',
          };
    }
    const specSealed = Boolean(
      (spec && spec.status === 'passed' && (!review || review.status === 'passed' || review.status === 'skipped')) ||
        ['spec_sealed', 'verified', 'finalized'].includes(insightsData.lifecycle.toLowerCase()),
    );
    if (specSealed) {
      return {
        tone: 'sealed' as const,
        title: '架构与契约已锁定',
        detail: insightsData.lifecycle === 'finalized' ? '当前需求已完成交付归档。' : '已进入代码实现与验证阶段。',
      };
    }
    if (spec?.status === 'waiting' && (!review || review.status === 'passed' || review.status === 'skipped')) {
      return {
        tone: 'ready' as const,
        title: '架构与契约设计已完成',
        detail: '独立评审已通过，审阅无误后可点击顶部或会话中的「确认架构并生成代码」。',
      };
    }
    if (current?.status === 'running') {
      return {
        tone: 'running' as const,
        title: `架构与契约生成中 · ${stageLabel(current)}`,
        detail: '正在补全骨架、接口契约与时序用例流程图，完成后会提示确认并生成代码。',
      };
    }
    if (current && (current.status === 'failed' || current.status === 'blocked')) {
      return {
        tone: 'warning' as const,
        title: `${stageLabel(current)}未通过`,
        detail: '正在或等待修补评审发现的问题，请在左侧会话查看详情。',
      };
    }
    return {
      tone: 'draft' as const,
      title: '架构与契约整理中',
      detail: '骨架与时序用例尚未完成评审，请在左侧会话推进或查看进度。',
    };
  }, [data, detached, insightsData, sliceId, stageLabel]);
  const choice = useAppStudioStageStore((state) => state.diagramRoleByWorkspace[workspace]);
  const accounts = useAppStudioStageStore((state) =>
    detached ? null : state.previewAuthByDir[targetDirectory]?.actors,
  );
  const previewId = useAppStudioStageStore((state) =>
    detached ? null : (previewMode === 'draft' ? state.draftActorIdByDir : state.selectedActorIdByDir)[targetDirectory],
  );
  const actors = React.useMemo(
    () => diagramRoles(data, accounts, previewMode === 'draft'),
    [accounts, data, previewMode],
  );
  const account = accounts?.find((item) => item.actor_id === previewId);
  const activeRole = choice
    ? actors.find((actor) => actor.actor_id === choice.roleId)
    : actors.find((actor) => previewId && actor.previewActorId === previewId)
      ?? (account && actors.find((actor) => actor.actor_id === diagramRoleId(account.role)));
  const { features, cases, edges } = React.useMemo(() => scopeDiagram(data, activeRole), [data, activeRole]);
  const databaseLabel = data?.database_label || 'PostgreSQL';

  const actorLabelMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const actor of actors) {
      map.set(actor.actor_id, actor.label);
    }
    return map;
  }, [actors]);

  const featureTitleMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const feat of features) {
      map.set(feat.feature_id, feat.title);
    }
    return map;
  }, [features]);

  const defaultSelectedFeatures = React.useMemo(() => {
    if (activeRole) return new Set(features.map((f) => f.feature_id));
    const changed = features.filter((f) => f.change === 'added' || f.change === 'modified');
    if (changed.length > 0) {
      return new Set(changed.map((f) => f.feature_id));
    }
    const withCases = features.filter((f) => f.case_count > 0);
    if (withCases.length > 0) {
      return new Set(withCases.map((f) => f.feature_id));
    }
    return new Set(features.map((f) => f.feature_id));
  }, [features, activeRole]);

  const selectedFeatures = React.useMemo(() => {
    if (!selectedFeaturesOverride) return defaultSelectedFeatures;
    const valid = new Set(
      Array.from(selectedFeaturesOverride).filter((id) =>
        features.some((f) => f.feature_id === id),
      ),
    );
    return valid.size > 0 ? valid : defaultSelectedFeatures;
  }, [selectedFeaturesOverride, defaultSelectedFeatures, features]);

  const filteredCasesBeforeOrigin = React.useMemo(() => cases.filter(
    (item) => !selectedFeatures.size || !item.feature_id || selectedFeatures.has(item.feature_id),
  ), [cases, selectedFeatures]);

  const caseOriginCounts = React.useMemo(() => {
    let current = 0;
    let existing = 0;
    for (const item of filteredCasesBeforeOrigin) {
      if (item.change === 'added' || item.change === 'modified') {
        current += 1;
      } else {
        existing += 1;
      }
    }
    return { all: filteredCasesBeforeOrigin.length, current, existing };
  }, [filteredCasesBeforeOrigin]);

  const flatCases = React.useMemo(() => {
    if (caseOriginFilter === 'current') {
      return filteredCasesBeforeOrigin.filter(
        (item) => item.change === 'added' || item.change === 'modified',
      );
    }
    if (caseOriginFilter === 'existing') {
      return filteredCasesBeforeOrigin.filter((item) => item.change === 'existing');
    }
    return filteredCasesBeforeOrigin;
  }, [filteredCasesBeforeOrigin, caseOriginFilter]);

  const groupedCases = React.useMemo(() => {
    const groups: Array<{ key: string; label: string; items: FlatCaseFlowItem[] }> = [];
    const byKey = new Map<string, { key: string; label: string; items: FlatCaseFlowItem[] }>();
    for (const item of flatCases) {
      const featureLabel = item.feature_id
        ? (featureTitleMap.get(item.feature_id) ?? item.feature_id)
        : '默认模块';
      const cap = item.capability_id || 'default';
      const key = `${item.feature_id || 'default'}::${cap}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.items.push(item);
      } else {
        const entry = { key, label: `${featureLabel} / ${cap}`, items: [item] };
        byKey.set(key, entry);
        groups.push(entry);
      }
    }
    return groups;
  }, [flatCases, featureTitleMap]);

  const activeCase = React.useMemo(() => {
    if (flatCases.length === 0) return null;
    return flatCases.find((item) => item.case_id === selectedCaseId) ?? flatCases[0];
  }, [flatCases, selectedCaseId]);

  const activeCaseFeature = React.useMemo(() => {
    if (!activeCase?.feature_id) return features[0] ?? null;
    return features.find((f) => f.feature_id === activeCase.feature_id) ?? null;
  }, [activeCase?.feature_id, features]);

  const activeCaseActorLabel = React.useMemo(() => {
    if (!activeCase) return '游客';
    const actorId = diagramRoleId(activeCase.auth_actor);
    return actorLabelMap.get(actorId) ?? actorId;
  }, [activeCase, actorLabelMap]);

  const caseSource = resolveFilePathWithinDirectory(targetDirectory, stripSourceLineSuffix(activeCase?.source_path ?? ''));

  const handleAttachSpecToChat = React.useCallback(
    (label: string, codeLines: string[]) => {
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
    const rawFromFeature = activeCaseFeature?.ui_routes?.[0];
    return rawFromFeature ? rawFromFeature.replace(/^ui-route:/, '') : null;
  }, [activeCase?.ui_route, activeCaseFeature?.ui_routes]);

  const handleSelectModuleFromC4 = React.useCallback((featureId: string) => {
    setSelectedFeaturesOverride(new Set([featureId]));
    setSelectedCaseId(null);
    setDiagramMode('flowchart');
  }, []);

  return (
    <div data-feature-diagram-hub="true" className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-edge-muted bg-background px-3 py-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <DiagramFilterDropdowns
            actors={actors}
            activeRole={activeRole}
            onChangeRole={(role) => {
              const stage = useAppStudioStageStore.getState();
              const actorId = role?.previewActorId;
              if (previewMode === 'draft' && actorId) stage.setDraftPreviewActor(targetDirectory, actorId);
              stage.setDiagramRole(workspace, {
                roleId: role?.actor_id ?? null,
                pendingPreviewActorId: previewMode === 'live' && actorId !== previewId ? actorId : undefined,
              });
              setSelectedFeaturesOverride(null);
              setCaseOriginFilter('all');
              setSelectedCaseId(null);
            }}
            features={features}
            selectedFeatures={selectedFeatures}
            onChangeSelectedFeatures={(next) => {
              setSelectedFeaturesOverride(next);
              setSelectedCaseId(null);
            }}
          />

          {data && diagramMode === 'flowchart' ? (
            <div
              role="group"
              aria-label="用例来源筛选"
              data-case-origin-filter-bar="true"
              className="inline-flex max-w-full flex-wrap items-center gap-0.5 oc-recessed rounded-lg p-0.5"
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
                    'shrink-0 whitespace-nowrap rounded px-2 py-1 typography-micro font-medium transition-colors',
                    caseOriginFilter === opt.id
                      ? 'oc-raised text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="tablist"
            aria-label="视图模式切换"
            className="inline-flex max-w-full flex-wrap items-center gap-0.5 oc-recessed rounded-lg p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={diagramMode === 'component'}
              data-diagram-mode="component"
              onClick={() => setDiagramMode('component')}
              className={cn(
                'shrink-0 whitespace-nowrap rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                diagramMode === 'component'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('studio.architecture.title')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={diagramMode === 'flowchart'}
              data-diagram-mode="flowchart"
              onClick={() => setDiagramMode('flowchart')}
              className={cn(
                'shrink-0 whitespace-nowrap rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                diagramMode === 'flowchart'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t('studio.architecture.sequenceCases')}
            </button>
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="刷新架构设计"
            onClick={refresh}
            className="oc-quiet-icon size-7 shrink-0 rounded-lg"
          >
            <Icon
              name={status === 'loading' ? 'loader-4' : 'refresh'}
              className={cn('size-3.5', status === 'loading' && 'animate-spin')}
            />
          </Button>
        </div>
      </div>

      {architectureBanner ? (
        <div
          role="status"
          data-architecture-phase-banner={architectureBanner.tone}
          className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-edge-muted bg-muted/20 px-3 py-1.5 typography-micro text-muted-foreground"
        >
          {architectureBanner.tone === 'running' ? (
            <Spinner className="size-3 shrink-0 text-[var(--status-info)]" aria-hidden />
          ) : (
            <span
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                architectureBanner.tone === 'ready' || architectureBanner.tone === 'sealed'
                  ? 'bg-[var(--status-success)]'
                  : architectureBanner.tone === 'warning'
                    ? 'bg-[var(--status-error)]'
                    : 'bg-[var(--status-warning)]',
              )}
            />
          )}
          <span className="font-medium text-foreground">{architectureBanner.title}</span>
          <span className="truncate">{architectureBanner.detail}</span>
        </div>
      ) : null}

      {lastPinnedHint ? (
        <div
          data-spec-pinned-hint="true"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-edge-muted bg-muted/20 px-3 py-1 typography-micro text-muted-foreground"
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

      <StudioQueryBody error={error} hasData={Boolean(data)}>
        {diagramMode === 'component' ? (
          <FeatureComponentC4Canvas
            loading={status === 'loading'}
            actors={activeRole ? [activeRole] : actors}
            features={features}
            cases={cases}
            roleModuleEdges={edges}
            databaseLabel={databaseLabel}
            selectedFeatures={selectedFeatures}
            onSelectModuleForFlow={handleSelectModuleFromC4}
            onAttachC4ItemToChat={handleAttachSpecToChat}
            onJumpToPreviewRoute={handleJumpToPreviewRoute}
          />
        ) : (
          <div className="@container/diagram flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden @[640px]/diagram:flex-row">
              {/* Left Verdict-Free Case Tree */}
              <aside
                data-case-tree="true"
                aria-label="用例列表"
                className="flex max-h-44 w-full shrink-0 flex-col overflow-y-auto border-b border-edge-muted p-2 @[640px]/diagram:max-h-none @[640px]/diagram:w-56 @[640px]/diagram:border-b-0 @[640px]/diagram:border-e"
              >
              <div className="mb-1.5 flex items-center justify-between px-2 typography-micro font-semibold text-muted-foreground">
                <span>用例列表 ({flatCases.length})</span>
              </div>
              {status === 'loading' && flatCases.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
                  <Icon name="loader-4" className="size-4 animate-spin" />
                  <span>正在加载用例...</span>
                </div>
              ) : flatCases.length === 0 ? (
                <div className="space-y-2 px-2 py-4 text-xs text-muted-foreground">
                  <p>
                    {caseOriginFilter === 'current'
                      ? '当前筛选条件下暂无本次新增用例。'
                      : caseOriginFilter === 'existing'
                        ? '当前筛选条件下暂无存量用例。'
                        : '当前筛选条件下暂无关联用例。'}
                  </p>
                  {caseOriginFilter !== 'all' && filteredCasesBeforeOrigin.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setCaseOriginFilter('all')}
                      className="text-foreground underline"
                    >
                      查看全部 ({filteredCasesBeforeOrigin.length})
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {groupedCases.map((group) => (
                    <div key={group.key} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between px-2 typography-micro font-semibold text-muted-foreground">
                        <span className="truncate font-mono">{group.label}</span>
                        <span className="shrink-0 tabular-nums">{group.items.length}</span>
                      </div>
                      <ul className="flex flex-col gap-0.5">
                        {group.items.map((item) => {
                          const selected = activeCase?.case_id === item.case_id;
                          const changeMeta = CASE_CHANGE_BADGE_MAP.get(item.change) ?? {
                            label: '存量',
                            dotClassName: 'bg-muted-foreground/50',
                          };
                          const itemActorId = diagramRoleId(item.auth_actor);
                          const itemActorLabel = actorLabelMap.get(itemActorId) ?? itemActorId;
                          return (
                            <li key={item.case_id}>
                              <button
                                type="button"
                                data-case-item={item.case_id}
                                data-case-change={item.change}
                                aria-pressed={selected}
                                onClick={() => setSelectedCaseId(item.case_id)}
                                className={cn(
                                  'flex w-full flex-col gap-1 rounded-md px-2.5 py-2 text-start transition-colors',
                                  selected
                                    ? 'bg-interactive-selection text-foreground'
                                    : 'hover:bg-interactive-hover',
                                )}
                              >
                                <span className="line-clamp-2 text-xs font-medium leading-snug text-foreground">
                                  {item.title}
                                </span>
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="truncate rounded bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
                                    {itemActorLabel}
                                  </span>
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 typography-micro font-medium text-foreground">
                                    <span
                                      className={cn('size-1.5 rounded-full', changeMeta.dotClassName)}
                                    />
                                    <span>{changeMeta.label}</span>
                                  </span>
                                </div>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </aside>

            {/* Right Single-Case Canvas: Sequence Diagram or AA Text Steps */}
            <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4">
              {!activeCase ? (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  请在左侧选择一个用例查看时序图与步骤说明。
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {/* Case Header (no verdict badge) */}
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-edge-muted pb-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <h4 className="text-sm font-semibold leading-snug text-foreground">
                        {activeCase.title}
                      </h4>
                      <div className="flex flex-wrap items-center gap-2 typography-micro text-muted-foreground">
                        <span className="rounded bg-muted/70 px-1.5 py-0.5 font-medium text-foreground">
                          角色：{activeCaseActorLabel}
                        </span>
                        <span className="font-mono">{activeCase.capability_id}</span>
                        <span>·</span>
                        <span
                          title={activeCase.source_path}
                          className="max-w-[20rem] truncate font-mono"
                        >
                          {basenameOf(activeCase.source_path)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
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
                        disabled={!caseSource.ok}
                        title={caseSource.ok ? caseSource.relativePath : caseSource.reason}
                        onClick={() => {
                          if (!caseSource.ok) return;
                          if (mobile) {
                            useAppStudioStageStore.getState().openCodeDrawer({
                              mode: 'file',
                              filePath: caseSource.relativePath,
                              targetDirectory: caseSource.rootDirectory,
                            });
                            return;
                          }
                          useFilesViewTabsStore.getState().setSelectedPath(caseSource.rootDirectory, caseSource.resolvedPath);
                          setActiveStageTab('code');
                        }}
                        className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
                      >
                        <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
                        <span>查看源文件</span>
                      </Button>
                    </div>
                  </div>

                  {/* Sub-toolbar: Sequence Diagram | AA Text Steps + Auth Middleware Fold Toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      role="tablist"
                      aria-label="用例视图切换"
                      className="inline-flex max-w-full flex-wrap items-center gap-0.5 oc-recessed rounded-lg p-0.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={caseRenderMode === 'sequence'}
                        data-case-render-mode="sequence"
                        onClick={() => setCaseRenderMode('sequence')}
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                          caseRenderMode === 'sequence'
                            ? 'oc-raised text-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        时序图
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={caseRenderMode === 'aa-text'}
                        data-case-render-mode="aa-text"
                        onClick={() => setCaseRenderMode('aa-text')}
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                          caseRenderMode === 'aa-text'
                            ? 'oc-raised text-foreground'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        文本步骤 (AA)
                      </button>
                    </div>

                    <label className="inline-flex cursor-pointer items-center gap-1.5 typography-micro text-muted-foreground select-none">
                      <input
                        type="checkbox"
                        data-fold-auth-middleware="true"
                        checked={foldAuthMiddleware}
                        onChange={(e) => setFoldAuthMiddleware(e.target.checked)}
                        className="size-3.5 rounded border-border accent-foreground"
                      />
                      <span>折叠鉴权中间件查询</span>
                    </label>
                  </div>

                  {activeCase.first_divergence_detail || activeCase.first_divergence_step_id ? (
                    <div
                      role="alert"
                      data-case-divergence="true"
                      className="flex items-start gap-2 rounded-lg bg-[color-mix(in_srgb,var(--status-error)_9%,transparent)] p-3 text-xs text-[var(--status-error-text)]"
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

                  {caseRenderMode === 'sequence' ? (
                    <CaseSequenceDiagramView
                      activeCase={activeCase}
                      databaseLabel={databaseLabel}
                      actorLabel={activeCaseActorLabel}
                      foldAuthMiddleware={foldAuthMiddleware}
                      onSelectStep={(label, codeLines) => handleAttachSpecToChat(label, codeLines)}
                    />
                  ) : (
                    <CaseAaTextStepsView
                      activeCase={activeCase}
                      actorLabel={activeCaseActorLabel}
                      foldAuthMiddleware={foldAuthMiddleware}
                      onSelectStep={(label, codeLines) => handleAttachSpecToChat(label, codeLines)}
                      onCopied={(msg) => setLastPinnedHint(msg)}
                    />
                  )}
                </div>
              )}
            </div>
            </div>
          </div>
        )}
      </StudioQueryBody>
    </div>
  );
};

export const FeatureDiagramHubView: React.FC<FeatureDiagramHubViewProps> = ({
  targetDirectory,
  sliceId,
  previewMode = 'live',
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  // A root chat may display a requirement's diagrams while its preview still targets the root.
  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, normalizedTargetDirectory);
  const workspace = previewMode === 'detached' ? 'detached:' + workspaceKey : workspaceKey;
  return (
    <FeatureDiagramHubContent
      key={workspace}
      workspace={workspace}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
      previewMode={previewMode}
    />
  );
};
