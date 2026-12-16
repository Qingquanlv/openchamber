import { useI18n } from '@/lib/i18n';
import { resolvePreviewWorkspaceKey } from '@/stores/appStudioStageHelpers';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory, type ActiveStageTab, type RequirementRowNode } from './sidebar/projectRequirementModel';
import { DataBackendPane } from './data-backend/DataBackendPane';
import { RunInsightsPane } from './insights/RunInsightsPane';
import { LivePreviewPane } from './preview/LivePreviewPane';
import { TestsHubPane } from './tests-hub/TestsHubPane';

const STAGE_TABS: ReadonlyArray<{ id: ActiveStageTab; label: string; icon: IconName }> = [
  { id: 'preview', label: 'Preview', icon: 'global' },
  { id: 'data-backend', label: '数据与后台', icon: 'database-2' },
  { id: 'tests', label: '接口与验证', icon: 'flask' },
  { id: 'insights', label: '运行洞察', icon: 'bar-chart-box' },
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
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeRequirementStatus = useAppStudioStore((state) => state.activeRequirementStatus);
  const activeChatScopeKind = useAppStudioStore((state) => state.activeChatScopeKind);
  const requirementsByProject = useAppStudioStore((state) => state.requirementsByProject);

  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const runDeepAcceptance = useAppStudioStageStore((state) => state.runDeepAcceptance);
  const runFinalizeSlice = useAppStudioStageStore((state) => state.runFinalizeSlice);
  const deepAcceptanceBySlice = useAppStudioStageStore((state) => state.deepAcceptanceBySlice);
  const finalizePendingBySlice = useAppStudioStageStore((state) => state.finalizePendingBySlice);
  const finalizeErrorBySlice = useAppStudioStageStore((state) => state.finalizeErrorBySlice);

  const buildStatus = useAppStudioStageStore((state) => activeSliceId ? state.buildStreamByWorkspace[resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir)]?.status : undefined);
  const activeReq = findActiveRequirement(activeSliceId, activeTargetDir, requirementsByProject);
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
  const canRunDeepAcceptance =
    Boolean(activeReq) &&
    !isRequirementFinalized &&
    !canFinalize &&
    previewVerified;

  const projectDir = activeReq?.projectDirectory ?? activeProject?.path ?? null;

  return (
    <section
      aria-label="App Studio 主舞台"
      data-app-studio-stage="true"
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <header
        data-stage-topbar="true"
        className="flex shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-border/60 bg-background px-3 py-1.5"
      >
        <div
          role="tablist"
          aria-label="App Studio 视图切换"
          className="inline-flex shrink-0 flex-nowrap items-center gap-0.5 rounded-lg bg-muted/50 p-0.5"
        >
          {STAGE_TABS.map((tab) => {
            const active = activeStageTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-stage-tab={tab.id}
                onClick={() => setActiveStageTab(tab.id)}
                className={cn(
                  'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-background text-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon
                  name={tab.icon}
                  className={cn('size-3.5 shrink-0', active ? 'text-foreground' : 'text-muted-foreground')}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          {activeReq?.previewDirty && !isRequirementFinalized ? (
            <span
              data-stage-dirty-badge="true"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium text-foreground"
            >
              <span className="size-1.5 shrink-0 rounded-full bg-amber-500" />
              <span>已修改 · 需重新验证预览</span>
            </span>
          ) : null}

          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-stage-code-drawer-trigger="true"
            onClick={() =>
              openCodeDrawer({
                mode: 'walkthrough',
                targetDirectory: activeTargetDir,
              })
            }
            className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <Icon name="code" className="size-3.5 shrink-0" />
            <span>查看改动</span>
          </Button>

          {activeChatScopeKind === 'requirement' && activeSliceId && activeTargetDir ? (
            isRequirementFinalized ? (
              <span
                data-stage-finalized-badge="true"
                className="inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-muted/60 px-2.5 text-xs font-medium text-foreground"
              >
                <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
                <span>{activeReq?.archived?'已归档':t('studio.quality.merge')}</span>
              </span>
            ) : activeReq?.deliveryGate==='approval' ? (
              <Button size="sm" onClick={()=>openQuality(resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir))}>
                {t('studio.quality.approve')}
              </Button>
            ) : canFinalize ? (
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
                <span>完成验收并执行 Retro</span>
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
            ) : null
          ) : null}
        </div>
      </header>

      {!isRequirementFinalized && activeReq?.deliveryGate==='blocked' && <Button size="sm" variant="ghost"
        onClick={()=>openQuality(resolvePreviewWorkspaceKey(activeSliceId,activeTargetDir))}>
        {t('studio.quality.report')} · {activeReq.deliveryGate}
      </Button>}
      {deepAcceptance && deepAcceptance.status !== 'idle' ? (
        <div
          data-stage-deep-acceptance-bar="true"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-3 py-1.5 text-xs"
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
                      ? 'bg-emerald-500'
                      : stage.status === 'failed'
                        ? 'bg-rose-500'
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

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {activeStageTab === 'preview' ? (
          <LivePreviewPane enabled={!activeSliceId || previewVerified} />
        ) : activeStageTab === 'data-backend' ? (
          <DataBackendPane />
        ) : activeStageTab === 'tests' ? (
          <TestsHubPane />
        ) : (
          <RunInsightsPane />
        )}
      </div>
    </section>
  );
};
