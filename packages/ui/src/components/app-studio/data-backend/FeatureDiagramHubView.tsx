import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useFeatureDiagramHub, type FlatCaseFlowItem } from '@/hooks/useAppStudioDataBackend';
import { resolveFilePathWithinDirectory, writePreviewPathQueryParam } from '@/hooks/useAppStudioPreviewBridge';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useFilesViewTabsStore } from '@/stores/useFilesViewTabsStore';
import {
  useInlineCommentDraftStore,
  type InlineCommentDraftTarget,
} from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { CaseAaTextStepsView } from './CaseAaTextStepsView';
import { CaseSequenceDiagramView } from './CaseSequenceDiagramView';
import { buildComponentC4Layout } from './componentC4Parser';
import type { DataBackendTarget } from './DataBackendPane';
import { DiagramFilterDropdowns } from './DiagramFilterDropdowns';
import { FeatureComponentC4Canvas } from './FeatureComponentC4Canvas';

type CaseOriginFilter = 'all' | 'current' | 'existing';
type CaseRenderMode = 'sequence' | 'aa-text';

const CASE_CHANGE_BADGE_MAP = new Map<
  FlatCaseFlowItem['change'],
  { label: string; dotClassName: string }
>([
  ['added', { label: '本次新增', dotClassName: 'bg-amber-500' }],
  ['modified', { label: '本次修改', dotClassName: 'bg-amber-500' }],
  ['existing', { label: '存量', dotClassName: 'bg-muted-foreground/50' }],
]);

const EMPTY_FEATURES: NonNullable<ReturnType<typeof useFeatureDiagramHub>['data']>['features'] = [];
const EMPTY_ACTORS: NonNullable<ReturnType<typeof useFeatureDiagramHub>['data']>['actors'] = [];
const EMPTY_ROLE_EDGES: NonNullable<ReturnType<typeof useFeatureDiagramHub>['data']>['role_module_edges'] = [];

function sourceFilePath(path: string): string {
  return path.trim().replace(/(?::\d+)+$/, '');
}

function basenameOf(path: string): string {
  const parts = path.split('/');
  return parts[parts.length - 1] || path;
}

interface FeatureDiagramHubViewProps {
  targetDirectory: string;
  sliceId: string | null;
  onOpenConfiguration: (target: DataBackendTarget) => void;
}

