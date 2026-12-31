import { MobileStudioChatContext } from '@/components/app-studio/host/mobileStudio';
import { STAGE_TABS } from './stageTabs';
import { hasDesktopLayout } from '@/hooks/useAppStudioDesktop';
import { studioBadge } from './studioStatus';
import { useI18n } from '@/lib/i18n';
import { resolvePreviewWorkspaceKey } from '@/stores/appStudioStageHelpers';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ScrollShadow, ScrollShadowBands } from '@/components/ui/ScrollShadow';
import { scrollTabsWithWheel } from '@/components/ui/tab-strip-wheel';
import { useClearDiagnosticsOnProjectChange } from '@/hooks/useAppMgmtQueries';
import { useRestoredPreview } from '@/hooks/useAppStudioPreviewBridge';
import { Spinner } from '@/components/ui/spinner';
import { useActiveProjectLayoutMode, usePreviewRequirementsSync, usePreviewScope } from '@/hooks/useAppStudioSync';
import { useActiveStageTabRef, useElementWidth } from '@/hooks/useAppStudioWorkspaceHooks';
import { useEffectiveStudioScope } from '@/hooks/useEffectiveStudioScope';
import { useConsumeHostedInitialPrompt } from '@/hooks/useHostedInitialPrompt';
import { cn } from '@/lib/utils';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { deriveStudioPrimaryCta, isStudioPreviewVerified } from '@/lib/app-studio/studioPrimaryCta';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useInputStore } from '@/sync/input-store';
import { CodeWorkspacePane } from './code/CodeWorkspacePane';
import { DataBackendPane } from './data-backend/DataBackendPane';
import { FeatureDiagramHubView } from './data-backend/FeatureDiagramHubView';
import { RunInsightsPane } from './insights/RunInsightsPane';
import { LivePreviewPane } from './preview/LivePreviewPane';
import {
  findRequirementNode,
  normalizeStudioDirectory,
} from './sidebar/projectRequirementModel';
import { StageMoreMenu } from './StageMoreMenu';

