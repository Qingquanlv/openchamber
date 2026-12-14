import { getFileTypeIconHref } from '@/lib/fileTypeIcons';
import { hasTextSelectionInside } from '@/lib/textSelection';
import { cn } from '@/lib/utils';
import type { TurnChangedFile, TurnGroupingContext } from '../../../lib/turns/types';
import { TURN_ACTION_GROUP_CLASS } from '../../../message/body/AssistantTurnFooter';
import { MESSAGE_FOOTER_CONTAINER_STYLE } from '../../../message/body/messageBodyStyles';
import {
    getDisplayFileName, CHANGED_FILE_CHIP_BUTTON_CLASS_NAME,
    CHANGED_FILE_CHIP_CLASS_NAME, CHANGED_FILE_CHIP_HOVER_CLASS_NAME, CHANGED_FILE_CHIP_LIMIT, CHANGED_FILE_CHIP_STYLE,
} from '../../../message/body/changedFileChip';
import { createAssistantFacts } from './assistantFacts';
import { el, iconElement, patchChildren, syncAttribute, syncChildren, syncText } from '../dom';
import type { NativeContext } from '../types';

const emptyFiles: TurnChangedFile[] = [];

function fileChip(file: TurnChangedFile, interactive: boolean, context: NativeContext, open: (file: string) => void) {
    const node = interactive
        ? el('button', CHANGED_FILE_CHIP_BUTTON_CLASS_NAME, {
            type: 'button', title: file.file, 'aria-label': context.i18n.t('chat.changedFiles.actions.openFileTitle', { path: file.file }),
        })
        : el('span', 'inline-flex h-8 max-w-full items-center', { title: file.file });
    if (interactive) {
        node.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!hasTextSelectionInside(node)) open(file.file);
        });
    }
    const pill = el('span', cn(CHANGED_FILE_CHIP_CLASS_NAME, interactive && CHANGED_FILE_CHIP_HOVER_CLASS_NAME));
    pill.style.lineHeight = CHANGED_FILE_CHIP_STYLE.lineHeight;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', cn('block h-4 w-4 flex-shrink-0', 'h-3.5 w-3.5 flex-shrink-0'));
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    const use = document.createElementNS(icon.namespaceURI, 'use');
    const themeVariant = context.assistant?.theme?.metadata.variant === 'light' ? 'light' : 'dark';
    const href = getFileTypeIconHref(file.file, { themeVariant });
    use.setAttribute('href', href);
    use.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
    icon.append(use);
    const name = el('span', 'max-w-52 truncate text-foreground/80', { title: file.file });
    name.textContent = getDisplayFileName(file.file);
    pill.append(icon, name);
    if (file.additions !== undefined && file.deletions !== undefined) {
        const counts = el('span', 'inline-flex shrink-0 items-baseline gap-1 whitespace-nowrap tabular-nums typography-meta');
        const added = el('span', 'text-[var(--status-success)]');
        const removed = el('span', 'text-[var(--status-error)]');
        added.textContent = `+${file.additions}`;
        removed.textContent = `−${file.deletions}`;
        counts.append(added, ' ', removed);
        pill.append(counts);
    }
    node.append(pill);
    return node;
}

