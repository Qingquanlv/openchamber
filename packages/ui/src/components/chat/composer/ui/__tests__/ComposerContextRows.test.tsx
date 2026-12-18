import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { I18nProvider } from '@/lib/i18n';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import { SyncProvider } from '@/sync/sync-context';

const rendererWindow = new Window();
const rendererGlobals = ['window', 'document'] as const;
const previousRendererGlobals = rendererGlobals.map(
  (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
);
Object.defineProperty(globalThis, 'window', {
  value: rendererWindow,
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, 'document', {
  value: rendererWindow.document,
  configurable: true,
  writable: true,
});
const { createRoot } = await import('react-dom/client');
for (const [name, descriptor] of previousRendererGlobals) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else Reflect.deleteProperty(globalThis, name);
}
rendererWindow.close();

const { ComposerContextRows } = await import('../ComposerContextRows');
const { default: UserContextPart } = await import('../../../message/parts/UserContextPart');

const DOM_GLOBAL_NAMES = [
  'window',
  'document',
  'navigator',
  'Node',
  'Element',
  'HTMLElement',
  'Event',
  'CustomEvent',
  'ResizeObserver',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'IS_REACT_ACT_ENVIRONMENT',
] as const;

describe('plan context fileLabel preservation', () => {
  const target = { directory: '/workspace/shop-app', sessionKey: 'plan-label-test' };
  let happyWindow: Window;
  let restoreGlobals: () => void;
  let host: HTMLElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    happyWindow = new Window({ url: 'http://localhost' });
    const previous = DOM_GLOBAL_NAMES.map(
      (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
    );
    const values = {
      window: happyWindow,
      document: happyWindow.document,
      navigator: happyWindow.navigator,
      Node: happyWindow.Node,
      Element: happyWindow.Element,
      HTMLElement: happyWindow.HTMLElement,
      Event: happyWindow.Event,
      CustomEvent: happyWindow.CustomEvent,
      ResizeObserver: happyWindow.ResizeObserver,
      getComputedStyle: happyWindow.getComputedStyle.bind(happyWindow),
      requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow),
      cancelAnimationFrame: happyWindow.cancelAnimationFrame.bind(happyWindow),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const name of DOM_GLOBAL_NAMES) {
      Object.defineProperty(globalThis, name, {
        value: values[name],
        configurable: true,
        writable: true,
      });
    }
    restoreGlobals = () => {
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    };
    useInlineCommentDraftStore.getState().clearDrafts(target);
    useInputStore.getState().clearAttachedFiles();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useInlineCommentDraftStore.getState().clearDrafts(target);
    useInputStore.getState().clearAttachedFiles();
    restoreGlobals();
    void happyWindow.happyDOM.close();
  });

  test('ComposerContextRows preserves slashes in source === "plan" labels while using basename for code files', async () => {
    const store = useInlineCommentDraftStore.getState();
    store.addDraft(target, {
      source: 'plan',
      fileLabel: 'API · POST /api/v1/coupons/apply',
      startLine: 1,
      endLine: 1,
      language: 'yaml',
      code: 'method: POST\npath: /api/v1/coupons/apply',
      text: '',
    });
    store.addDraft(target, {
      source: 'plan',
      fileLabel: '外部 HTTP · POST https://api.stripe.com/v1/charges',
      startLine: 42,
      endLine: 42,
      language: 'python',
      code: 'url_pattern: https://api.stripe.com/v1/charges',
      text: '',
    });
    store.addDraft(target, {
      source: 'plan',
      fileLabel: '对象存储 · s3://invoices/{year}/{order_id}.pdf',
      startLine: 33,
      endLine: 33,
      language: 'python',
      code: 'target: s3://invoices/{year}/{order_id}.pdf',
      text: '',
    });
    store.addDraft(target, {
      source: 'file',
      fileLabel: 'backend/app/services/payment.py',
      startLine: 42,
      endLine: 42,
      language: 'python',
      code: 'return await client.post("/v1/charges")',
      text: '',
    });

    await act(async () => {
      root.render(
        <I18nProvider>
          <ComposerContextRows
            draftTarget={target}
            isMobile={false}
            onOpenAttachment={() => {}}
            surfaceActive
          />
        </I18nProvider>,
      );
    });

    const text = host.textContent ?? '';
    expect(text).toContain('API · POST /api/v1/coupons/apply:1');
    expect(text).toContain('外部 HTTP · POST https://api.stripe.com/v1/charges:42');
    expect(text).toContain('对象存储 · s3://invoices/{year}/{order_id}.pdf:33');
    expect(text).toContain('payment.py:42');
    expect(text).not.toContain('backend/app/services/payment.py:42');
  });

  test('UserContextPart preserves slashes in source === "plan" labels while using basename for code files', async () => {
    const sdk = OpenCode.make({
      baseUrl: 'http://context.test',
      fetch: () => new Promise<Response>(() => undefined),
    });

    await act(async () => {
      root.render(
        <SyncProvider sdk={sdk} directory={target.directory}>
          <I18nProvider>
            <div data-plan-card="true">
              <UserContextPart
                payload={{
                  kind: 'code-comment',
                  source: 'plan',
                  fileLabel: '外部 HTTP · POST https://api.stripe.com/v1/charges',
                  startLine: 42,
                  endLine: 42,
                  language: 'python',
                  code: 'url_pattern: https://api.stripe.com/v1/charges',
                  text: '',
                }}
                attachmentFilenames={[]}
              />
            </div>
            <div data-file-card="true">
              <UserContextPart
                payload={{
                  kind: 'code-comment',
                  source: 'file',
                  fileLabel: 'backend/app/services/payment.py',
                  startLine: 42,
                  endLine: 42,
                  language: 'python',
                  code: 'return await client.post("/v1/charges")',
                  text: '',
                }}
                attachmentFilenames={[]}
              />
            </div>
          </I18nProvider>
        </SyncProvider>,
      );
    });

    const planText = host.querySelector('[data-plan-card="true"]')?.textContent ?? '';
    expect(planText).toContain('外部 HTTP · POST https://api.stripe.com/v1/charges');
    expect(/^\s*charges:42/.test(planText)).toBe(false);

    const fileText = host.querySelector('[data-file-card="true"]')?.textContent ?? '';
    expect(fileText).toContain('payment.py');
    expect(fileText).not.toContain('backend/app/services/payment.py');
  });
});
