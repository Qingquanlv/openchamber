import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory, type ActiveStageTab, type RequirementRowNode } from './sidebar/projectRequirementModel';
import { LivePreviewPane } from './preview/LivePreviewPane';

const STAGE_TABS: ReadonlyArray<{ id: ActiveStageTab; label: string; icon: IconName }> = [
  { id: 'preview', label: '🌐 Preview', icon: 'global' },
  { id: 'data-backend', label: '🗄️ 数据与后台', icon: 'database-2' },
  { id: 'tests', label: '🧪 接口与验证', icon: 'flask' },
  { id: 'insights', label: '📊 运行洞察', icon: 'bar-chart-box' },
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

const StagePlaceholderPane: React.FC<{ tab: Exclude<ActiveStageTab, 'preview'> }> = ({ tab }) => {
  const details =
    tab === 'data-backend'
      ? {
          title: '数据与后台',
          description: 'OpenAPI 接口文档、PG 数据与 ER 图、需求流程图与环境配置视图。',
          icon: 'database-2' as const,
        }
      : tab === 'tests'
        ? {
            title: '接口与验证',
            description: 'API、E2E、Fuzz 与探索性测试联合验证中心，支持查看 Trace 与源文件。',
            icon: 'flask' as const,
          }
        : {
            title: '运行洞察',
            description: 'Workflow 阶段步骤记录、Eval 评测得分与三层 Retro 改进看板。',
            icon: 'bar-chart-box' as const,
          };

  return (
    <div
      data-stage-placeholder={tab}
      className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground"
    >
      <Icon name={details.icon} className="size-8 text-primary/70" />
      <h3 className="text-sm font-semibold text-foreground">{details.title}</h3>
      <p className="max-w-md text-xs text-muted-foreground">{details.description}</p>
    </div>
  );
};

export const AppStudioStage: React.FC = () => {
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

  const activeReq = findActiveRequirement(activeSliceId, activeTargetDir, requirementsByProject);
  const deepAcceptance = activeSliceId ? deepAcceptanceBySlice[activeSliceId] : undefined;
  const finalizePending = activeSliceId ? Boolean(finalizePendingBySlice[activeSliceId]) : false;
  const finalizeError = activeSliceId ? finalizeErrorBySlice[activeSliceId] : null;
  const isDeepAcceptanceRunning = deepAcceptance?.status === 'running';

  const isRequirementFinalized =
    activeReq?.archived || activeReq?.status === 'finalized' || activeRequirementStatus === 'finalized';
  const canFinalize =
    Boolean(activeReq) &&
    !isRequirementFinalized &&
    Boolean(activeReq?.deepAcceptancePassed) &&
    !activeReq?.previewDirty;
  const canRunDeepAcceptance =
    Boolean(activeReq) &&
    !isRequirementFinalized &&
    !canFinalize &&
    Boolean(activeReq?.previewReady || activeReq?.previewDirty);

  const projectDir = activeReq?.projectDirectory ?? activeProject?.path ?? null;

  return (
    <section
      aria-label="App Studio 主舞台"
      data-app-studio-stage="true"
      className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      <header
        data-stage-topbar="true"
        className="flex shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-border bg-background/95 px-3 py-1.5"
      >
        <div role="tablist" aria-label="App Studio 视图切换" className="flex shrink-0 flex-nowrap items-center gap-1">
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
                  'inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground shadow-xs'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          {activeReq?.previewDirty && !isRequirementFinalized ? (
            <span
              data-stage-dirty-badge="true"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[0.6875rem] font-medium text-amber-600"
            >
              已修改 · 需深度重验
            </span>
          ) : null}

          <Button
            type="button"
            size="sm"
            variant="outline"
            data-stage-code-drawer-trigger="true"
            onClick={() =>
              openCodeDrawer({
                mode: 'walkthrough',
                targetDirectory: activeTargetDir,
              })
            }
            className="h-7 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs"
          >
            <Icon name="code" className="size-3.5 shrink-0" />
            <span>查看改动</span>
          </Button>

          {activeChatScopeKind === 'requirement' && activeSliceId && activeTargetDir ? (
            isRequirementFinalized ? (
              <span
                data-stage-finalized-badge="true"
                className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 text-xs font-medium text-emerald-600"
              >
                <Icon name="check" className="size-3.5 shrink-0" />
                <span>已归档</span>
              </span>
            ) : canFinalize ? (
              <Button
                type="button"
                size="sm"
                data-stage-primary-cta="true"
                data-stage-cta-kind="finalize"
                disabled={finalizePending}
                onClick={() => void runFinalizeSlice(activeSliceId, activeTargetDir, projectDir)}
                className="h-7 shrink-0 gap-1 whitespace-nowrap bg-emerald-600 px-3 text-xs text-white hover:bg-emerald-700"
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
                className="h-7 shrink-0 gap-1 whitespace-nowrap px-3 text-xs"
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

      {deepAcceptance && deepAcceptance.status !== 'idle' ? (
        <div
          data-stage-deep-acceptance-bar="true"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-3 py-1.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{deepAcceptance.summary || '深度验收状态'}</span>
            {deepAcceptance.stages.map((stage) => (
              <span
                key={stage.stage}
                className={cn(
                  'rounded px-1.5 py-0.5 text-[0.6875rem]',
                  stage.status === 'passed'
                    ? 'bg-emerald-500/15 text-emerald-700'
                    : stage.status === 'failed'
                      ? 'bg-destructive/15 text-destructive'
                      : 'bg-muted text-muted-foreground',
                )}
              >
                {stage.stage}: {stage.status}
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
          <LivePreviewPane enabled />
        ) : (
          <StagePlaceholderPane tab={activeStageTab} />
        )}
      </div>
    </section>
  );
};
