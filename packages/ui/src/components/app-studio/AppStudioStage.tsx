import { useI18n } from '@/lib/i18n';
import { resolvePreviewWorkspaceKey } from '@/stores/appStudioStageHelpers';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { useRestoredPreview } from '@/hooks/useAppStudioPreviewBridge';
import { Spinner } from '@/components/ui/spinner';
import { useActiveProjectLayoutMode, usePreviewScope } from '@/hooks/useAppStudioSync';
import { useElementWidth } from '@/hooks/useAppStudioWorkspaceHooks';
import { useEffectiveStudioScope } from '@/hooks/useEffectiveStudioScope';
import { useConsumeHostedInitialPrompt } from '@/hooks/useHostedInitialPrompt';
import { cn } from '@/lib/utils';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { getAppDownloadUrl } from '@/lib/app-studio/studioHostApi';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useInputStore } from '@/sync/input-store';
import { CodeWorkspacePane } from './code/CodeWorkspacePane';
import { DataBackendPane } from './data-backend/DataBackendPane';
import { FeatureDiagramHubView } from './data-backend/FeatureDiagramHubView';
import { RunInsightsPane } from './insights/RunInsightsPane';
import { LivePreviewPane } from './preview/LivePreviewPane';
import { normalizeStudioDirectory, type ActiveStageTab, type RequirementRowNode } from './sidebar/projectRequirementModel';
import { TestsHubPane } from './tests-hub/TestsHubPane';

const STAGE_TABS: ReadonlyArray<{ id: ActiveStageTab; label: string; icon: IconName }> = [
  { id: 'preview', label: '页面预览', icon: 'global' },
  { id: 'spec', label: '架构设计', icon: 'flow-chart' },
  { id: 'insights', label: '生成与评估', icon: 'bar-chart-box' },
  { id: 'data-backend', label: '其他配置', icon: 'database-2' },
  { id: 'tests', label: '接口与验证', icon: 'flask' },
  { id: 'code', label: '代码', icon: 'code' },
];

function findActiveRequirement(
  activeSliceId: string | null,
  activeTargetDir: string | null,
  requirementsByProject: ReturnType<typeof useAppStudioStore.getState>['requirementsByProject'],
): RequirementRowNode | null {
  if (!activeSliceId) return null;
  const normTarget = normalizeStudioDirectory(activeTargetDir);
  for (const tree of Object.values(requirementsByProject)) {
    for (const item of [...tree.active, ...tree.archived]) {
      if (item.slice_id === activeSliceId) {
        if (!normTarget || normalizeStudioDirectory(item.worktree_dir) === normTarget) {
          return {
            kind: 'requirement',
            sliceId: item.slice_id,
            title: item.title,
            requirement: item.requirement,
            track: item.track,
            scope: item.scope,
            status: item.status,
            lifecycle: item.lifecycle,
            projectId: '',
            projectDirectory: tree.project_dir,
            worktreeDir: item.worktree_dir,
            branch: item.branch,
            sessionId: item.main_session_id ?? null,
            prototypeReady: item.prototype_ready ?? false,
            previewReady: item.preview_ready,
            previewDirty: item.preview_dirty,
            fastVerifyPassed: item.fast_verify_passed,
            deliveryGate:item.delivery_gate,
            deepAcceptancePassed: item.deep_acceptance_passed,
            startedAt: item.started_at ?? null,
            terminalAt: item.terminal_at ?? null,
            archived: item.archived,
          };
        }
      }
    }
  }
  return null;
}

