import { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import { installDom } from '../testing/dom';

const dom = installDom();
const { ParityHarness } = await import('../testing/parity');
const { createNativeAssistantMessage } = await import('./assistantMessage');
const { createNativeAssistantFooter } = await import('./assistantFooter');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const { useAppStudioStageStore } = await import('@/stores/useAppStudioStageStore');
afterAll(() => dom.restore());

const settle = () => act(async () => { await Promise.resolve(); });

async function answer() {
    const harness = new ParityHarness();
    const context = await harness.render();
    const view = createNativeAssistantMessage({
        message: {
            info: { role: 'assistant', id: 'msg_answer', sessionID: harness.sessionId, agent: 'build', providerID: 'provider', modelID: 'model',
                finish: 'stop', time: { created: 123, completed: 234 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } },
            parts: [{ type: 'text', id: 'part_text', sessionID: harness.sessionId, messageID: 'msg_answer', text: 'Done.' }],
        },
        turnGroupingContext: {
            turnId: 'msg_prompt', userMessageCreatedAt: 100, isLastAssistantInTurn: true, isFirstAssistantInTurn: true,
            isLatestTurn: true, hasTools: false, hasReasoning: false, isWorking: false,
        },
    }, context);
    await harness.commit(() => harness.native.append(view.element));
    const trigger = view.element.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
    if (!trigger) throw new Error('No menu trigger');
    return { harness, view, trigger };
}

test('a keyboard click opens the menu with focus on its first action', async () => {
    const { harness, view, trigger } = await answer();
    try {
        trigger.focus();
        await act(async () => { trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 })); });
        await settle();
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(1);
        expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    } finally {
        await harness.commit(view.dispose);
        await harness.dispose();
    }
});

test('pressing the trigger of an open menu closes it and does not open it again', async () => {
    const { harness, view, trigger } = await answer();
    try {
        await act(async () => { trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
        await settle();
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(1);
        await act(async () => {
            trigger.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerType: 'mouse', bubbles: true, cancelable: true }));
            trigger.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true }));
        });
        await settle();
        await act(async () => { trigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
        await settle();
        expect(harness.hub.getOverlaySnapshot()).toHaveLength(0);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
    } finally {
        await harness.commit(view.dispose);
        await harness.dispose();
    }
});

test('native assistant footer disables App Studio revert while pending, prevents double-clicks, and shows errors', async () => {
    const prevProjects = useProjectsStore.getState();
    useProjectsStore.setState({
        projects: [{ id: 'proj-native', path: '/project', label: 'project' }],
        activeProjectId: 'proj-native',
    });
    useAppStudioStore.setState({ layoutModeByProject: { 'proj-native': 'app-studio' }, activeSliceId: 'slice-a' });
    useAppStudioStageStore.getState().resetStageStateForTests();

    const harness = new ParityHarness('native-footer-sess', '/project');
    const context = await harness.render();
    const footer = createNativeAssistantFooter(false);
    let revertClicks = 0;
    const contextWithSpy = {
        ...context,
        assistant: context.assistant
            ? {
                ...context.assistant,
                appStudio: {
                    ...context.assistant.appStudio,
                    revertTurn: async () => {
                        revertClicks += 1;
                        return false;
                    },
                },
            }
            : context.assistant,
    };

    try {
        footer.update(
            true,
            {
                turnId: 'turn-native-1',
                snapshotTurnId: 'snap-1',
                isFirstAssistantInTurn: true,
                isLastAssistantInTurn: true,
                isLatestTurn: true,
                hasTools: true,
                hasReasoning: false,
                isWorking: false,
                userMessageCreatedAt: 100,
                changedFiles: [{ file: 'src/App.tsx', additions: 1, deletions: 0 }],
            },
            contextWithSpy,
            'msg-native-1',
        );
        const revertBtn = footer.element.querySelector<HTMLButtonElement>('[data-app-studio-turn-revert="true"]');
        expect(revertBtn).not.toBeNull();
        expect(revertBtn?.disabled).toBe(false);

        useAppStudioStageStore.setState({ revertPendingByKey: { 'msg-native-1': true } });
        expect(revertBtn?.disabled).toBe(true);
        expect(revertBtn?.getAttribute('aria-busy')).toBe('true');
        revertBtn?.click();
        expect(revertClicks).toBe(0);

        useAppStudioStageStore.setState({
            revertPendingByKey: { 'msg-native-1': false },
            revertErrorByKey: { 'msg-native-1': 'Checkpoint failed' },
        });
        expect(revertBtn?.disabled).toBe(false);
        expect(footer.element.querySelector('[data-app-studio-turn-revert-error="true"]')?.textContent).toContain(
            'Checkpoint failed',
        );
    } finally {
        footer.dispose();
        useAppStudioStageStore.getState().resetStageStateForTests();
        useAppStudioStore.getState().resetStudioStateForTests();
        useProjectsStore.setState(prevProjects, true);
        await harness.dispose();
    }
});
