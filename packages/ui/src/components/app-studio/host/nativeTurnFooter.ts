import { el, iconElement, syncAttribute, syncText } from '@/components/chat/engine/native/dom';
import { buttonVariants } from '@/components/ui/button-variants';
import { cn } from '@/lib/utils';
import type { TurnChangedFile } from '@/components/chat/lib/turns/types';
import { turnActionStyles, turnChangesLabel, turnRevertLabel, type TurnTranslate } from '../turnActions';
import type { AppStudioAssistantBridge } from './useAppStudioAssistantBridge';

const buttonClass = cn(buttonVariants(turnActionStyles.button));
const buttonAttributes = { type: 'button', 'data-slot': 'button', 'data-size': turnActionStyles.button.size };

interface NativeTurnFooterUpdateInput {
  hostElement: HTMLElement;
  t: TurnTranslate;
  bridge: AppStudioAssistantBridge | undefined;
  showChangedFiles: boolean;
  files: readonly TurnChangedFile[];
  directory: string | null;
  sessionId: string | null;
  messageId: string;
  groupTurnId?: string;
  turnId?: string;
}

interface AppStudioNativeTurnFooterController {
  update: (input: NativeTurnFooterUpdateInput) => void;
  dispose: () => void;
}

export function createAppStudioNativeTurnFooter(): AppStudioNativeTurnFooterController {
  const studioBar = el('div', 'flex flex-col gap-1 pt-0.5', { 'data-app-studio-turn-actions': 'true' });
  const studioButtonsRow = el('div', 'flex flex-wrap items-center gap-1.5');
  const studioRevertBtn = el(
    'button',
    buttonClass,
    { ...buttonAttributes, 'data-app-studio-turn-revert': 'true' },
  );
  const studioRevertLabel = el('span');
  studioRevertBtn.append(iconElement('arrow-go-back', turnActionStyles.icon), studioRevertLabel);

  const studioDiffBtn = el(
    'button',
    buttonClass,
    { ...buttonAttributes, 'data-app-studio-turn-diff': 'true' },
  );
  const studioDiffLabel = el('span');
  studioDiffBtn.append(iconElement('code', turnActionStyles.icon), studioDiffLabel);

  const studioRevertError = el('div', turnActionStyles.error, {
    role: 'alert',
    'data-app-studio-turn-revert-error': 'true',
  });
  studioButtonsRow.append(studioRevertBtn, studioDiffBtn);
  studioBar.append(studioButtonsRow);

  let latestInput: NativeTurnFooterUpdateInput | null = null;
  let revertUnsubscribe: (() => void) | null = null;
  let subscribedRevertKey: string | null = null;

  const syncRevertLabel = () => {
    if (latestInput) syncText(studioRevertLabel, turnRevertLabel(latestInput.t, studioRevertBtn.disabled));
  };

  const applyRevertUiState = (pending: boolean, error: string | null) => {
    studioRevertBtn.disabled = pending;
    syncAttribute(studioRevertBtn, 'aria-busy', pending ? 'true' : undefined);
    syncRevertLabel();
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
        syncRevertLabel();
        syncText(studioDiffLabel, turnChangesLabel(input.t, input.files.length));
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
