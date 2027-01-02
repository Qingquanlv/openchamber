import { resolvePreviewWorkspaceKey } from '@/stores/appStudioStageHelpers';
import React from 'react';
import { RequirementWorkflowCard } from './RequirementWorkflowCard';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/lib/i18n';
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
  const setActiveStageTab = useAppStudioStore((state) => state.setActiveStageTab);

  const buildStreamByWorkspace = useAppStudioStageStore((state) => state.buildStreamByWorkspace);
  const contractDriftBySlice = useAppStudioStageStore((state) => state.contractDriftBySlice);
  const confirmAndStartBuild = useAppStudioStageStore((state) => state.confirmAndStartBuild);
  const settingsByDir = useAppStudioStageStore((state) => state.settingsByDir);
  const blockedGlobalEdit = useAppStudioStageStore((state) =>
    state.blockedGlobalEdit?.projectId === activeProject?.id ? state.blockedGlobalEdit : null,
  );
  const setBlockedGlobalEdit = useAppStudioStageStore((state) => state.setBlockedGlobalEdit);
  const promoteBlockedEditToRequirement = useAppStudioStageStore(
    (state) => state.promoteBlockedEditToRequirement,
  );
  const createError = useAppStudioStore((state) => state.createRequirementError);
  const creatingRequirement = useAppStudioStore((state) => state.creatingRequirement);

  useAppStudioRuntimeBootstrap({
    enabled: isAppStudioMode,
    targetDirectory: activeTargetDir,
  });

  const projectDir = activeProject?.path ?? null;
  const activeBuild = activeSliceId ? buildStreamByWorkspace[resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir)] : undefined;
  if (!isAppStudioMode) return null;
  const driftReasons = activeSliceId ? contractDriftBySlice[activeSliceId] ?? [] : [];
  const normalizedTargetDir = activeTargetDir
    ? normalizeStudioDirectory(activeTargetDir) || activeTargetDir
    : null;
  const activeSettings = normalizedTargetDir ? settingsByDir[normalizedTargetDir] : undefined;
  const missingEnvKeys = activeSettings?.missing_env_keys ?? [];

  const showWorkflow = activeChatScopeKind === 'requirement' && activeSliceId && activeTargetDir &&
    activeRequirementStatus !== 'finalized';

  if (!showWorkflow && missingEnvKeys.length === 0 && !blockedGlobalEdit) {
    return null;
  }

  return (
    <div data-app-studio-chat-cards="true" className="flex flex-col gap-2.5 px-3 py-2">
      {blockedGlobalEdit && activeProject ? (
        <div
          data-global-guard-card="true"
          className="oc-tile rounded-xl p-3 typography-meta [overflow-wrap:anywhere]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <Icon name="alert" className="mt-0.5 size-3.5 shrink-0 text-[var(--status-warning-text)]" />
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
          {createError && <p role="alert" className="text-destructive">{createError}</p>}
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
          onInspectArchitecture={() => setActiveStageTab('spec')}
        />
      ) : null}

      {missingEnvKeys.length > 0 && activeTargetDir ? (
        <WorkspaceEnv key={activeTargetDir} directory={activeTargetDir} keys={missingEnvKeys} />
      ) : null}
    </div>
  );
};

function WorkspaceEnv({ directory, keys }: { directory: string; keys: readonly string[] }) {
  const { t } = useI18n();
  const saving = useAppStudioStageStore((state) => state.settingsSaving);
  const save = useAppStudioStageStore((state) => state.saveEnvUpdates);
  const [drafts, setDrafts] = React.useState(() => new Map<string, string>());
  const [failed, setFailed] = React.useState(false);
  const filled = keys.filter((key) => drafts.get(key)?.trim());

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !filled.length) return;
    setFailed(false);
    const updates = Object.fromEntries(filled.map((key) => [key, drafts.get(key)?.trim() ?? '']));
    if (await save(directory, updates)) setDrafts(new Map());
    else setFailed(true);
  };

  return (
    <details data-missing-env-card="true" className="group/env min-w-0 typography-meta">
      <summary className="flex min-h-7 cursor-pointer list-none items-center gap-1.5 rounded-md px-1 text-muted-foreground hover:text-foreground pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <Icon name="settings-3" className="size-3.5 shrink-0" />
        <span>{t('settings.environment.user.title')}</span>
        <span className="tabular-nums">{keys.length}</span>
        <Icon name="arrow-down-s" className="size-3.5 shrink-0 group-open/env:rotate-180" />
      </summary>
      <form onSubmit={submit} className="oc-tile mt-1 space-y-3 rounded-xl p-3">
        <p className="text-muted-foreground">{t('studio.env.hint')}</p>
        <div className="max-h-[32dvh] space-y-2 overflow-y-auto p-1">
          {keys.map((key) => (
            <label key={key} className="block space-y-1">
              <bdi dir="ltr" className="block font-mono typography-micro [overflow-wrap:anywhere]">{key}</bdi>
              <Input
                type="password"
                autoComplete="new-password"
                dir="ltr"
                disabled={saving}
                value={drafts.get(key) ?? ''}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setDrafts((prev) => new Map(prev).set(key, value));
                }}
                data-missing-env-input={key}
              />
            </label>
          ))}
        </div>
        {failed ? <p role="alert" className="text-destructive">{t('settings.environment.editor.saveFailed')}</p> : null}
        <div className="flex justify-end">
          <Button type="submit" size="sm" data-missing-env-save="true" disabled={saving || !filled.length}>
            {t('settings.environment.editor.save')}
          </Button>
        </div>
      </form>
    </details>
  );
}