export const AppStudioStage: React.FC<{ focusControl?: React.ReactNode }> = ({ focusControl }) => {
  const onReturnToChat = React.useContext(MobileStudioChatContext);
  const mobile = Boolean(onReturnToChat);
  const { t, locale } = useI18n();
  const openQuality = useAppStudioStageStore((state) => state.openQuality);
  const { activeProject } = useActiveProjectLayoutMode();
  const activeStageTab = useAppStudioStore((state) => state.activeStageTab);
  const setActiveStageTab = useAppStudioStore((state) => state.setActiveStageTab);
  const setActiveInsightsSection = useAppStudioStore((state) => state.setActiveInsightsSection);
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeRequirementStatus = useAppStudioStore((state) => state.activeRequirementStatus);
  const activeChatScopeKind = useAppStudioStore((state) => state.activeChatScopeKind);
  const requirementsByProject = useAppStudioStore((state) => state.requirementsByProject);

  const confirmAndStartBuild = useAppStudioStageStore((state) => state.confirmAndStartBuild);
  const runDeepAcceptance = useAppStudioStageStore((state) => state.runDeepAcceptance);
  const runFinalizeSlice = useAppStudioStageStore((state) => state.runFinalizeSlice);
  const deepAcceptanceBySlice = useAppStudioStageStore((state) => state.deepAcceptanceBySlice);
  const finalizePendingBySlice = useAppStudioStageStore((state) => state.finalizePendingBySlice);
  const finalizeErrorBySlice = useAppStudioStageStore((state) => state.finalizeErrorBySlice);

  const buildStatus = useAppStudioStageStore((state) => activeSliceId ? state.buildStreamByWorkspace[resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir)]?.status : undefined);
  const [headerRef, headerWidth] = useElementWidth<HTMLElement>();
  const [previewToolbarSlot, setPreviewToolbarSlot] = React.useState<HTMLDivElement | null>(null);
  const { studioAppId: hostedAppId } = useHostCapabilities();
  useConsumeHostedInitialPrompt(mobile ? null : hostedAppId, activeProject);
  const showTabIcons = hostedAppId && hasDesktopLayout();
  const activeReq = findRequirementNode(requirementsByProject, activeSliceId, activeTargetDir);
  const workspaceKey = resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir);
  const deepAcceptance = activeSliceId ? deepAcceptanceBySlice[resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir)] : undefined;
  const finalizePending = activeSliceId ? Boolean(finalizePendingBySlice[resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir)]) : false;
  const finalizeError = activeSliceId ? finalizeErrorBySlice[resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir)] : null;
  const isDeepAcceptanceRunning = deepAcceptance?.status === 'running';

  const primaryCta = deriveStudioPrimaryCta({
    activeChatScopeKind,
    activeSliceId,
    activeTargetDir,
    activeRequirementStatus,
    activeReq,
    activeStageTab,
    buildStatus,
    isDeepAcceptanceRunning,
  });
  const isRequirementFinalized = primaryCta.kind === 'finalized';
  const previewVerified = isStudioPreviewVerified(activeReq, buildStatus);
  const previewReloadNonce = useAppStudioStageStore((state) => state.previewReloadByWorkspace[workspaceKey] ?? 0);

  const projectDir = activeReq?.projectDirectory ?? activeProject?.path ?? null;
  const { activeProjectPath, effectiveTargetDirectory, effectiveSliceId, fallbackSlice } =
    useEffectiveStudioScope(null, projectDir);
  const activeWorktreesBucket = activeProjectPath
    ? (requirementsByProject[activeProjectPath]?.worktrees_bucket ?? null)
    : null;
  useClearDiagnosticsOnProjectChange(activeProjectPath, activeWorktreesBucket);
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
  const waitingForPreview = previewStatus === 'inactive' && !draftPrototypeUrl;
  const retryPreview = scopeStatus === 'failed' ? retryScope : previewStatus === 'failed' ? reloadTargets : undefined;
  usePreviewRequirementsSync({
    enabled: Boolean(isPreviewTab && projectDir && activeSliceId && !showLivePreview && scopeStatus === 'ready' && activeReq),
    workspaceKey,
    projectDir,
    previewReloadNonce,
    prototypeReady: Boolean(activeReq?.prototypeReady),
  });
  const denseHeader = headerWidth > 0 && headerWidth < 460;
  const drawerTarget = effectiveTargetDirectory ?? projectDir;
  const activeTabRef = useActiveStageTabRef(activeStageTab, headerWidth, locale, primaryCta.kind);

  return (
    <section
      aria-label="App Studio 主舞台"
      data-app-studio-stage="true"
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <header
        ref={headerRef}
        data-stage-topbar="true"
        className="relative z-20 grid min-h-10 min-w-0 shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-1.5 gap-y-1.5 border-b border-edge-muted bg-background px-2.5 py-1.5"
      >
        {!mobile && <div className="relative min-w-0">
          <ScrollShadow
            orientation="horizontal"
            surface="var(--background)"
            role="tablist"
            aria-label="App Studio"
            onWheel={scrollTabsWithWheel}
            className="@container/tabs scrollbar-none flex items-center gap-0.5 overflow-x-auto"
          >
            {STAGE_TABS.map((tab) => {
              const active = activeStageTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={active ? activeTabRef : undefined}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-stage-tab={tab.id}
                  onClick={() => setActiveStageTab(tab.id)}
                  className={cn(
                    'inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-lg px-1 typography-ui-label font-medium transition-colors focus-visible:bg-interactive-hover @max-[22rem]/tabs:px-0.5 @max-[25rem]/tabs:text-xs @min-[26rem]/tabs:px-1.5 @min-[29rem]/tabs:px-2.5',
                    active ? 'bg-interactive-selection text-foreground' : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                  )}
                >
                  {showTabIcons && <Icon name={tab.icon} className="ds-stage-icon" />}
                  {t(tab.labelKey)}
                </button>
              );
            })}
          </ScrollShadow>
          <ScrollShadowBands orientation="horizontal" surface="var(--background)" size={16} />
        </div>}

        <div className="flex items-center gap-1.5">
          {focusControl}
          {activeReq?.previewDirty && !isRequirementFinalized ? (
            <span
              data-stage-dirty-badge="true"
              title="已修改 · 需深度重验"
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 typography-micro font-medium',
                studioBadge('warning').className,
              )}
            >
              <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-warning)]" />
              <span className={cn(headerWidth > 0 && headerWidth < 680 && 'sr-only')}>
                已修改 · 需重新验证预览
              </span>
            </span>
          ) : null}

          {primaryCta.kind === 'finalized' ? (
            <span
              data-stage-finalized-badge="true"
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-muted/60 font-medium text-foreground',
                denseHeader ? 'px-2 typography-micro' : 'px-2.5 text-xs',
              )}
            >
              <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]" />
              <span>{primaryCta.archived ? '已归档' : t('studio.quality.merge')}</span>
            </span>
          ) : primaryCta.kind === 'approval' && activeSliceId && activeTargetDir ? (
            <Button
              type="button"
              size="sm"
              onClick={() => openQuality(resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir))}
              className="h-7 shrink-0 whitespace-nowrap px-2.5 text-xs"
            >
              {t('studio.quality.approve')}
            </Button>
          ) : primaryCta.kind === 'blocked' && activeSliceId && activeTargetDir ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-stage-quality-blocked="true"
              title={`${t('studio.quality.report')} · ${primaryCta.deliveryGate}`}
              onClick={() => openQuality(resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir))}
              className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2 text-xs"
            >
              <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-error)]" />
              <span>{t('studio.quality.report')}</span>
            </Button>
          ) : primaryCta.kind === 'finalize' && !mobile && activeSliceId && activeTargetDir ? (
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
          ) : primaryCta.kind === 'running' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-stage-primary-cta="true"
              data-stage-cta-kind="running"
              onClick={() => setActiveInsightsSection('workflow')}
              className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
            >
              <Icon name="loader-4" className="size-3.5 shrink-0 animate-spin" />
              <span>{t('studio.workflow.runningCta')}</span>
            </Button>
          ) : primaryCta.kind === 'deep-acceptance' && activeSliceId && activeTargetDir ? (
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
          ) : primaryCta.kind === 'generate-architecture' ? (
            <Button
              type="button"
              size="sm"
              data-stage-primary-cta="true"
              data-stage-cta-kind="generate-architecture"
              onClick={() => {
                if (!mobile && activeSliceId && activeTargetDir && activeReq?.primaryCta === 'generate-architecture') {
                  void confirmAndStartBuild(activeSliceId, activeTargetDir, projectDir);
                  return;
                }
                useInputStore
                  .getState()
                  .setPendingInputText(
                    '前端页面原型已确认，请基于当前页面设计反推架构设计与用例流程。',
                    mobile ? 'append' : 'replace',
                  );
                onReturnToChat?.();
              }}
              className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
            >
              <Icon name="flow-chart" className="size-3.5 shrink-0" />
              <span>生成架构设计</span>
            </Button>
          ) : primaryCta.kind === 'generate-code' ? (
            <Button
              type="button"
              size="sm"
              data-stage-primary-cta="true"
              data-stage-cta-kind="generate-code"
              onClick={() => {
                if (!mobile && activeSliceId && activeTargetDir && activeReq?.primaryCta === 'generate-code') {
                  void confirmAndStartBuild(activeSliceId, activeTargetDir, projectDir);
                  return;
                }
                useInputStore
                  .getState()
                  .setPendingInputText(
                    '架构设计已确认，请基于当前架构设计与用例流程开始生成前后端代码并执行自测验证。',
                    mobile ? 'append' : 'replace',
                  );
                onReturnToChat?.();
              }}
              className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
            >
              <Icon name="code" className="size-3.5 shrink-0" />
              <span>{denseHeader ? '生成代码' : '确认架构并生成代码'}</span>
            </Button>
          ) : null}
        </div>
        {isPreviewTab && !waitingForPreview ? (
          <div ref={setPreviewToolbarSlot} data-stage-preview-toolbar-slot="true" className="contents" />
        ) : (
          <StageMoreMenu targetDirectory={drawerTarget} />
        )}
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
                  'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 typography-micro font-medium',
                  studioBadge(stage.status === 'failed' ? 'error' : stage.status === 'passed' ? 'success' : 'neutral').className,
                )}
              >
                <span className="size-1.5 shrink-0 rounded-full bg-current" />
                <span>
                  {stage.stage}: {stage.status}
                </span>
              </span>
            ))}
          </div>
          {finalizeError ? <span className="text-[var(--status-error-text)]">{finalizeError}</span> : null}
        </div>
      ) : finalizeError ? (
        <div className="shrink-0 border-b border-edge-muted bg-[color-mix(in_srgb,var(--status-error)_9%,transparent)] px-3 py-1.5 text-xs text-[var(--status-error-text)]">
          {finalizeError}
        </div>
      ) : null}

      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        {activeStageTab === 'spec' ? (
          effectiveTargetDirectory ? (
            <FeatureDiagramHubView
              targetDirectory={effectiveTargetDirectory}
              sliceId={effectiveSliceId}
              previewMode={fallbackSlice ? 'detached' : draftPrototypeUrl ? 'draft' : 'live'}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
              <Icon name="flow-chart" className="size-7 text-muted-foreground/50" />
              <p className="text-xs">请先在左侧选择项目或需求工作区以加载架构设计视图。</p>
            </div>
          )
        ) : isPreviewTab && waitingForPreview ? (
          <div data-preview-empty="true" className="flex h-full overflow-y-auto p-5">
            <div className="m-auto flex max-w-sm flex-col items-center gap-3 text-center [overflow-wrap:anywhere]">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                {buildStatus === 'building' ? <Spinner aria-hidden="true" /> : <Icon name="code-box" className="size-6" />}
              </div>
              <div role="status" className="space-y-1">
                <h2 className="typography-ui-header text-foreground">
                  {t(buildStatus === 'building' ? 'studio.workflow.building' : 'studio.preview.notReady')}
                </h2>
                <p className="typography-ui-label text-muted-foreground">{t('studio.preview.waitHint')}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-preview-progress="true"
                onClick={() => setActiveInsightsSection('workflow')}
              >
                {t('studio.preview.progress')}
              </Button>
            </div>
          </div>
        ) : isPreviewTab ? (
          <LivePreviewPane
            enabled={showLivePreview}
            onRetry={retryPreview}
            draftPrototypeUrl={draftPrototypeUrl}
            primaryCtaKind={primaryCta.kind}
            toolbarContainer={previewToolbarSlot}
            drawerTarget={drawerTarget}
          />
        ) : activeStageTab === 'insights' ? (
          <RunInsightsPane />
        ) : activeStageTab === 'data-backend' ? (
          <DataBackendPane />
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
            <Button type="button" size="sm" variant="outline" onClick={() => void retryPreview?.()}>
              {t('contextPanel.preview.actions.retry')}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
};