export function createNativeAssistantFooter(touchActions: boolean) {
    const element = el('div', 'mt-2 mb-1 flex flex-col gap-y-1.5', { 'data-message-footer': '' });
    Object.assign(element.style, MESSAGE_FOOTER_CONTAINER_STYLE);
    const header = el('div', 'flex items-center gap-3');
    const factsNode = el('div', 'message-footer__facts whitespace-nowrap typography-meta text-muted-foreground');
    const facts = createAssistantFacts(factsNode);
    const actions = touchActions ? header : el('div', TURN_ACTION_GROUP_CLASS, { 'data-message-action-group': 'true' });
    const changed = el('div', 'flex flex-wrap items-center gap-x-2.5 gap-y-1');
    header.append(factsNode);
    if (!touchActions) header.append(actions);
    element.append(header);
    const overflow = el('button', CHANGED_FILE_CHIP_BUTTON_CLASS_NAME, { type: 'button' });
    const overflowPill = el('span', cn(CHANGED_FILE_CHIP_CLASS_NAME, CHANGED_FILE_CHIP_HOVER_CLASS_NAME));
    overflowPill.style.lineHeight = CHANGED_FILE_CHIP_STYLE.lineHeight;
    const overflowChevron = el('span', 'inline-flex h-[round(1.35em,1px)] items-center');
    overflowChevron.append(iconElement('arrow-up-s', 'h-3.5 w-3.5'));
    const overflowText = document.createTextNode('');
    overflow.append(overflowPill);
    let files = emptyFiles;
    let context: NativeContext;
    let turnId: string | undefined;
    let groupTurnId: string | undefined;
    let messageId = '';
    let latest = false;
    let expanded = false;
    let revertUnsubscribe: (() => void) | null = null;
    let subscribedRevertKey: string | null = null;
    const chips = new Map<string, { file: TurnChangedFile; interactive: boolean; node: HTMLElement }>();
    const studioBar = el('div', 'flex flex-col gap-1 pt-0.5', { 'data-app-studio-turn-actions': 'true' });
    const studioButtonsRow = el('div', 'flex flex-wrap items-center gap-1.5');
    const studioRevertBtn = el('button', 'inline-flex h-6 items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50', { type: 'button', 'data-app-studio-turn-revert': 'true' });
    const studioRevertLabel = el('span');
    studioRevertLabel.textContent = '↺ 回退到此版本';
    studioRevertBtn.append(iconElement('arrow-go-back', 'size-3 shrink-0'), studioRevertLabel);
    const studioDiffBtn = el('button', 'inline-flex h-6 items-center gap-1 rounded-md border border-border/80 bg-background/80 px-2 text-[0.6875rem] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground', { type: 'button', 'data-app-studio-turn-diff': 'true' });
    const studioDiffLabel = el('span');
    studioDiffBtn.append(iconElement('code', 'size-3 shrink-0'), studioDiffLabel);
    const studioRevertError = el('div', 'text-[0.6875rem] text-destructive', { role: 'alert', 'data-app-studio-turn-revert-error': 'true' });
    studioButtonsRow.append(studioRevertBtn, studioDiffBtn);
    studioBar.append(studioButtonsRow);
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
        if (studioRevertBtn.disabled || !context?.assistant?.appStudio) return;
        void context.assistant.appStudio.revertTurn({
            targetDir: context.directory ?? null,
            sessionId: context.sessionId ?? null,
            messageId: messageId || groupTurnId || turnId || '',
            turnId: groupTurnId ?? turnId,
            paths: files.map((item) => item.file),
        });
    };
    studioDiffBtn.onclick = (event) => {
        event.stopPropagation();
        context?.assistant?.appStudio?.openWalkthrough(context.directory ?? null);
    };

    const open = (file: string) => context.assistant?.openTurnDiff({
        directory: context.directory ?? null, file, sessionId: context.sessionId, turnId: latest ? undefined : turnId,
    });
    overflow.onclick = (event) => {
        event.stopPropagation();
        expanded = !expanded;
        paint();
        if (!expanded && overflow.ownerDocument.activeElement === overflow) {
            overflow.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
    };

    function paint() {
        const hiddenCount = files.length - CHANGED_FILE_CHIP_LIMIT;
        const nodes = (expanded ? files : files.slice(0, CHANGED_FILE_CHIP_LIMIT)).map((file) => {
            const interactive = Boolean((latest || turnId) && file.inTurnDiff !== false);
            const previous = chips.get(file.file);
            if (previous && previous.interactive === interactive && sameFile(previous.file, file)) return previous.node;
            previous?.node.remove();
            const node = fileChip(file, interactive, context, open);
            chips.set(file.file, { file, interactive, node });
            return node;
        });
        const visible = new Set(nodes);
        for (const [name, chip] of chips) {
            if (!visible.has(chip.node)) {
                chip.node.remove();
                chips.delete(name);
            }
        }
        if (hiddenCount > 0) {
            const { t } = context.i18n;
            const label = expanded ? t('chat.changedFiles.actions.showFewer') : t('chat.changedFiles.actions.otherFiles', { count: hiddenCount });
            syncAttribute(overflow, 'aria-expanded', String(expanded));
            syncAttribute(overflow, 'aria-label', label);
            syncAttribute(overflow, 'data-row-tooltip', label);
            if (!expanded) syncText(overflowText, `+${hiddenCount}`);
            syncChildren(overflowPill, [expanded ? overflowChevron : overflowText]);
            nodes.push(overflow);
        } else {
            overflow.remove();
        }
        patchChildren(changed, nodes);
    }

    return {
        element, facts, actions, touchActions,
        update(showChangedFiles: boolean, turn: TurnGroupingContext | undefined, nextContext: NativeContext, nextMessageId = '') {
            const nextFiles = showChangedFiles ? turn?.changedFiles ?? emptyFiles : emptyFiles;
            const nextLatest = turn?.isLatestTurn === true;
            const nextTurnId = turn?.snapshotTurnId;
            const nextGroupTurnId = turn?.turnId;
            const nextStudioEnabled = Boolean(nextContext.assistant?.appStudio?.isAppStudioMode && showChangedFiles && nextFiles.length > 0);
            const newPresentation = context?.i18n !== nextContext.i18n
                || context?.assistant?.theme?.metadata.variant !== nextContext.assistant?.theme?.metadata.variant;
            const needsPaint = newPresentation || files !== nextFiles || latest !== nextLatest || turnId !== nextTurnId;
            context = nextContext;
            files = nextFiles;
            latest = nextLatest;
            turnId = nextTurnId;
            groupTurnId = nextGroupTurnId;
            messageId = nextMessageId;
            if (!showChangedFiles) {
                changed.remove();
                expanded = false;
            } else if (!changed.parentNode) element.append(changed);
            if (nextStudioEnabled) {
                const nextRevertKey = messageId || groupTurnId || turnId || nextContext.assistant?.appStudio?.activeSliceId || 'turn';
                if (subscribedRevertKey !== nextRevertKey) {
                    revertUnsubscribe?.();
                    subscribedRevertKey = nextRevertKey;
                    revertUnsubscribe = nextContext.assistant?.appStudio?.subscribeRevertState(
                        nextRevertKey,
                        ({ pending, error }) => applyRevertUiState(pending, error),
                    ) ?? null;
                }
                syncText(studioDiffLabel, `查看改动 (${nextFiles.length} 文件)`);
                if (!studioBar.parentNode) element.append(studioBar);
            } else {
                revertUnsubscribe?.();
                revertUnsubscribe = null;
                subscribedRevertKey = null;
                applyRevertUiState(false, null);
                studioBar.remove();
            }
            if (newPresentation) {
                for (const { node } of chips.values()) node.remove();
                chips.clear();
            }
            if (needsPaint) paint();
        },
        dispose() {
            facts.dispose();
            revertUnsubscribe?.();
            revertUnsubscribe = null;
            subscribedRevertKey = null;
            overflow.onclick = null;
            studioRevertBtn.onclick = null;
            studioDiffBtn.onclick = null;
            studioBar.remove();
            element.remove();
        },
    };
}

function sameFile(a: TurnChangedFile, b: TurnChangedFile) {
    return a.file === b.file && a.additions === b.additions && a.deletions === b.deletions && a.inTurnDiff === b.inTurnDiff;
}
