import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'https://local.test/' });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  history: dom.history,
  localStorage: dom.localStorage,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  HTMLButtonElement: dom.HTMLButtonElement,
  SVGElement: dom.SVGElement,
  Node: dom.Node,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  ClipboardEvent: dom.ClipboardEvent,
  File: dom.File,
  FileReader: dom.FileReader,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
};

const previous = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries(globals)) {
  previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const originalFetch = globalThis.fetch;
globalThis.fetch = (async () => new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch;

const { createRoot } = await import('react-dom/client');
const composerSubmitHooks = await import('@/components/app-studio/host/composerSubmitHooks');
const { useConnectionRecoveryStore } = await import('@/components/connection/connectionRecovery');
const { clearChatDraft, createChatDraftIdentity, readChatDraft } = await import('@/lib/chatDraftPersistence');
const { I18nProvider, useI18nStore } = await import('@/lib/i18n');
const { CONTEXT_METADATA_KEY } = await import('@/lib/messages/contextParts');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
type AttachedFile = import('@/stores/types/sessionTypes').AttachedFile;
const { useMessageQueueStore } = await import('@/stores/messageQueueStore');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
const sessionActions = await import('@/sync/session-actions');
const inputStore = await import('@/sync/input-store');
const { MAX_SAVED_ATTACHMENT_BYTES, MAX_INLINE_ATTACHMENT_BYTES, useInputStore } = inputStore;
const uiComponents = await import('@/components/ui');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { HostedComposer } = await import('./HostedComposer');
type HostedComposerProps = import('./HostedComposer').HostedComposerProps;

const DIRECTORY = '/workspace/demo-app';
const SESSION_ID = 'sess-hosted-1';

const initialConfig = {
  providersLoaded: useConfigStore.getState().providersLoaded,
  agentsLoaded: useConfigStore.getState().agentsLoaded,
  currentProviderId: useConfigStore.getState().currentProviderId,
  currentModelId: useConfigStore.getState().currentModelId,
  currentAgentName: useConfigStore.getState().currentAgentName,
  currentVariant: useConfigStore.getState().currentVariant,
};

const initialSessionUi = {
  currentSessionId: useSessionUIStore.getState().currentSessionId,
  currentSessionDirectory: useSessionUIStore.getState().currentSessionDirectory,
  newSessionDraft: useSessionUIStore.getState().newSessionDraft,
};

const initialQueueState = {
  followUpBehavior: useMessageQueueStore.getState().followUpBehavior,
  queuedMessages: useMessageQueueStore.getState().queuedMessages,
};

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value');
  descriptor?.set?.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function makeAttachment(id: string, filename: string): AttachedFile {
  return {
    id,
    file: new dom.File(['hello'], filename, { type: 'text/plain' }) as unknown as File,
    dataUrl: 'data:text/plain;base64,aGVsbG8=',
    mimeType: 'text/plain',
    filename,
    size: 5,
    source: 'local',
  };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderComposer(overrides: Partial<HostedComposerProps> = {}): Promise<{
  rerender: (next?: Partial<HostedComposerProps>) => Promise<void>;
  scrollToBottom: ReturnType<typeof spyOn>;
}> {
  if (!container) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  const scrollToBottom = spyOn({ fn: () => {} }, 'fn');
  const base: HostedComposerProps = {
    active: true,
    isMobile: false,
    sessionId: SESSION_ID,
    directory: DIRECTORY,
    sessionIsWorking: false,
    scrollToBottom: scrollToBottom as unknown as () => void,
    ...overrides,
  };
  const render = async (props: HostedComposerProps) => {
    await act(async () => {
      root!.render(
        <I18nProvider>
          <HostedComposer {...props} />
        </I18nProvider>,
      );
    });
    await flush();
  };
  await render(base);
  return {
    rerender: async (next = {}) => {
      await render({ ...base, ...next });
    },
    scrollToBottom,
  };
}

function getComposerRoot(): HTMLElement {
  const el = container?.querySelector<HTMLElement>('[data-studio-composer="true"]');
  if (!el) throw new Error('Expected [data-studio-composer="true"] to exist');
  return el;
}

function getTextarea(): HTMLTextAreaElement {
  const el = container?.querySelector<HTMLTextAreaElement>('textarea[data-chat-input="true"]');
  if (!el) throw new Error('Expected textarea[data-chat-input="true"] to exist');
  return el;
}

function getFooter(): HTMLElement {
  const el = container?.querySelector<HTMLElement>('[data-chat-input-footer="true"]');
  if (!el) throw new Error('Expected [data-chat-input-footer="true"] to exist');
  return el;
}

const t = (key: string): string => {
  const dict = useI18nStore.getState().dictionary as Record<string, string | undefined>;
  return dict[key] ?? key;
};

describe('HostedComposer', () => {
  beforeEach(() => {
    localStorage.clear();
    useConnectionRecoveryStore.setState({ reached: true, actionsUnavailable: false });
    useConfigStore.setState({
      providersLoaded: true,
      agentsLoaded: true,
      currentProviderId: 'openai',
      currentModelId: 'gpt-5',
      currentAgentName: 'build',
      currentVariant: 'medium',
    });
    useSessionUIStore.setState({
      currentSessionId: SESSION_ID,
      currentSessionDirectory: DIRECTORY,
      newSessionDraft: {
        draftId: 0,
        open: false,
        directoryOverride: null,
        parentID: null,
        target: 'project',
      },
    });
    useInputStore.setState({
      pendingInputText: null,
      pendingInputMode: 'replace',
      pendingInputTarget: null,
      pendingPresetSubmit: null,
      pendingDraftSubmit: null,
      pendingSyntheticParts: null,
      pinnedSyntheticParts: new Map(),
      attachedFiles: [],
      attachmentDraftKey: null,
      attachmentDrafts: new Map(),
      composerAddress: null,
    });
    useInlineCommentDraftStore.setState({ drafts: {} });
    useMessageQueueStore.setState({
      followUpBehavior: 'queue',
      queuedMessages: {},
    });
    const identity = createChatDraftIdentity(getRuntimeKey(), DIRECTORY, SESSION_ID);
    if (identity) clearChatDraft(identity);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
    useConfigStore.setState(initialConfig);
    useSessionUIStore.setState(initialSessionUi);
    useMessageQueueStore.setState(initialQueueState);
    useConnectionRecoveryStore.setState({ reached: false, actionsUnavailable: false });
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  });

  test('submits text via sendMessage, calls before/afterAppStudioComposerSubmit, updates data-has-draft, and clears draft', async () => {
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage').mockResolvedValue(undefined);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(true);
    const afterSpy = spyOn(composerSubmitHooks, 'afterAppStudioComposerSubmit').mockImplementation(() => {});

    try {
      const { scrollToBottom } = await renderComposer();
      const card = getComposerRoot();
      expect(card.getAttribute('data-theme-part')).toBe('composer');
      expect(card.getAttribute('data-studio-composer')).toBe('true');
      expect(card.getAttribute('data-has-draft')).toBe('false');

      const textarea = getTextarea();
      await act(async () => {
        setTextareaValue(textarea, 'Add a checkout coupon input');
      });

      expect(card.getAttribute('data-has-draft')).toBe('true');
      const identity = createChatDraftIdentity(getRuntimeKey(), DIRECTORY, SESSION_ID);
      expect(readChatDraft(identity).text).toBe('Add a checkout coupon input');

      const sendButton = getFooter().querySelector<HTMLButtonElement>(
        `button[aria-label="${t('chat.chatInput.actions.sendMessageAria')}"]`,
      );
      expect(sendButton).not.toBeNull();
      expect(sendButton!.disabled).toBe(false);

      await act(async () => {
        sendButton!.click();
      });
      await flush();

      expect(beforeSpy).toHaveBeenCalledTimes(1);
      expect(beforeSpy).toHaveBeenCalledWith({
        primaryText: 'Add a checkout coupon input',
        attachments: [],
      });
      expect(sendSpy).toHaveBeenCalledTimes(1);
      const args = sendSpy.mock.calls[0];
      expect(args[0]).toBe('Add a checkout coupon input');
      expect(args[1]).toBe('openai');
      expect(args[2]).toBe('gpt-5');
      expect(args[3]).toBe('build');
      expect(args[7]).toBe('medium');
      expect(args[8]).toBe('normal');
      expect(args[9]?.sessionId).toBe(SESSION_ID);
      expect(args[9]?.directory).toBe(DIRECTORY);

      expect(afterSpy).toHaveBeenCalledTimes(1);
      expect(afterSpy).toHaveBeenCalledWith(DIRECTORY);
      expect(scrollToBottom).toHaveBeenCalledTimes(1);

      expect(textarea.value).toBe('');
      expect(card.getAttribute('data-has-draft')).toBe('false');
      expect(readChatDraft(identity).text).toBe('');
    } finally {
      sendSpy.mockRestore();
      beforeSpy.mockRestore();
      afterSpy.mockRestore();
    }
  });

  test('Review Focus #1: waits for configCatalogLoaded + provider/model before consuming pendingDraftSubmit exactly once', async () => {
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage').mockResolvedValue(undefined);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(true);
    const afterSpy = spyOn(composerSubmitHooks, 'afterAppStudioComposerSubmit').mockImplementation(() => {});

    try {
      useConfigStore.setState({
        providersLoaded: false,
        agentsLoaded: false,
        currentProviderId: '',
        currentModelId: '',
      });
      useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionDirectory: DIRECTORY,
        newSessionDraft: {
          draftId: 42,
          open: true,
          directoryOverride: DIRECTORY,
          parentID: null,
          target: 'project',
        },
      });
      useInputStore.getState().requestDraftSubmit(42, 'Build invoice export');

      await renderComposer({ sessionId: null, directory: DIRECTORY });
      await flush();

      expect(useInputStore.getState().pendingDraftSubmit).toEqual({
        draftId: 42,
        text: 'Build invoice export',
      });
      expect(sendSpy).toHaveBeenCalledTimes(0);

      // Still missing agentsLoaded and model
      await act(async () => {
        useConfigStore.setState({ providersLoaded: true, currentProviderId: 'openai' });
      });
      await flush();
      expect(useInputStore.getState().pendingDraftSubmit).not.toBeNull();
      expect(sendSpy).toHaveBeenCalledTimes(0);

      // Now catalog + provider/model are all ready
      await act(async () => {
        useConfigStore.setState({ agentsLoaded: true, currentModelId: 'gpt-5' });
      });
      await flush();

      expect(useInputStore.getState().pendingDraftSubmit).toBeNull();
      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy.mock.calls[0][0]).toBe('Build invoice export');
      expect(sendSpy.mock.calls[0][9]?.sessionId).toBeUndefined();
      expect(sendSpy.mock.calls[0][9]?.draftSnapshot?.draftId).toBe(42);

      // Re-rendering does not submit a second time
      await act(async () => {
        useConfigStore.setState({ currentVariant: 'high' });
      });
      await flush();
      expect(sendSpy).toHaveBeenCalledTimes(1);
    } finally {
      sendSpy.mockRestore();
      beforeSpy.mockRestore();
      afterSpy.mockRestore();
    }
  });

  test('Review Focus #2: appends pendingInputText without clobbering existing input and renders/sends plan & code InlineCommentDraft chips preserving full fileLabel for plan source', async () => {
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage').mockResolvedValue(undefined);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(true);
    const afterSpy = spyOn(composerSubmitHooks, 'afterAppStudioComposerSubmit').mockImplementation(() => {});

    try {
      const target = { directory: DIRECTORY, sessionKey: SESSION_ID };
      useInlineCommentDraftStore.getState().addDraft(target, {
        source: 'plan',
        fileLabel: 'docs/plans/v2/checkout-plan.md',
        startLine: 10,
        endLine: 14,
        code: 'Step 2: apply discount',
        language: 'markdown',
        text: 'Clarify stacking rule',
      });
      useInlineCommentDraftStore.getState().addDraft(target, {
        source: 'file',
        fileLabel: 'src/components/CartSummary.tsx',
        startLine: 4,
        endLine: 6,
        code: 'return total;',
        language: 'tsx',
        text: 'Format as currency',
      });

      await renderComposer();
      const textarea = getTextarea();

      await act(async () => {
        setTextareaValue(textarea, 'Existing draft line');
      });
      await act(async () => {
        useInputStore.getState().setPendingInputText('Appended from preview click', 'replace');
      });
      await flush();

      expect(useInputStore.getState().pendingInputText).toBeNull();
      expect(textarea.value).toContain('Existing draft line');
      expect(textarea.value).toContain('Appended from preview click');
      expect(document.activeElement).toBe(textarea);

      const chipText = getComposerRoot().textContent ?? '';
      expect(chipText).toContain('docs/plans/v2/checkout-plan.md');
      expect(chipText).toContain('CartSummary.tsx');
      expect(chipText).not.toContain('src/components/CartSummary.tsx');

      const sendButton = getFooter().querySelector<HTMLButtonElement>(
        `button[aria-label="${t('chat.chatInput.actions.sendMessageAria')}"]`,
      );
      await act(async () => {
        sendButton!.click();
      });
      await flush();

      expect(sendSpy).toHaveBeenCalledTimes(1);
      const additionalParts = sendSpy.mock.calls[0][6] ?? [];
      expect(additionalParts).toHaveLength(2);
      const planPart = additionalParts.find(
        (part) => (part.metadata?.[CONTEXT_METADATA_KEY] as { source?: string } | undefined)?.source === 'plan',
      );
      expect(planPart).toBeDefined();
      const planPayload = planPart!.metadata![CONTEXT_METADATA_KEY] as { fileLabel: string; source: string };
      expect(planPayload.fileLabel).toBe('docs/plans/v2/checkout-plan.md');
      expect(planPart!.text).toContain('docs/plans/v2/checkout-plan.md');
      expect(useInlineCommentDraftStore.getState().getDrafts(target)).toHaveLength(0);
    } finally {
      sendSpy.mockRestore();
      beforeSpy.mockRestore();
      afterSpy.mockRestore();
    }
  });

  test('Review Focus #3a: ignores Enter during IME composition (isComposing or keyCode 229) and inserts newline on Shift+Enter', async () => {
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage').mockResolvedValue(undefined);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(true);

    try {
      await renderComposer();
      const textarea = getTextarea();

      await act(async () => {
        setTextareaValue(textarea, '你好世界');
      });

      const composingEvent = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(composingEvent, 'isComposing', { value: true });
      await act(async () => {
        textarea.dispatchEvent(composingEvent);
      });
      expect(composingEvent.defaultPrevented).toBe(false);
      expect(sendSpy).toHaveBeenCalledTimes(0);

      const keyCode229Event = new KeyboardEvent('keydown', {
        key: 'Enter',
        keyCode: 229,
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        textarea.dispatchEvent(keyCode229Event);
      });
      expect(keyCode229Event.defaultPrevented).toBe(false);
      expect(sendSpy).toHaveBeenCalledTimes(0);

      const shiftEnterEvent = new KeyboardEvent('keydown', {
        key: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        textarea.dispatchEvent(shiftEnterEvent);
      });
      expect(shiftEnterEvent.defaultPrevented).toBe(false);
      expect(sendSpy).toHaveBeenCalledTimes(0);

      // Plain Enter outside IME submits
      const submitEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      });
      await act(async () => {
        textarea.dispatchEvent(submitEnter);
      });
      await flush();
      expect(submitEnter.defaultPrevented).toBe(true);
      expect(sendSpy).toHaveBeenCalledTimes(1);
    } finally {
      sendSpy.mockRestore();
      beforeSpy.mockRestore();
    }
  });

  test('Review Focus #3b: restores draft text, attachments, and inline comment drafts verbatim when beforeAppStudioComposerSubmit returns false', async () => {
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage').mockResolvedValue(undefined);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(false);
    const afterSpy = spyOn(composerSubmitHooks, 'afterAppStudioComposerSubmit').mockImplementation(() => {});

    try {
      const target = { directory: DIRECTORY, sessionKey: SESSION_ID };
      const identity = createChatDraftIdentity(getRuntimeKey(), DIRECTORY, SESSION_ID);
      const attachment = makeAttachment('att-1', 'schema.sql');

      useInlineCommentDraftStore.getState().addDraft(target, {
        source: 'file',
        fileLabel: 'db/schema.sql',
        startLine: 1,
        endLine: 3,
        code: 'CREATE TABLE orders (id INT);',
        language: 'sql',
        text: 'Add index on user_id',
      });

      await renderComposer();
      await act(async () => {
        useInputStore.getState().setAttachedFiles([attachment], identity);
      });
      const textarea = getTextarea();
      await act(async () => {
        setTextareaValue(textarea, 'Modify db/schema.sql');
      });

      const sendButton = getFooter().querySelector<HTMLButtonElement>(
        `button[aria-label="${t('chat.chatInput.actions.sendMessageAria')}"]`,
      );
      await act(async () => {
        sendButton!.click();
      });
      await flush();

      expect(beforeSpy).toHaveBeenCalledTimes(1);
      expect(sendSpy).toHaveBeenCalledTimes(0);
      expect(afterSpy).toHaveBeenCalledTimes(0);

      expect(textarea.value).toBe('Modify db/schema.sql');
      expect(readChatDraft(identity).text).toBe('Modify db/schema.sql');
      expect(useInputStore.getState().getAttachedFiles(identity).map((f) => f.filename)).toEqual(['schema.sql']);
      const drafts = useInlineCommentDraftStore.getState().getDrafts(target);
      expect(drafts).toHaveLength(1);
      expect(drafts[0].text).toBe('Add index on user_id');
      expect(drafts[0].fileLabel).toBe('db/schema.sql');
    } finally {
      sendSpy.mockRestore();
      beforeSpy.mockRestore();
      afterSpy.mockRestore();
    }
  });

  test('Review Focus #4a: enqueues follow-up in useMessageQueueStore when sessionIsWorking is true and calls abortCurrentOperation on Stop click', async () => {
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage').mockResolvedValue(undefined);
    const queueSpy = spyOn(useMessageQueueStore.getState(), 'addToQueue').mockResolvedValue(undefined);
    const abortSpy = spyOn(sessionActions, 'abortCurrentOperation').mockResolvedValue(undefined);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(true);

    try {
      await renderComposer({ sessionIsWorking: true });
      const footer = getFooter();

      const stopOnlyBtn = footer.querySelector<HTMLButtonElement>(
        `button[aria-label="${t('chat.chatInput.actions.stopGeneratingAria')}"]`,
      );
      expect(stopOnlyBtn).not.toBeNull();
      expect(
        footer.querySelector(`button[aria-label="${t('chat.chatInput.actions.sendMessageAria')}"]`),
      ).toBeNull();

      await act(async () => {
        stopOnlyBtn!.click();
      });
      await flush();
      expect(abortSpy).toHaveBeenCalledTimes(1);
      expect(abortSpy).toHaveBeenCalledWith(SESSION_ID);

      // Typing shows Queue button alongside Stop button
      const textarea = getTextarea();
      await act(async () => {
        setTextareaValue(textarea, 'Also add unit tests');
      });

      const queueBtn = footer.querySelector<HTMLButtonElement>(
        `button[aria-label="${t('chat.chatInput.actions.queueMessageAria')}"]`,
      );
      expect(queueBtn).not.toBeNull();
      await act(async () => {
        queueBtn!.click();
      });
      await flush();

      expect(queueSpy).toHaveBeenCalledTimes(1);
      expect(queueSpy.mock.calls[0][0]).toEqual({
        runtimeKey: getRuntimeKey(),
        directory: DIRECTORY,
        sessionId: SESSION_ID,
      });
      expect(queueSpy.mock.calls[0][1].content).toBe('Also add unit tests');
      expect(queueSpy.mock.calls[0][1].sendConfig).toEqual({
        providerID: 'openai',
        modelID: 'gpt-5',
        agent: 'build',
        variant: 'medium',
      });
      expect(sendSpy).toHaveBeenCalledTimes(0);
      expect(textarea.value).toBe('');
    } finally {
      sendSpy.mockRestore();
      queueSpy.mockRestore();
      abortSpy.mockRestore();
      beforeSpy.mockRestore();
    }
  });

  test('Review Focus #4b: blocks send and external draft submit when offline (useChatActionUnavailable === true)', async () => {
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage').mockResolvedValue(undefined);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(true);

    try {
      useConnectionRecoveryStore.setState({ reached: false, actionsUnavailable: true });
      useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionDirectory: DIRECTORY,
        newSessionDraft: {
          draftId: 77,
          open: true,
          directoryOverride: DIRECTORY,
          parentID: null,
          target: 'project',
        },
      });
      useInputStore.getState().requestDraftSubmit(77, 'Queued while offline');

      await renderComposer({ sessionId: null, directory: DIRECTORY });
      await flush();

      expect(useInputStore.getState().pendingDraftSubmit).toEqual({
        draftId: 77,
        text: 'Queued while offline',
      });
      expect(sendSpy).toHaveBeenCalledTimes(0);

      const textarea = getTextarea();
      await act(async () => {
        setTextareaValue(textarea, 'Offline message');
      });

      const sendBtn = getFooter().querySelector<HTMLButtonElement>(
        `button[aria-label="${t('connection.unavailable.reconnectToSend')}"]`,
      );
      expect(sendBtn).not.toBeNull();
      expect(sendBtn!.disabled).toBe(true);

      await act(async () => {
        textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      });
      await flush();

      expect(beforeSpy).toHaveBeenCalledTimes(0);
      expect(sendSpy).toHaveBeenCalledTimes(0);
      expect(textarea.value).toBe('Offline message');
    } finally {
      sendSpy.mockRestore();
      beforeSpy.mockRestore();
    }
  });

  test('Review Focus #4c: renders unified native textarea on desktop and mobile with local file attach only — zero model/effort/agent, permission, goal, dictation, or PR/Jira controls', async () => {
    for (const isMobile of [false, true]) {
      const { rerender } = await renderComposer({ isMobile });
      void rerender;

      const card = getComposerRoot();
      expect(card.getAttribute('data-theme-part')).toBe('composer');
      expect(card.getAttribute('data-studio-composer')).toBe('true');

      const textarea = getTextarea();
      expect(textarea.tagName).toBe('TEXTAREA');
      expect(container!.querySelector('.cm-editor')).toBeNull();
      expect(container!.querySelector('[data-mobile-pill-composer]')).toBeNull();

      const fileInput = container!.querySelector<HTMLInputElement>('input[type="file"]');
      expect(fileInput).not.toBeNull();

      const footer = getFooter();
      const buttons = Array.from(footer.querySelectorAll('button'));
      const ariaLabels = buttons.map((b) => b.getAttribute('aria-label') ?? '');
      expect(ariaLabels).toEqual([
        t('chat.chatInput.actions.attachFiles'),
        t('chat.chatInput.actions.sendMessageAria'),
      ]);

      const forbiddenPattern = /model|agent|effort|permission|goal|dictat|mic|github|gitlab|jira|linear|pr\b/i;
      for (const label of ariaLabels) {
        expect(forbiddenPattern.test(label)).toBe(false);
      }

      // Blur on mobile must NOT unmount or morph the textarea
      if (isMobile) {
        await act(async () => {
          textarea.focus();
          textarea.blur();
        });
        expect(getTextarea()).toBe(textarea);
      }
    }
  });

  test('hides project suggestions once user types text or sessionIsWorking becomes true, and uses studio.start.changePrompt placeholder on empty new-session draft', async () => {
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: DIRECTORY,
      newSessionDraft: {
        draftId: 5,
        open: true,
        directoryOverride: DIRECTORY,
        parentID: null,
        target: 'project',
      },
    });

    const suggestions = <div data-testid="studio-suggestions">Try adding search</div>;
    const { rerender } = await renderComposer({
      sessionId: null,
      directory: DIRECTORY,
      sessionIsWorking: false,
      suggestions,
    });

    const textarea = getTextarea();
    expect(textarea.getAttribute('placeholder')).toBe(t('studio.start.changePrompt'));
    expect(container!.querySelector('[data-testid="studio-suggestions"]')).not.toBeNull();

    await act(async () => {
      setTextareaValue(textarea, 'a');
    });
    expect(container!.querySelector('[data-testid="studio-suggestions"]')).toBeNull();

    await act(async () => {
      setTextareaValue(textarea, '');
    });
    expect(container!.querySelector('[data-testid="studio-suggestions"]')).not.toBeNull();

    await rerender({ sessionIsWorking: true });
    expect(container!.querySelector('[data-testid="studio-suggestions"]')).toBeNull();
  });

  test('does not overwrite active session textarea when a failed send restores a previous session snapshot', async () => {
    let rejectFirstSend!: (error: Error) => void;
    const sendPromise = new Promise<void>((_resolve, reject) => {
      rejectFirstSend = reject;
    });
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage');
    sendSpy.mockReturnValue(sendPromise);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(true);
    const toastErrorSpy = spyOn(uiComponents.toast, 'error').mockImplementation(() => '');

    const secondSessionId = 'sess-hosted-2';
    const firstIdentity = createChatDraftIdentity(getRuntimeKey(), DIRECTORY, SESSION_ID);
    const secondIdentity = createChatDraftIdentity(getRuntimeKey(), DIRECTORY, secondSessionId);
    if (secondIdentity) clearChatDraft(secondIdentity);

    try {
      const { rerender } = await renderComposer({ sessionId: SESSION_ID, directory: DIRECTORY });
      const textarea = getTextarea();

      await act(async () => {
        setTextareaValue(textarea, 'Original failed prompt');
      });

      const sendButton = getFooter().querySelector<HTMLButtonElement>(
        `button[aria-label="${t('chat.chatInput.actions.sendMessageAria')}"]`,
      );
      await act(async () => {
        sendButton!.click();
      });
      await flush();
      expect(sendSpy).toHaveBeenCalledTimes(1);

      // Switch to a second session before the first send rejects
      await rerender({ sessionId: secondSessionId, directory: DIRECTORY });
      await act(async () => {
        setTextareaValue(textarea, 'Second session draft');
      });
      expect(textarea.value).toBe('Second session draft');

      // Now reject the first session's send
      await act(async () => {
        rejectFirstSend(new Error('network failure'));
      });
      await flush();

      expect(textarea.value).toBe('Second session draft');
      expect(readChatDraft(secondIdentity).text).toBe('Second session draft');
      expect(readChatDraft(firstIdentity).text).toBe('Original failed prompt');
    } finally {
      if (secondIdentity) clearChatDraft(secondIdentity);
      sendSpy.mockRestore();
      beforeSpy.mockRestore();
      toastErrorSpy.mockRestore();
    }
  });

  test('rejects oversize local attachments without calling prepareLocalAttachments', async () => {
    const prepareSpy = spyOn(inputStore, 'prepareLocalAttachments');
    const toastErrorSpy = spyOn(uiComponents.toast, 'error').mockImplementation(() => '');
    const identity = createChatDraftIdentity(getRuntimeKey(), DIRECTORY, SESSION_ID);

    try {
      await renderComposer();
      const fileInput = container!.querySelector<HTMLInputElement>('input[type="file"]');
      expect(fileInput).not.toBeNull();

      const overInline = new File(['x'], 'large-video.mp4', { type: 'video/mp4' });
      Object.defineProperty(overInline, 'size', { value: MAX_INLINE_ATTACHMENT_BYTES + 1 });

      const overMax = new File(['y'], 'huge-archive.zip', { type: 'application/zip' });
      Object.defineProperty(overMax, 'size', { value: MAX_SAVED_ATTACHMENT_BYTES + 1 });

      Object.defineProperty(fileInput!, 'files', {
        configurable: true,
        value: [overInline, overMax],
      });
      await act(async () => {
        fileInput!.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await flush();

      expect(prepareSpy).toHaveBeenCalledTimes(0);
      expect(useInputStore.getState().getAttachedFiles(identity)).toHaveLength(0);
      expect(toastErrorSpy).toHaveBeenCalledTimes(2);
      expect(toastErrorSpy.mock.calls[0]?.[0]).toBe(
        t('chat.fileAttachment.toast.overSendLimit')
          .replace('{name}', 'large-video.mp4')
          .replace('{size}', '10.0 MB'),
      );
      expect(toastErrorSpy.mock.calls[1]?.[0]).toBe(
        t('chat.fileAttachment.toast.overSendLimit')
          .replace('{name}', 'huge-archive.zip')
          .replace('{size}', '10.0 MB'),
      );
    } finally {
      prepareSpy.mockRestore();
      toastErrorSpy.mockRestore();
    }
  });

  test('preserves pendingDraftSubmit and pendingPresetSubmit in textarea when a submit is already in flight (and when offline for preset)', async () => {
    let resolveInFlightSend!: () => void;
    const inFlightPromise = new Promise<void>((resolve) => {
      resolveInFlightSend = resolve;
    });
    const sendSpy = spyOn(useSessionUIStore.getState(), 'sendMessage').mockReturnValue(inFlightPromise);
    const beforeSpy = spyOn(composerSubmitHooks, 'beforeAppStudioComposerSubmit').mockResolvedValue(true);
    const afterSpy = spyOn(composerSubmitHooks, 'afterAppStudioComposerSubmit').mockImplementation(() => {});

    const draftId = 91;
    const draftIdentity = createChatDraftIdentity(getRuntimeKey(), DIRECTORY, `draft:${draftId}`);
    if (draftIdentity) clearChatDraft(draftIdentity);

    try {
      useSessionUIStore.setState({
        currentSessionId: null,
        currentSessionDirectory: DIRECTORY,
        newSessionDraft: {
          draftId,
          open: true,
          directoryOverride: DIRECTORY,
          parentID: null,
          target: 'project',
        },
      });

      await renderComposer({ sessionId: null, directory: DIRECTORY });
      const textarea = getTextarea();

      await act(async () => {
        setTextareaValue(textarea, 'Initial prompt in flight');
      });

      const sendButton = getFooter().querySelector<HTMLButtonElement>(
        `button[aria-label="${t('chat.chatInput.actions.sendMessageAria')}"]`,
      );
      await act(async () => {
        sendButton!.click();
      });
      await flush();

      expect(sendSpy).toHaveBeenCalledTimes(1);
      expect(textarea.value).toBe('');

      // 1. pendingDraftSubmit arrives while sendMessage is still in flight
      await act(async () => {
        useInputStore.getState().requestDraftSubmit(draftId, 'External draft prompt');
      });
      await flush();

      expect(useInputStore.getState().pendingDraftSubmit).toBeNull();
      expect(textarea.value).toBe('External draft prompt');
      expect(readChatDraft(draftIdentity).text).toBe('External draft prompt');
      expect(document.activeElement).toBe(textarea);
      expect(sendSpy).toHaveBeenCalledTimes(1);

      // 2. pendingPresetSubmit arrives while sendMessage is still in flight
      await act(async () => {
        useInputStore.getState().requestPresetSubmit('/review', 'command');
      });
      await flush();

      expect(useInputStore.getState().pendingPresetSubmit).toBeNull();
      expect(textarea.value).toBe('External draft prompt\n\n/review');
      expect(readChatDraft(draftIdentity).text).toBe('External draft prompt\n\n/review');
      expect(document.activeElement).toBe(textarea);
      expect(sendSpy).toHaveBeenCalledTimes(1);

      // Resolving the in-flight send must not clobber the preserved prompts
      await act(async () => {
        resolveInFlightSend();
      });
      await flush();
      expect(textarea.value).toBe('External draft prompt\n\n/review');

      // 3. pendingPresetSubmit arriving while offline preserves into empty textarea without dropping
      await act(async () => {
        setTextareaValue(textarea, '');
        useConnectionRecoveryStore.setState({ reached: false, actionsUnavailable: true });
      });
      await act(async () => {
        useInputStore.getState().requestPresetSubmit('/fix', 'command');
      });
      await flush();

      expect(useInputStore.getState().pendingPresetSubmit).toBeNull();
      expect(textarea.value).toBe('/fix');
      expect(document.activeElement).toBe(textarea);
      expect(sendSpy).toHaveBeenCalledTimes(1);
    } finally {
      if (draftIdentity) clearChatDraft(draftIdentity);
      sendSpy.mockRestore();
      beforeSpy.mockRestore();
      afterSpy.mockRestore();
    }
  });
});
