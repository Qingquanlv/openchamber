import { postMessageToPreviewFrame, resolvePreviewPeerOrigin } from '@/hooks/useAppStudioPreviewBridge';
import { afterDelay } from '@/lib/timing/afterDelay';
import type { extractStorageAuthEntries } from '@/stores/useAppStudioStageStore';

let nextAuthRequestSeq = 0;

export function applyPreviewIdentity(
  frame: HTMLIFrameElement,
  entries: ReturnType<typeof extractStorageAuthEntries>,
) {
  return new Promise<boolean>((resolve) => {
    if (entries.length === 0) {
      resolve(false);
      return;
    }
    const requestId = `auth-${++nextAuthRequestSeq}`;
    const expectedOrigin = resolvePreviewPeerOrigin();
    const ackedKeys = new Set<string>();
    let failedAck = false;

    const finish = (ok: boolean) => {
      cancelTimeout();
      frame.removeEventListener('load', onLoad);
      window.removeEventListener('message', onMessage);
      resolve(ok);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== expectedOrigin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      const record = data as Record<string, unknown>;
      if (record.source !== 'oc-app-preview' || record.type !== 'auth-token-applied') return;
      const payload = record.payload;
      if (!payload || typeof payload !== 'object') return;
      const detail = payload as Record<string, unknown>;
      if (detail.requestId !== requestId || typeof detail.storageKey !== 'string') return;
      if (detail.ok === true) {
        ackedKeys.add(detail.storageKey);
      } else {
        failedAck = true;
      }
    };

    const onLoad = () => {
      try {
        const storage = frame.contentWindow?.localStorage;
        if (storage) {
          finish(entries.every(({ name, value }) => (storage.getItem(name) ?? '') === value));
          return;
        }
      } catch {
        // Hosted cross-origin previews block direct localStorage inspection;
        // accept only when the injected bridge acknowledged every key write.
      }
      finish(!failedAck && entries.every(({ name }) => ackedKeys.has(name)));
    };

    const cancelTimeout = afterDelay(10000, () => finish(false));
    window.addEventListener('message', onMessage);
    frame.addEventListener('load', onLoad);
    const sent = entries.every((entry, index) =>
      postMessageToPreviewFrame(frame, {
        source: 'oc-app-preview-host',
        type: 'apply-auth-token',
        payload: {
          requestId,
          token: entry.value,
          storageKey: entry.name,
          reload: index === entries.length - 1,
        },
      }),
    );
    if (!sent) finish(false);
  });
}
