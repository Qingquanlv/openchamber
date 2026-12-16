import { el, iconElement, syncAttribute, syncText } from '@/components/chat/engine/native/dom';
import type { TurnChangedFile } from '@/components/chat/lib/turns/types';
import type { AppStudioAssistantBridge } from './useAppStudioAssistantBridge';

export interface NativeTurnFooterUpdateInput {
  hostElement: HTMLElement;
  bridge: AppStudioAssistantBridge | undefined;
  showChangedFiles: boolean;
  files: readonly TurnChangedFile[];
  directory: string | null;
  sessionId: string | null;
  messageId: string;
  groupTurnId?: string;
  turnId?: string;
}

export interface AppStudioNativeTurnFooterController {
  update: (input: NativeTurnFooterUpdateInput) => void;
  dispose: () => void;
}

export function createAppStudioNativeTurnFooter(): AppStudioNativeTurnFooterController {
  const studioBar = el('div', 'flex flex-col gap-1 pt-0.5', { 'data-app-studio-turn-actions': 'true' });
  const studioButtonsRow = el('div', 'flex flex-wrap items-center gap-1.5');
  const studioRevertBtn = el(
    'button',
    'inline-flex h-6 items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50',
    { type: 'button', 'data-app-studio-turn-revert': 'true' },
  );
  const studioRevertLabel = el('span');
  studioRevertLabel.textContent = '↺ 回退到此版本';
  studioRevertBtn.append(iconElement('arrow-go-back', 'size-3 shrink-0'), studioRevertLabel);

  const studioDiffBtn = el(
    'button',
    'inline-flex h-6 items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
    { type: 'button', 'data-app-studio-turn-diff': 'true' },
  );
  const studioDiffLabel = el('span');
  studioDiffBtn.append(iconElement('code', 'size-3 shrink-0'), studioDiffLabel);

  const studioRevertError = el('div', 'text-[0.6875rem] text-destructive', {
    role: 'alert',
    'data-app-studio-turn-revert-error': 'true',
  });
  studioButtonsRow.append(studioRevertBtn, studioDiffBtn);
  studioBar.append(studioButtonsRow);

  let latestInput: NativeTurnFooterUpdateInput | null = null;
  let revertUnsubscribe: (() => void) | null = null;
  let subscribedRevertKey: string | null = null;

  const applyRevertUiState = (pending: boolean, error: string | null) => {
    studioRevertBtn.disabled = pending;
    syncAttribute(studioRevertBtn, 'aria-busy', pending ? 'true' : undefined);
    syncText(studioRevertLabel, pending ? '正在回退...' : '↺ 回退到此版本');
    if (error) {
      syncText(studioRevertError, error);
      if (!studioRevertError.parentNode) studioBar.append(studioRevertError);
    } else {
      studioRevertError.remove();
    }
  };

  studioRevertBtn.onclick = (event) => {
    event.stopPropagation();
    const current = latestInput;
    if (studioRevertBtn.disabled || !current?.bridge) return;
    void current.bridge.revertTurn({
      targetDir: current.directory,
      sessionId: current.sessionId,
      messageId: current.messageId || current.groupTurnId || current.turnId || '',
      turnId: current.groupTurnId ?? current.turnId,
      paths: current.files.map((item) => item.file),
    });
  };

  studioDiffBtn.onclick = (event) => {
    event.stopPropagation();
    latestInput?.bridge?.openWalkthrough(latestInput.directory);
  };

  return {
    update(input) {
      latestInput = input;
      const enabled = Boolean(
        input.bridge?.isAppStudioMode && input.showChangedFiles && input.files.length > 0,
      );
      if (enabled && input.bridge) {
        const nextRevertKey =
          input.messageId || input.groupTurnId || input.turnId || input.bridge.activeSliceId || 'turn';
        if (subscribedRevertKey !== nextRevertKey) {
          revertUnsubscribe?.();
          subscribedRevertKey = nextRevertKey;
          revertUnsubscribe = input.bridge.subscribeRevertState(
            nextRevertKey,
            ({ pending, error }) => applyRevertUiState(pending, error),
          );
        }
        syncText(studioDiffLabel, `查看改动 (${input.files.length} 文件)`);
        if (!studioBar.parentNode) input.hostElement.append(studioBar);
      } else {
        revertUnsubscribe?.();
        revertUnsubscribe = null;
        subscribedRevertKey = null;
        applyRevertUiState(false, null);
        studioBar.remove();
      }
    },
    dispose() {
      revertUnsubscribe?.();
      revertUnsubscribe = null;
      subscribedRevertKey = null;
      latestInput = null;
      studioRevertBtn.onclick = null;
      studioDiffBtn.onclick = null;
      studioBar.remove();
    },
  };
}
