import { resolvePreviewWorkspaceKey } from '@/stores/appStudioStageHelpers';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppStudioRuntimeBootstrap } from '@/hooks/useAppStudioPreviewBridge';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

const STAGE_LABEL_MAP = new Map<string, string>([
  ['ignite', '点火 Worktree'],
  ['clarify', '锁定契约骨架'],
  ['implement', '代码实现'],
  ['implementation_check', '实施检查'],
  ['service_health', '服务更新与健康检查'],
  ['smoke', '冒烟测试'],
  ['fast_api', '冒烟测试'],
]);

export const AppStudioChatCards: React.FC = () => {
  const { activeProject, isAppStudioMode } = useActiveProjectLayoutMode();
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeRequirementTitle = useAppStudioStore((state) => state.activeRequirementTitle);
  const activeRequirementStatus = useAppStudioStore((state) => state.activeRequirementStatus);
  const activeChatScopeKind = useAppStudioStore((state) => state.activeChatScopeKind);

  const buildStreamByWorkspace = useAppStudioStageStore((state) => state.buildStreamByWorkspace);
  const contractDriftBySlice = useAppStudioStageStore((state) => state.contractDriftBySlice);
  const confirmAndStartBuild = useAppStudioStageStore((state) => state.confirmAndStartBuild);
  const settingsByDir = useAppStudioStageStore((state) => state.settingsByDir);
  const settingsSaving = useAppStudioStageStore((state) => state.settingsSaving);
  const saveEnvUpdates = useAppStudioStageStore((state) => state.saveEnvUpdates);
  const blockedGlobalEdit = useAppStudioStageStore((state) => state.blockedGlobalEdit);
  const setBlockedGlobalEdit = useAppStudioStageStore((state) => state.setBlockedGlobalEdit);
  const promoteBlockedEditToRequirement = useAppStudioStageStore(
    (state) => state.promoteBlockedEditToRequirement,
  );
  const creatingRequirement = useAppStudioStore((state) => state.creatingRequirement);

  useAppStudioRuntimeBootstrap({
    enabled: isAppStudioMode,
    targetDirectory: activeTargetDir,
  });

  const [envDrafts, setEnvDrafts] = React.useState<{ [key: string]: string }>({});


  const projectDir = activeProject?.path ?? null;
  const activeBuild = activeSliceId ? buildStreamByWorkspace[resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir)] : undefined;
  if (!isAppStudioMode) return null;
  const driftReasons = activeSliceId ? contractDriftBySlice[activeSliceId] ?? [] : [];
  const activeSettings = activeTargetDir ? settingsByDir[activeTargetDir] : undefined;
  const missingEnvKeys = activeSettings?.missing_env_keys ?? [];

  const showConfirmCard =
    activeChatScopeKind === 'requirement' &&
    Boolean(activeSliceId) &&
    Boolean(activeTargetDir) &&
    (activeRequirementStatus === 'clarifying' ||
      driftReasons.length > 0 ||
      Boolean(activeBuild && activeBuild.status !== 'idle'));

  const handleSaveEnv = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeTargetDir) return;
    const updates: { [key: string]: string } = {};
    for (const key of missingEnvKeys) {
      const value = envDrafts[key]?.trim();
      if (value) {
        updates[key] = value;
      }
    }
    if (Object.keys(updates).length === 0) return;
    await saveEnvUpdates(activeTargetDir, updates);
  };

  if (!showConfirmCard && missingEnvKeys.length === 0 && !blockedGlobalEdit) {
    return null;
  }

  return (
    <div data-app-studio-chat-cards="true" className="flex flex-col gap-2.5 px-3 py-2">
      {blockedGlobalEdit && activeProject ? (
        <div
          data-global-guard-card="true"
          className="rounded-lg border border-border/80 bg-muted/30 p-3 text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <Icon name="alert" className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
              <div className="min-w-0">
                <div className="font-semibold text-foreground">
                  全局对话仅用于快速微调，已拦截后端/数据表改动
                </div>
                <div className="mt-0.5 text-muted-foreground">
                  涉及路径：{blockedGlobalEdit.blockedPaths.join(', ')}
                </div>
              </div>
            </div>
            <button
              type="button"
              aria-label="关闭越界提示"
              onClick={() => setBlockedGlobalEdit(null)}
              className="rounded p-1 text-muted-foreground hover:bg-muted"
            >
              <Icon name="close" className="size-3.5" />
            </button>
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              data-global-guard-upgrade="true"
              disabled={creatingRequirement}
              onClick={() =>
                void promoteBlockedEditToRequirement(activeProject.id, activeProject.path)
              }
              className="h-7 gap-1 whitespace-nowrap px-2.5 text-xs"
            >
              <Icon name="sparkling-2" className="size-3.5 shrink-0" />
              <span>该改动涉及接口/数据表，一键转为独立需求继续</span>
            </Button>
          </div>
        </div>
      ) : null}

      {missingEnvKeys.length > 0 && activeTargetDir ? (
        <form
          onSubmit={(event) => void handleSaveEnv(event)}
          data-missing-env-card="true"
          className="rounded-lg border border-border/70 bg-card p-3 text-xs"
        >
          <div className="flex items-center gap-2 font-semibold text-foreground">
            <Icon name="error-warning" className="size-3.5 shrink-0 text-amber-500" />
            <span>缺失运行环境变量（写入当前工作区 .env）</span>
          </div>
          <div className="mt-2 flex flex-col gap-2">
            {missingEnvKeys.map((envKey) => (
              <label key={envKey} className="flex items-center gap-2">
                <span className="w-40 shrink-0 truncate font-mono text-[0.6875rem] text-muted-foreground">
                  {envKey}
                </span>
                <input
                  type="text"
                  value={envDrafts[envKey] ?? ''}
                  onChange={(event) =>
                    setEnvDrafts((prev) => ({ ...prev, [envKey]: event.target.value }))
                  }
                  data-missing-env-input={envKey}
                  placeholder={`填入 ${envKey}`}
                  className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 font-mono text-xs"
                />
              </label>
            ))}
          </div>
          <div className="mt-2.5 flex justify-end">
            <Button
              type="submit"
              size="sm"
              data-missing-env-save="true"
              disabled={settingsSaving}
              className="h-7 whitespace-nowrap px-3 text-xs"
            >
              保存并写入 .env
            </Button>
          </div>
        </form>
      ) : null}

      {showConfirmCard && activeSliceId && activeTargetDir ? (
        activeBuild && activeBuild.status !== 'idle' ? (
          <div
            data-app-studio-build-progress="true"
            className="rounded-lg border border-border/70 bg-card p-3 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-foreground">
                {activeBuild.status === 'building' ? (
                  <Icon name="loader-4" className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                ) : activeBuild.status === 'preview_ready' ? (
                  <Icon name="check" className="size-3.5 shrink-0 text-emerald-500" />
                ) : (
                  <Icon name="error-warning" className="size-3.5 shrink-0 text-amber-500" />
                )}
                <span>{activeRequirementTitle || activeSliceId} · 自动构建进度</span>
              </div>
              <span className="rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.625rem] text-muted-foreground">
                {activeBuild.status}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {activeBuild.stages.map((entry) => (
                <span
                  key={entry.stage}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium',
                    entry.status === 'failed'
                      ? 'text-destructive'
                      : entry.status === 'passed' || entry.status === 'running'
                        ? 'text-foreground'
                        : 'text-muted-foreground',
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      entry.status === 'passed'
                        ? 'bg-emerald-500'
                        : entry.status === 'running'
                          ? 'bg-sky-500'
                          : entry.status === 'failed'
                            ? 'bg-rose-500'
                            : 'bg-muted-foreground/50',
                    )}
                  />
                  <span>{STAGE_LABEL_MAP.get(entry.stage) ?? entry.stage} · {entry.detail ?? entry.status}</span>
                </span>
              ))}
            </div>

            {activeBuild.summary ? (
              <p className="mt-2 text-muted-foreground">{activeBuild.summary}</p>
            ) : null}
            {activeBuild.errors.length > 0 ? (
              <p className="mt-1 text-destructive">{activeBuild.errors.join('；')}</p>
            ) : null}
            {activeBuild.status === 'failed' ? (
              <div className="mt-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    void confirmAndStartBuild(activeSliceId, activeTargetDir, projectDir)
                  }
                  className="h-7 whitespace-nowrap px-2.5 text-xs"
                >
                  重试构建
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div
            data-app-studio-plan-card="true"
            className="rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-foreground">
                  {driftReasons.length > 0
                    ? `契约变更轻量重确认 · ${activeRequirementTitle || activeSliceId}`
                    : `方案确认卡 · ${activeRequirementTitle || activeSliceId}`}
                </div>
                <p className="mt-1 text-muted-foreground">
                  {driftReasons.length > 0
                    ? `检测到已锁定契约发生变动（${driftReasons.join('，')}），确认后将重新校准骨架与接口验证。`
                    : '确认后将自动建立独立 Worktree、锁定契约与用例骨架，并在完成快速接口验证后热刷右侧 Preview。'}
                </p>
              </div>
            </div>
            <div className="mt-2.5 flex items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                data-app-studio-confirm-build="true"
                onClick={() =>
                  void confirmAndStartBuild(activeSliceId, activeTargetDir, projectDir)
                }
                className="h-7 gap-1 whitespace-nowrap px-3 text-xs"
              >
                <Icon name="play" className="size-3.5 shrink-0" />
                <span>{driftReasons.length > 0 ? '重新确认并构建' : '确认并开始构建'}</span>
              </Button>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
};