export const AppStudioStage: React.FC = () => {
  const {t}=useI18n();
  const openQuality=useAppStudioStageStore(state=>state.openQuality);
  const { activeProject } = useActiveProjectLayoutMode();
  const activeStageTab = useAppStudioStore((state) => state.activeStageTab);
  const setActiveStageTab = useAppStudioStore((state) => state.setActiveStageTab);
  const setActiveInsightsSection = useAppStudioStore((state) => state.setActiveInsightsSection);
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeRequirementStatus = useAppStudioStore((state) => state.activeRequirementStatus);
  const activeChatScopeKind = useAppStudioStore((state) => state.activeChatScopeKind);
  const requirementsByProject = useAppStudioStore((state) => state.requirementsByProject);
  const loadProjectRequirements = useAppStudioStore((state) => state.loadProjectRequirements);

  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const runDeepAcceptance = useAppStudioStageStore((state) => state.runDeepAcceptance);
  const runFinalizeSlice = useAppStudioStageStore((state) => state.runFinalizeSlice);
  const deepAcceptanceBySlice = useAppStudioStageStore((state) => state.deepAcceptanceBySlice);
  const finalizePendingBySlice = useAppStudioStageStore((state) => state.finalizePendingBySlice);
  const finalizeErrorBySlice = useAppStudioStageStore((state) => state.finalizeErrorBySlice);

  const buildStatus = useAppStudioStageStore((state) => activeSliceId ? state.buildStreamByWorkspace[resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir)]?.status : undefined);
  const [headerRef, headerWidth] = useElementWidth<HTMLElement>();
  const [previewToolbarSlot, setPreviewToolbarSlot] = React.useState<HTMLDivElement | null>(null);
  const { studioAppId: hostedAppId } = useHostCapabilities();
  useConsumeHostedInitialPrompt(hostedAppId, activeProject);
  const [measureToolbar, toolbarWidth] = useElementWidth<HTMLDivElement>();
  const toolbarRef = React.useCallback((slot: HTMLDivElement | null) => {
    setPreviewToolbarSlot(slot);
    return measureToolbar(slot);
  }, [measureToolbar]);
  const activeReq = findActiveRequirement(activeSliceId, activeTargetDir, requirementsByProject);
  const workspaceKey = resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir);
  const deepAcceptance = activeSliceId ? deepAcceptanceBySlice[resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir)] : undefined;
  const finalizePending = activeSliceId ? Boolean(finalizePendingBySlice[resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir)]) : false;
  const finalizeError = activeSliceId ? finalizeErrorBySlice[resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir)] : null;
  const isDeepAcceptanceRunning = deepAcceptance?.status === 'running';

  const isRequirementFinalized =
    activeReq?.archived || activeReq?.status === 'finalized' || activeRequirementStatus === 'finalized';
  const canFinalize =
    Boolean(activeReq) &&
    !isRequirementFinalized &&
    !isDeepAcceptanceRunning && (!activeReq?.deliveryGate || activeReq.deliveryGate==='ready') &&
    Boolean(activeReq?.deepAcceptancePassed) &&
    !activeReq?.previewDirty;
  const previewVerified = Boolean(activeReq?.previewReady && !activeReq.previewDirty && (!buildStatus || buildStatus === 'idle' || buildStatus === 'preview_ready'));
  const previewReloadNonce = useAppStudioStageStore((state) => state.previewReloadByWorkspace[workspaceKey] ?? 0);
  const canRunDeepAcceptance =
    Boolean(activeReq) &&
    !isRequirementFinalized &&
    !canFinalize &&
    previewVerified;

  const isBuildingOrVerifying =
    isDeepAcceptanceRunning || buildStatus === 'building';
  const canGenerateArchitectureFromPreview =
    Boolean(activeReq) &&
    !isRequirementFinalized &&
    !isBuildingOrVerifying &&
    !canFinalize &&
    !canRunDeepAcceptance &&
    activeStageTab === 'preview';
  const canGenerateCodeFromSpec =
    Boolean(activeReq) &&
    !isRequirementFinalized &&
    !isBuildingOrVerifying &&
    !canFinalize &&
    !canRunDeepAcceptance &&
    activeStageTab === 'spec';

  const projectDir = activeReq?.projectDirectory ?? activeProject?.path ?? null;
  const { effectiveTargetDirectory, effectiveSliceId } = useEffectiveStudioScope(null, projectDir);
  const previewTargetDirectory = normalizeStudioDirectory(activeTargetDir ?? projectDir);
  const restoredPreview = useRestoredPreview(workspaceKey, previewTargetDirectory, previewVerified);
  const { status: scopeStatus, retry: retryScope } = usePreviewScope();
  const reloadTargets = useAppStudioStageStore((state) => state.loadPreviewTargets);
  const previewStatus = scopeStatus === 'ready' && activeSliceId ? restoredPreview : scopeStatus;
  const showLivePreview = previewStatus === 'ready';
  const draftPrototypeUrl =
    previewStatus === 'inactive' && activeReq?.prototypeReady && activeSliceId && previewTargetDirectory
      ? `/api/fda/studio/prototype?targetDir=${encodeURIComponent(previewTargetDirectory)}&sliceId=${encodeURIComponent(activeSliceId)}`
      : null;
  const isPreviewTab = activeStageTab === 'preview';
  React.useEffect(() => {
    if (!isPreviewTab || !projectDir || !activeSliceId || showLivePreview || scopeStatus !== 'ready' || !activeReq) {
      return;
    }
    if (previewReloadNonce > 0) {
      void loadProjectRequirements(projectDir, { force: true });
    }
    if (activeReq.prototypeReady) {
      return;
    }
    const timer = window.setInterval(() => {
      void loadProjectRequirements(projectDir, { force: true });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeReq, activeSliceId, isPreviewTab, loadProjectRequirements, previewReloadNonce, projectDir, scopeStatus, showLivePreview]);
  const hostedOffset = hostedAppId ? 48 : 0;
  const compactTabs = headerWidth < (isPreviewTab ? 1420 : 920) + hostedOffset;
  const denseHeader = headerWidth > 0 && headerWidth < 460;
  const stackToolbar = isPreviewTab && headerWidth < 950 + hostedOffset;
  const tabsOwnRow = headerWidth > 0 && headerWidth < 330;
  const compactPreviewControls = toolbarWidth < 700;
  const ultraCompactPreviewControls = toolbarWidth < 410;
  const compactDrawerLabel = headerWidth < 720 + hostedOffset;

  return (
    <section
      aria-label="App Studio 主舞台"
      data-app-studio-stage="true"
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <header
        ref={headerRef}
        data-stage-topbar="true"
        data-stage-compact={compactTabs ? 'true' : undefined}
        className={cn(
          'relative z-20 flex min-h-10 min-w-0 max-w-full shrink-0 flex-wrap items-center justify-between gap-y-1 border-b border-edge-muted bg-background py-1',
          denseHeader ? 'gap-x-1.5 px-2' : 'gap-x-2 px-2.5',
        )}
      >
        <div
          role="tablist"
          aria-label="App Studio 视图切换"
          className={cn(
            'inline-flex min-w-0 max-w-full shrink-0 flex-nowrap items-center gap-0.5 overflow-x-auto rounded-lg bg-muted/50 p-0.5',
            tabsOwnRow && 'basis-full justify-between',
          )}
        >
          {STAGE_TABS.map((tab) => {
            const active = activeStageTab === tab.id;
            const showLabel = active || !compactTabs;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                title={tab.label}
                data-stage-tab={tab.id}
                onClick={() => setActiveStageTab(tab.id)}
                className={cn(
                  'inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-md text-xs font-medium transition-colors',
                  showLabel
                    ? denseHeader
                      ? 'gap-1 px-2'
                      : 'gap-1.5 px-2.5'
                    : denseHeader
                      ? 'w-6 px-0'
                      : 'w-7 px-0',
                  active
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon
                  name={tab.icon}
                  className={cn('size-3.5 shrink-0', active ? 'text-foreground' : 'text-muted-foreground')}
                />
                <span className={cn(!showLabel && 'sr-only')}>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {isPreviewTab ? (
          <div
            ref={toolbarRef}
            data-stage-preview-toolbar-slot="true"
            className={cn(
              '@container/preview flex min-w-7 flex-1 items-center',
              stackToolbar && 'order-last',
              stackToolbar && !tabsOwnRow && 'basis-full',
            )}
          />
        ) : null}

        <div className="ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5">
          {activeReq?.previewDirty && !isRequirementFinalized ? (
            <span
              data-stage-dirty-badge="true"
              title="已修改 · 需深度重验"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium text-foreground"
            >
              <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]" />
              <span className={cn(headerWidth > 0 && headerWidth < 680 && 'sr-only')}>
                已修改 · 需重新验证预览
              </span>
            </span>
          ) : null}

          {hostedAppId ? (
            <Button
              type="button"
              size={compactDrawerLabel ? 'icon' : 'sm'}
              variant="outline"
              title="Download Code (.zip)"
              data-stage-download-zip="true"
              onClick={() => {
                window.location.assign(getAppDownloadUrl(hostedAppId));
              }}
              className={cn(
                'h-7 shrink-0 whitespace-nowrap text-xs',
                compactDrawerLabel ? 'w-7 px-0' : 'gap-1.5 px-2',
              )}
            >
              <Icon name="download" className="size-3.5 shrink-0" />
              <span className={cn(compactDrawerLabel && 'sr-only')}>.zip</span>
            </Button>
          ) : null}

          <Button
            type="button"
            size={compactDrawerLabel ? 'icon' : 'sm'}
            variant="ghost"
            title="查看改动抽屉"
            data-stage-code-drawer-trigger="true"
            onClick={() =>
              openCodeDrawer({
                mode: 'walkthrough',
                targetDirectory: effectiveTargetDirectory ?? projectDir,
              })
            }
            className={cn(
              'h-7 shrink-0 whitespace-nowrap text-xs text-muted-foreground hover:text-foreground',
              compactDrawerLabel ? 'w-7 px-0' : 'gap-1.5 px-2',
            )}
          >
            <Icon name="git-branch" className="size-3.5 shrink-0" />
            <span className={cn(compactDrawerLabel && 'sr-only')}>查看改动</span>
          </Button>

          {activeChatScopeKind === 'requirement' && activeSliceId && activeTargetDir ? (
            isRequirementFinalized ? (
              <span
                data-stage-finalized-badge="true"
                className={cn(
                  'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-muted/60 font-medium text-foreground',
                  denseHeader ? 'px-2 text-[0.6875rem]' : 'px-2.5 text-xs',
                )}
              >
                <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]" />
                <span>{activeReq?.archived ? '已归档' : t('studio.quality.merge')}</span>
              </span>
            ) : activeReq?.deliveryGate==='approval' ? (
              <Button
                type="button"
                size="sm"
                onClick={()=>openQuality(resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir))}
                className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs"
              >
                {t('studio.quality.approve')}
              </Button>
            ) : activeReq?.deliveryGate === 'blocked' ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-stage-quality-blocked="true"
                title={`${t('studio.quality.report')} · ${activeReq.deliveryGate}`}
                onClick={() => openQuality(resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir))}
                className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2 text-xs"
              >
                <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-error)]" />
                <span>{t('studio.quality.report')}</span>
              </Button>
            ) : canFinalize ? (
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-stage-quality-shortcut="true"
                  onClick={() => openQuality(resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir))}
                  className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]" />
                  <span>评估报告</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  data-stage-primary-cta="true"
                  data-stage-cta-kind="finalize"
                  disabled={finalizePending}
                  onClick={() => void runFinalizeSlice(activeSliceId, activeTargetDir, projectDir)}
                  className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
                >
                  {finalizePending ? (
                    <Icon name="loader-4" className="size-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Icon name="check" className="size-3.5 shrink-0" />
                  )}
                  <span>Publish</span>
                </Button>
              </div>
            ) : isBuildingOrVerifying ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-stage-primary-cta="true"
                data-stage-cta-kind="running"
                onClick={() => {
                  setActiveInsightsSection('workflow');
                  setActiveStageTab('insights');
                }}
                className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
              >
                <Icon name="loader-4" className="size-3.5 shrink-0 animate-spin" />
                <span>生成自测中</span>
              </Button>
            ) : canRunDeepAcceptance ? (
              <Button
                type="button"
                size="sm"
                data-stage-primary-cta="true"
                data-stage-cta-kind="deep-acceptance"
                disabled={isDeepAcceptanceRunning}
                onClick={() => void runDeepAcceptance(activeSliceId, activeTargetDir, projectDir)}
                className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
              >
                {isDeepAcceptanceRunning ? (
                  <Icon name="loader-4" className="size-3.5 shrink-0 animate-spin" />
                ) : (
                  <Icon name="shield-check" className="size-3.5 shrink-0" />
                )}
                <span>深度验收</span>
              </Button>
            ) : canGenerateArchitectureFromPreview ? (
              <Button
                type="button"
                size="sm"
                data-stage-primary-cta="true"
                data-stage-cta-kind="generate-architecture"
                onClick={() => {
                  useInputStore
                    .getState()
                    .setPendingInputText(
                      '前端页面原型已确认，请基于当前页面设计反推架构设计与用例流程。',
                      'replace',
                    );
                }}
                className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
              >
                <Icon name="flow-chart" className="size-3.5 shrink-0" />
                <span>生成架构设计</span>
              </Button>
            ) : canGenerateCodeFromSpec ? (
              <Button
                type="button"
                size="sm"
                data-stage-primary-cta="true"
                data-stage-cta-kind="generate-code"
                onClick={() => {
                  useInputStore
                    .getState()
                    .setPendingInputText(
                      '架构设计已确认，请基于当前架构设计与用例流程开始生成前后端代码并执行自测验证。',
                      'replace',
                    );
                }}
                className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
              >
                <Icon name="code" className="size-3.5 shrink-0" />
                <span>生成代码</span>
              </Button>
            ) : null
          ) : null}
        </div>
      </header>

      {deepAcceptance && deepAcceptance.status !== 'idle' ? (
        <div
          data-stage-deep-acceptance-bar="true"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-edge-muted bg-muted/20 px-3 py-1.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{deepAcceptance.summary || t('studio.quality.running')}</span>
            {deepAcceptance.stages.map((stage) => (
              <span
                key={stage.stage}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium',
                  stage.status === 'failed'
                    ? 'text-destructive'
                    : stage.status === 'passed'
                      ? 'text-foreground'
                      : 'text-muted-foreground',
                )}
              >
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    stage.status === 'passed'
                      ? 'bg-[var(--status-success)]'
                      : stage.status === 'failed'
                        ? 'bg-[var(--status-error)]'
                        : 'bg-muted-foreground/50',
                  )}
                />
                <span>
                  {stage.stage}: {stage.status}
                </span>
              </span>
            ))}
          </div>
          {finalizeError ? <span className="text-destructive">{finalizeError}</span> : null}
        </div>
      ) : finalizeError ? (
        <div className="shrink-0 border-b border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
          {finalizeError}
        </div>
      ) : null}

      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        {activeStageTab === 'spec' ? (
          effectiveTargetDirectory ? (
            <FeatureDiagramHubView targetDirectory={effectiveTargetDirectory} sliceId={effectiveSliceId} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
              <Icon name="flow-chart" className="size-7 text-muted-foreground/50" />
              <p className="text-xs">请先在左侧选择项目或需求工作区以加载架构设计视图。</p>
            </div>
          )
        ) : activeStageTab === 'preview' ? (
          <LivePreviewPane
            enabled={showLivePreview}
            onRetry={scopeStatus === 'failed' ? retryScope : previewStatus === 'failed' ? reloadTargets : undefined}
            draftPrototypeUrl={draftPrototypeUrl}
            toolbarContainer={previewToolbarSlot}
            compactToolbar={compactPreviewControls}
            ultraCompactToolbar={ultraCompactPreviewControls}
          />
        ) : activeStageTab === 'insights' ? (
          <RunInsightsPane />
        ) : activeStageTab === 'data-backend' ? (
          <DataBackendPane />
        ) : activeStageTab === 'tests' ? (
          <TestsHubPane />
        ) : (
          <CodeWorkspacePane />
        )}
        {isPreviewTab && previewStatus === 'pending' ? (
          <div role="status" data-preview-restoring="true" className="absolute inset-0 flex items-center justify-center gap-2 bg-background text-xs text-muted-foreground">
            <Spinner aria-hidden="true" />
            {t('common.loading')}
          </div>
        ) : null}
        {isPreviewTab && previewStatus === 'failed' ? (
          <div role="alert" data-preview-unavailable="true" className="absolute inset-0 flex items-center justify-center bg-background text-xs text-muted-foreground">
            {t('common.unavailable')}
          </div>
        ) : null}
      </div>
    </section>
  );
};