const FeatureDiagramHubContent: React.FC<FeatureDiagramHubViewProps> = ({
  targetDirectory,
  sliceId,
  onOpenConfiguration,
}) => {
  const { t } = useI18n();
  const [diagramMode, setDiagramMode] = React.useState<'flowchart' | 'component'>('component');
  const [caseRenderMode, setCaseRenderMode] = React.useState<CaseRenderMode>('sequence');
  const [caseOriginFilter, setCaseOriginFilter] = React.useState<CaseOriginFilter>('all');
  const [foldAuthMiddleware, setFoldAuthMiddleware] = React.useState(true);
  const [selectedRolesOverride, setSelectedRolesOverride] = React.useState<Set<string> | null>(null);
  const [selectedFeaturesOverride, setSelectedFeaturesOverride] = React.useState<Set<string> | null>(null);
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
    selectedFeatureId: null,
    featureIds: '*',
  });

  const features = data?.features ?? EMPTY_FEATURES;
  const actors = data?.actors ?? EMPTY_ACTORS;
  const roleModuleEdges = data?.role_module_edges ?? EMPTY_ROLE_EDGES;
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

  const defaultSelectedRoles = React.useMemo(() => {
    return new Set(actors.map((a) => a.actor_id));
  }, [actors]);

  const defaultSelectedFeatures = React.useMemo(() => {
    const changed = features.filter((f) => f.change === 'added' || f.change === 'modified');
    if (changed.length > 0) {
      return new Set(changed.map((f) => f.feature_id));
    }
    const withCases = features.filter((f) => f.case_count > 0);
    if (withCases.length > 0) {
      return new Set(withCases.map((f) => f.feature_id));
    }
    return new Set(features.map((f) => f.feature_id));
  }, [features]);

  const selectedRoles = React.useMemo(() => {
    if (!selectedRolesOverride) return defaultSelectedRoles;
    const valid = new Set(
      Array.from(selectedRolesOverride).filter((id) => actors.some((a) => a.actor_id === id)),
    );
    return valid.size > 0 ? valid : defaultSelectedRoles;
  }, [selectedRolesOverride, defaultSelectedRoles, actors]);

  const selectedFeatures = React.useMemo(() => {
    if (!selectedFeaturesOverride) return defaultSelectedFeatures;
    const valid = new Set(
      Array.from(selectedFeaturesOverride).filter((id) =>
        features.some((f) => f.feature_id === id),
      ),
    );
    return valid.size > 0 ? valid : defaultSelectedFeatures;
  }, [selectedFeaturesOverride, defaultSelectedFeatures, features]);

  const filteredCasesBeforeOrigin = React.useMemo(() => {
    if (!data) return [];
    const hasFeatureFilter = features.length > 0 && selectedFeatures.size > 0;
    const hasRoleFilter = actors.length > 0 && selectedRoles.size > 0;
    return data.cases.filter((item) => {
      if (hasFeatureFilter && item.feature_id && !selectedFeatures.has(item.feature_id)) {
        return false;
      }
      if (hasRoleFilter) {
        const caseActor = item.auth_actor || 'guest';
        if (actorLabelMap.has(caseActor) && !selectedRoles.has(caseActor)) {
          return false;
        }
      }
      return true;
    });
  }, [data, features.length, selectedFeatures, actors.length, selectedRoles, actorLabelMap]);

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
    const actorId = activeCase.auth_actor || 'guest';
    return actorLabelMap.get(actorId) ?? actorId;
  }, [activeCase, actorLabelMap]);

  const componentLayout = React.useMemo(() => {
    const dsl = data?.component_c4_dsl ?? '';
    return dsl.trim() ? buildComponentC4Layout(dsl) : null;
  }, [data?.component_c4_dsl]);

  const selectedC4Node = React.useMemo(() => {
    if (!componentLayout || !selectedC4NodeId) return null;
    return componentLayout.nodes.find((n) => n.id === selectedC4NodeId) ?? null;
  }, [componentLayout, selectedC4NodeId]);

  const caseSource = resolveFilePathWithinDirectory(targetDirectory, sourceFilePath(activeCase?.source_path ?? ''));

  const handleOpenSourceFile = (sourcePath: string) => {
    const cleanedPath = sourceFilePath(sourcePath);
    if (!cleanedPath) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleanedPath,
      targetDirectory,
    });
  };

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
      writePreviewPathQueryParam(cleaned);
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

  const openResource = (id: string) => {
    const name = id.slice(id.indexOf(':') + 1).trim();
    if (id.startsWith('ui-route:') || id.startsWith('ui:')) {
      handleJumpToPreviewRoute(name);
    } else if (id.startsWith('mod:') || id.startsWith('domain:')) {
      const feature = features.find((item) => item.feature_id === name);
      if (!feature) return false;
      onOpenConfiguration({ section: 'openapi', module: feature });
    } else if (id.startsWith('api:')) {
      onOpenConfiguration({ section: 'openapi', module: { title: name, route_ids: [id] } });
    } else if (id.startsWith('table:')) {
      onOpenConfiguration({ section: 'database', table: name });
    } else if (id === 'db:primary') {
      onOpenConfiguration({ section: 'database' });
    } else {
      return false;
    }
    return true;
  };

  return (
    <div data-feature-diagram-hub="true" className="flex h-full min-h-0 flex-col bg-background">
      {/* Shared Top Bar: Multi-select Role & Module Filters + Origin Filter + Mode Switch */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <DiagramFilterDropdowns
            actors={actors}
            selectedRoles={selectedRoles}
            onChangeSelectedRoles={(next) => {
              setSelectedRolesOverride(next);
              setSelectedCaseId(null);
            }}
            features={features}
            selectedFeatures={selectedFeatures}
            onChangeSelectedFeatures={(next) => {
              setSelectedFeaturesOverride(next);
              setSelectedCaseId(null);
            }}
          />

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
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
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
              {t('studio.architecture.title')}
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
              {t('studio.architecture.sequenceCases')}
            </button>
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="刷新架构设计"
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
        {diagramMode === 'component' ? (
          <FeatureComponentC4Canvas
            layout={componentLayout}
            loading={status === 'loading'}
            selectedNodeId={selectedC4NodeId}
            selectedNode={selectedC4Node}
            actors={actors}
            features={features}
            cases={data?.cases ?? []}
            roleModuleEdges={roleModuleEdges}
            databaseLabel={databaseLabel}
            selectedRoles={selectedRoles}
            selectedFeatures={selectedFeatures}
            onOpenResource={openResource}
            onAttachC4ItemToChat={handleAttachSpecToChat}
            onSelectNode={(node) => {
              if (node.fdaId && openResource(node.fdaId)) return;
              if (node.kind === 'datastore') return onOpenConfiguration({ section: 'database' });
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
          />
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left Verdict-Free Case Tree */}
            <aside
              data-case-tree="true"
              aria-label="用例列表"
              className="flex w-52 shrink-0 flex-col overflow-y-auto border-e border-border/60 bg-muted/10 p-2 lg:w-64"
            >
              <div className="mb-1.5 flex items-center justify-between px-2 text-[0.6875rem] font-semibold text-muted-foreground">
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
                      <div className="flex items-center justify-between px-2 text-[0.625rem] font-semibold text-muted-foreground">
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
                          const itemActorId = item.auth_actor || 'guest';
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
                                  <span className="truncate rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[0.5625rem] text-muted-foreground">
                                    {itemActorLabel}
                                  </span>
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.5625rem] font-medium text-foreground">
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
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {!activeCase ? (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  请在左侧选择一个用例查看时序图与步骤说明。
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {/* Case Header (no verdict badge) */}
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 pb-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <h4 className="text-sm font-semibold leading-snug text-foreground">
                        {activeCase.title}
                      </h4>
                      <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] text-muted-foreground">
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
                      className="inline-flex items-center gap-0.5 rounded-md bg-muted/50 p-0.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={caseRenderMode === 'sequence'}
                        data-case-render-mode="sequence"
                        onClick={() => setCaseRenderMode('sequence')}
                        className={cn(
                          'shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-[0.6875rem] font-medium transition-colors',
                          caseRenderMode === 'sequence'
                            ? 'bg-background text-foreground shadow-2xs'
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
                          'shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-[0.6875rem] font-medium transition-colors',
                          caseRenderMode === 'aa-text'
                            ? 'bg-background text-foreground shadow-2xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        文本步骤 (AA)
                      </button>
                    </div>

                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[0.6875rem] text-muted-foreground select-none">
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
        )}
      </div>
    </div>
  );
};

export const FeatureDiagramHubView: React.FC<FeatureDiagramHubViewProps> = ({
  targetDirectory,
  sliceId,
  onOpenConfiguration,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  const scopeKey = `${normalizedTargetDirectory}::${sliceId ?? ''}`;
  return (
    <FeatureDiagramHubContent
      key={scopeKey}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
      onOpenConfiguration={onOpenConfiguration}
    />
  );
};
