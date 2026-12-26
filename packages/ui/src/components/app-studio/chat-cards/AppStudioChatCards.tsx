import { resolvePreviewWorkspaceKey } from '@/stores/appStudioStageHelpers';
import React from 'react';
import { RequirementWorkflowCard } from './RequirementWorkflowCard';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppStudioRuntimeBootstrap } from '@/hooks/useAppStudioPreviewBridge';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';

export const AppStudioChatCards: React.FC<{ sessionBusy?: boolean }> = ({ sessionBusy = false }) => {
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
  const settingsErrorByDir = useAppStudioStageStore((state) => state.settingsErrorByDir);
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
  const normalizedTargetDir = activeTargetDir
    ? normalizeStudioDirectory(activeTargetDir) || activeTargetDir
    : null;
  const activeSettings = normalizedTargetDir ? settingsByDir[normalizedTargetDir] : undefined;
  const settingsError = normalizedTargetDir ? settingsErrorByDir[normalizedTargetDir] ?? null : null;
  const missingEnvKeys = activeSettings?.missing_env_keys ?? [];

  const showWorkflow = activeChatScopeKind === 'requirement' && activeSliceId && activeTargetDir &&
    activeRequirementStatus !== 'finalized';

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

  if (!showWorkflow && missingEnvKeys.length === 0 && !blockedGlobalEdit) {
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
              className="h-auto min-h-7 max-w-full gap-1 whitespace-normal px-2.5 py-1 text-start text-xs"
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
              <label key={envKey} className="flex flex-wrap items-center gap-2">
                <span className="min-w-28 max-w-full shrink-0 truncate font-mono text-[0.6875rem] text-muted-foreground">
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
          {settingsError ? (
            <p role="alert" data-missing-env-error="true" className="mt-2 text-[0.6875rem] text-destructive">
              {settingsError}
            </p>
          ) : null}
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

      {showWorkflow && activeSliceId && activeTargetDir ? (
        <RequirementWorkflowCard
          key={resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir)}
          sliceId={activeSliceId}
          targetDirectory={activeTargetDir}
          title={activeRequirementTitle || activeSliceId}
          requirementStatus={activeRequirementStatus}
          build={activeBuild}
          sessionBusy={sessionBusy}
          driftReasons={driftReasons}
          onConfirm={() => void confirmAndStartBuild(activeSliceId, activeTargetDir, projectDir)}
        />
      ) : null}
    </div>
  );
};
