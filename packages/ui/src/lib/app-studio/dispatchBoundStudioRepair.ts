import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { opencodeClient } from '@/lib/opencode/client';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSelectionStore } from '@/sync/selection-store';
import { appStudioApi } from './apiClient';

function resolveDispatchModel(sessionId: string): { providerId: string; modelId: string } | null {
  const selection = useSelectionStore.getState();
  const saved = selection.getSessionModelSelection(sessionId);
  if (saved?.providerId && saved?.modelId) return saved;
  const last = selection.lastUsedProvider;
  if (last?.providerID && last?.modelID) {
    return { providerId: last.providerID, modelId: last.modelID };
  }
  const config = useConfigStore.getState();
  if (config.currentProviderId && config.currentModelId) {
    return { providerId: config.currentProviderId, modelId: config.currentModelId };
  }
  return null;
}

export async function dispatchBoundStudioRepair(input: {
  projectDir: string; targetDir: string; sliceId: string; runtimeKey: string;
  dispatchId: string; text: string; retryUnstartedAfterMs?: number;
}): Promise<void> {
  const { projectDir, targetDir, sliceId, runtimeKey, dispatchId, text } = input;
  const normalizedTargetDir = normalizeStudioDirectory(targetDir) || targetDir;
  if (runtimeKey !== getRuntimeKey()) throw new Error('运行环境已切换');
  const current = captureRuntimeInstance();
  const tree = await appStudioApi.getProjectRequirements(projectDir);
  const bound = tree.active.find(
    (item) => item.slice_id === sliceId && (normalizeStudioDirectory(item.worktree_dir) || item.worktree_dir) === normalizedTargetDir,
  );
  const id = bound?.main_session_id;
  if (!id || getRuntimeKey() !== runtimeKey) throw new Error('无法定位需求绑定的主会话');
  const selection = useSelectionStore.getState();
  const model = resolveDispatchModel(id);
  if (!model) throw new Error('主会话缺少模型配置');
  const key = JSON.stringify(['fda-repair', runtimeKey, normalizedTargetDir, id, dispatchId]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const messageId = 'msg_' + Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const deliver = async () => {
    if (!current()) throw new Error('FDA runtime changed');
    const sent = localStorage.getItem(key);
    const retry = input.retryUnstartedAfterMs;
    if (sent && (!retry || !Number.isFinite(Number(sent)) || Date.now() - Number(sent) < retry)) return;
    const lock = retry ? String(Date.now()) : 'sending';
    localStorage.setItem(key, lock);
    try {
      await opencodeClient.sendMessage({
        runtimeKey, id, directory: normalizedTargetDir, providerID: model.providerId,
        model: { providerID: model.providerId, id: model.modelId },
        agent: selection.getSessionAgentSelection(id) ?? undefined,
        text, messageId,
      });
      if (!retry) localStorage.setItem(key, 'sent');
    } catch (error) {
      if (localStorage.getItem(key) === lock) {
        localStorage.removeItem(key);
      }
      throw error;
    }
  };
  if (navigator.locks) await navigator.locks.request(key, deliver);
  else await deliver();
}
