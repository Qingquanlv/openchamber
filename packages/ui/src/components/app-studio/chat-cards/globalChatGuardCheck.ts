import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { AttachedFile } from '@/stores/types/sessionTypes';

const FILE_TOKEN_REGEX = /\b[A-Za-z0-9_./-]+\.(?:py|sql|prisma|tsx?|jsx?|ya?ml|json)\b/g;

export async function checkGlobalChatEditBeforeSend(input: {
  primaryText: string;
  attachments: readonly AttachedFile[];
}): Promise<boolean> {
  const studio = useAppStudioStore.getState();
  if (!studio.activeProjectId || studio.activeChatScopeKind !== 'global-chat') {
    return true;
  }

  const candidatePaths = new Set<string>();
  for (const attachment of input.attachments) {
    const candidate = attachment.serverPath || attachment.agentPath || attachment.filename;
    if (candidate?.trim()) {
      candidatePaths.add(candidate.trim());
    }
  }
  const matches = input.primaryText.match(FILE_TOKEN_REGEX) ?? [];
  for (const token of matches) {
    candidatePaths.add(token);
  }

  if (candidatePaths.size === 0) {
    return true;
  }

  const current = captureRuntimeInstance();
  const sourceSessionId = useSessionUIStore.getState().currentSessionId ?? undefined;
  try {
    const decision = await appStudioApi.guardGlobalEdit({
      paths: Array.from(candidatePaths),
      mode: 'global-chat',
      prompt: input.primaryText,
    });
    if (!current()) return false;
    if (!decision.allowed) {
      useAppStudioStageStore.getState().setBlockedGlobalEdit({
        projectId: studio.activeProjectId,
        sourceSessionId,
        prompt: input.primaryText,
        blockedPaths: decision.blockedPaths ?? [],
        suggestedSliceTitle: decision.suggestedSliceTitle ?? '新建独立需求',
        reason: decision.reason ?? 'schema_or_route_change',
      });
      return false;
    }
  } catch {
    return current();
  }

  return true;
}
