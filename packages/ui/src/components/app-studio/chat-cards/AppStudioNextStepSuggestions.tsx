import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import type { Message, Part } from '@/lib/opencode/model';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionMessagesSelector } from '@/sync/session-message-hooks';
import { SyncRuntimeContext } from '@/sync/sync-runtime-context';
import type { State } from '@/sync/types';
import { buildProjectNextStepSuggestions } from './nextStepSuggestions';

interface AppStudioNextStepSuggestionsProps {
  sessionId: string | null;
  directory?: string;
}

function selectLatestAssistantText(messages: Message[], state: State): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== 'assistant') continue;
    const parts: Part[] = state.part[msg.id] ?? [];
    const textParts: string[] = [];
    for (const part of parts) {
      if (part.type === 'text' && part.text && part.text.trim()) {
        textParts.push(part.text.trim());
      }
    }
    if (textParts.length > 0) {
      return textParts.join('\n').slice(0, 1200);
    }
  }
  return '';
}

interface NextStepSuggestionsBarProps {
  sessionTitle: string | null;
  latestAssistantText: string;
}

const NextStepSuggestionsBar: React.FC<NextStepSuggestionsBarProps> = ({
  sessionTitle,
  latestAssistantText,
}) => {
  const { activeProject, isAppStudioMode } = useActiveProjectLayoutMode();
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeStageTab = useAppStudioStore((state) => state.activeStageTab);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeRequirementTitle = useAppStudioStore((state) => state.activeRequirementTitle);
  const activeRequirementStatus = useAppStudioStore((state) => state.activeRequirementStatus);
  const requirementsByProject = useAppStudioStore((state) => state.requirementsByProject);
  const previewPath = useAppStudioStore((state) => state.previewPath);

  const previewRuntimeError = useAppStudioStageStore((state) => state.previewRuntimeError);
  const settingsByDir = useAppStudioStageStore((state) => state.settingsByDir);

  const activeSlice = React.useMemo(() => {
    if (!activeSliceId) return null;
    for (const tree of Object.values(requirementsByProject)) {
      const match = [...tree.active, ...tree.archived].find((item) => item.slice_id === activeSliceId);
      if (match) return match;
    }
    return null;
  }, [activeSliceId, requirementsByProject]);

  const activeSettings = activeTargetDir ? settingsByDir[activeTargetDir] : undefined;
  const suggestions = React.useMemo(
    () =>
      buildProjectNextStepSuggestions({
        projectName: activeProject?.label ?? activeProject?.path ?? null,
        sessionTitle,
        requirementTitle: activeRequirementTitle,
        latestAssistantText,
        previewPath,
        hasRuntimeError: Boolean(previewRuntimeError),
        runtimeError: previewRuntimeError,
        missingEnvKeys: activeSettings?.missing_env_keys,
        previewDirty: activeSlice?.preview_dirty,
        deepAcceptancePassed: activeSlice?.deep_acceptance_passed,
        isArchived: Boolean(activeSlice?.archived || activeRequirementStatus === 'finalized'),
        activeStageTab,
      }),
    [
      activeProject?.label,
      activeProject?.path,
      activeRequirementStatus,
      activeRequirementTitle,
      activeStageTab,
      activeSettings?.missing_env_keys,
      activeSlice?.archived,
      activeSlice?.deep_acceptance_passed,
      activeSlice?.preview_dirty,
      latestAssistantText,
      previewPath,
      previewRuntimeError,
      sessionTitle,
    ],
  );

  if (!isAppStudioMode || suggestions.length === 0) {
    return null;
  }

  return (
    <div
      data-app-studio-next-steps="true"
      aria-label="下一步快捷建议"
      className="no-scrollbar flex w-full items-center gap-1.5 overflow-x-auto pb-0.5"
    >
      {suggestions.map((suggestion) => (
        <button
          key={suggestion.id}
          type="button"
          data-next-step-chip={suggestion.id}
          title={suggestion.prompt}
          onClick={() => {
            useInputStore.getState().setPendingInputText(suggestion.prompt, 'replace');
          }}
          className="oc-raised inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs text-foreground transition-colors hover:bg-interactive-hover"
        >
          <Icon name="sparkling-2" className="size-3 shrink-0 text-muted-foreground" />
          <span>{suggestion.label}</span>
        </button>
      ))}
    </div>
  );
};

const SyncedNextStepSuggestions: React.FC<{
  sessionId: string;
  directory: string | undefined;
  sessionTitle: string | null;
}> = ({ sessionId, directory, sessionTitle }) => {
  const latestAssistantText = useSessionMessagesSelector(
    sessionId,
    directory,
    selectLatestAssistantText,
    Object.is,
    true,
  );
  return (
    <NextStepSuggestionsBar
      sessionTitle={sessionTitle}
      latestAssistantText={latestAssistantText}
    />
  );
};

export const AppStudioNextStepSuggestions: React.FC<AppStudioNextStepSuggestionsProps> = ({
  sessionId,
  directory,
}) => {
  const { activeProject } = useActiveProjectLayoutMode();
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const syncRuntime = React.useContext(SyncRuntimeContext);
  const sessionTitle = useGlobalSessionsStore((state) =>
    sessionId ? state.entityById.get(sessionId)?.title ?? null : null,
  );
  const effectiveDir = directory ?? activeTargetDir ?? activeProject?.path ?? undefined;

  if (syncRuntime && sessionId) {
    return (
      <SyncedNextStepSuggestions
        sessionId={sessionId}
        directory={effectiveDir}
        sessionTitle={sessionTitle}
      />
    );
  }

  return <NextStepSuggestionsBar sessionTitle={sessionTitle} latestAssistantText="" />;
};
