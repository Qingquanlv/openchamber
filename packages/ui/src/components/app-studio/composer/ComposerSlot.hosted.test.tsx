import { afterAll, afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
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
  customElements: dom.customElements,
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

let chatInputMounts = 0;

mock.module('@/components/chat/ChatInput', () => ({
  ChatInput: () => {
    React.useEffect(() => {
      chatInputMounts += 1;
      return () => {
        chatInputMounts -= 1;
      };
    }, []);
    return <div data-upstream-chat-input="true" />;
  },
}));

const { createRoot } = await import('react-dom/client');
const { ChatColumnActionsContext } = await import('@/components/chat/chatColumnSession');
const { focusChatInput } = await import('@/components/chat/composer/editor/dom');
const { ComposerSlot } = await import('@/components/chat/column/ComposerSlot');
const { I18nProvider } = await import('@/lib/i18n');
const { useBtwStore } = await import('@/stores/useBtwStore');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { useSessionUIStore } = await import('@/sync/session-ui-store');

const DIRECTORY = '/workspace/demo-app';
const SESSION_ID = 'sess-slot-1';

type SlotProps = React.ComponentProps<typeof ComposerSlot>;

let container: HTMLDivElement | null = null;
let root: Root | null = null;
let childStores = new ChildStoreManager();
const syncRuntime = {
  get childStores() { return childStores; },
  messageLoader: {} as never,
  runtimeKey: 'test-runtime',
  sdk: {} as never,
  currentDirectory: {
    get: () => DIRECTORY,
    subscribe: () => () => {},
  },
};

function createSlotProps(overrides: Partial<SlotProps> = {}): SlotProps {
  return {
    attachComposerSlot: () => {},
    floatingComposer: false,
    isDesktopExpandedInput: false,
    draftLayoutVisible: false,
    useCompactDraftLayout: false,
    draftPresentationExiting: false,
    showRiders: false,
    showScrollToBottom: false,
    sessionIsWorking: false,
    onResumeToLatest: () => {},
    userOwnsScroll: false,
    onStatusOverlayNode: () => {},
    promptReadOnly: false,
    messageSelectionActive: false,
    currentSessionId: SESSION_ID,
    directory: DIRECTORY,
    isMobile: false,
    spaceArchiveName: null,
    hideReturnToParent: false,
    sessionStatusType: 'idle',
    active: true,
    onScreen: true,
    scrollToBottomOnSend: () => {},
    ...overrides,
  };
}

async function renderSlot(options: {
  url?: string;
  pinned?: boolean;
  props?: Partial<SlotProps>;
} = {}): Promise<void> {
  const { url = 'https://local.test/', pinned = false, props = {} } = options;
  dom.happyDOM.setURL(url);
  if (!container) {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }
  await act(async () => {
    root?.render(
      <SyncRuntimeContext.Provider value={syncRuntime}>
        <I18nProvider>
          <ChatColumnActionsContext.Provider
            value={{
              pinned,
              openSession: () => {},
              openTimelineDialog: () => {},
              focusInput: focusChatInput,
            }}
          >
            <ComposerSlot {...createSlotProps(props)} />
          </ChatColumnActionsContext.Provider>
        </I18nProvider>
      </SyncRuntimeContext.Provider>,
    );
  });
}

describe('ComposerSlot hosted studio seam', () => {
  beforeEach(() => {
    chatInputMounts = 0;
    childStores = new ChildStoreManager();
    useBtwStore.setState({ byParent: {} });
    dom.happyDOM.setURL('https://local.test/');
    useSessionUIStore.setState({
      currentSessionId: SESSION_ID,
      currentSessionDirectory: DIRECTORY,
      newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: false },
    });
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
    dom.happyDOM.setURL('https://local.test/');
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
    for (const [key, descriptor] of previous.entries()) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
    dom.close();
  });

  test('renders HostedComposer without upstream ChatInput when hosted studio and not pinned', async () => {
    await renderSlot({
      url: 'https://aba1-studio.localhost/',
      pinned: false,
      props: {
        composerSuggestions: <button type="button" data-project-suggestion="true">Plan next</button>,
      },
    });

    expect(container?.querySelector('[data-studio-composer="true"]')).not.toBeNull();
    expect(container?.querySelector('textarea[data-chat-input="true"]')).not.toBeNull();
    expect(container?.querySelector('[data-upstream-chat-input="true"]')).toBeNull();
    expect(container?.querySelector('[data-project-suggestion="true"]')).not.toBeNull();
    expect(chatInputMounts).toBe(0);
  });

  test('focusChatInput focuses HostedComposer textarea while active and clears forwarder when inactive or unmounted', async () => {
    await renderSlot({
      url: 'https://aba1-studio.localhost/',
      pinned: false,
      props: { active: true },
    });

    const textarea = container?.querySelector<HTMLTextAreaElement>('textarea[data-chat-input="true"]');
    expect(textarea).not.toBeNull();

    const outsideButton = document.createElement('button');
    document.body.appendChild(outsideButton);
    outsideButton.focus();
    expect(document.activeElement).toBe(outsideButton);

    focusChatInput();
    expect(document.activeElement).toBe(textarea);

    await renderSlot({
      url: 'https://aba1-studio.localhost/',
      pinned: false,
      props: { active: false },
    });

    outsideButton.focus();
    focusChatInput();
    expect(document.activeElement).toBe(outsideButton);

    await renderSlot({
      url: 'https://aba1-studio.localhost/',
      pinned: false,
      props: { active: true },
    });
    const remountedTextarea = container?.querySelector<HTMLTextAreaElement>('textarea[data-chat-input="true"]');
    focusChatInput();
    expect(document.activeElement).toBe(remountedTextarea);

    await act(async () => {
      root?.unmount();
    });
    root = null;
    outsideButton.focus();
    focusChatInput();
    expect(document.activeElement).toBe(outsideButton);
    outsideButton.remove();
  });

  test('suppresses composerSuggestions when a descendant subagent has a pending permission or form, or when btw is open', async () => {
    const childSessionId = 'ses_child_subagent';
    const store = childStores.ensureChild(DIRECTORY, { bootstrap: false });
    store.setState({
      session: [
        {
          id: SESSION_ID,
          directory: DIRECTORY,
          title: 'Parent session',
          time: { created: 1, updated: 1 },
        } as never,
        {
          id: childSessionId,
          parentID: SESSION_ID,
          directory: DIRECTORY,
          title: 'Subagent',
          time: { created: 2, updated: 2 },
        } as never,
      ],
      permission: {},
      form: {},
    });

    const suggestions = <button type="button" data-project-suggestion="true">Plan next</button>;
    await renderSlot({
      url: 'https://aba1-studio.localhost/',
      pinned: false,
      props: { sessionIsWorking: false, composerSuggestions: suggestions },
    });
    expect(container?.querySelector('[data-project-suggestion="true"]')).not.toBeNull();

    await act(async () => {
      store.setState({
        permission: {
          [childSessionId]: [
            {
              id: 'perm_child_1',
              sessionID: childSessionId,
              action: 'bash',
              resources: [],
              save: [],
              message: 'Allow command?',
            } as never,
          ],
        },
      });
    });
    expect(container?.querySelector('[data-project-suggestion="true"]')).toBeNull();

    await act(async () => {
      store.setState({ permission: {} });
    });
    expect(container?.querySelector('[data-project-suggestion="true"]')).not.toBeNull();

    await act(async () => {
      store.setState({
        form: {
          [childSessionId]: [
            {
              id: 'form_child_1',
              sessionID: childSessionId,
              title: 'Subagent question',
              fields: [],
            } as never,
          ],
        },
      });
    });
    expect(container?.querySelector('[data-project-suggestion="true"]')).toBeNull();

    await act(async () => {
      store.setState({ form: {} });
    });
    expect(container?.querySelector('[data-project-suggestion="true"]')).not.toBeNull();

    await act(async () => {
      useBtwStore.setState({
        byParent: {
          [SESSION_ID]: { status: 'open' } as never,
        },
      });
    });
    expect(container?.querySelector('[data-project-suggestion="true"]')).toBeNull();
  });

  test('renders upstream ChatInput without HostedComposer when not hosted studio', async () => {
    await renderSlot({
      url: 'https://local.test/',
      pinned: false,
    });

    expect(container?.querySelector('[data-studio-composer="true"]')).toBeNull();
    expect(container?.querySelector('[data-upstream-chat-input="true"]')).not.toBeNull();
    expect(chatInputMounts).toBe(1);
  });

  test('renders upstream ChatInput without HostedComposer when hosted studio session is pinned', async () => {
    await renderSlot({
      url: 'https://aba1-studio.localhost/',
      pinned: true,
    });

    expect(container?.querySelector('[data-studio-composer="true"]')).toBeNull();
    expect(container?.querySelector('[data-upstream-chat-input="true"]')).not.toBeNull();
    expect(chatInputMounts).toBe(1);
  });
});
