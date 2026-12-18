import { postMessageToPreviewFrame } from '@/hooks/useAppStudioPreviewBridge';
import { afterDelay } from '@/lib/timing/afterDelay';
import type { extractStorageAuthEntries } from '@/stores/useAppStudioStageStore';

export function applyPreviewIdentity(frame: HTMLIFrameElement, entries: ReturnType<typeof extractStorageAuthEntries>) {
  return new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      cancelTimeout();
      frame.removeEventListener('load', onLoad);
      resolve(ok);
    };
    const onLoad = () => {
      try {
        const storage = frame.contentWindow?.localStorage;
        finish(Boolean(storage && entries.every(({ name, value }) => (storage.getItem(name) ?? '') === value)));
      } catch {
        finish(false);
      }
    };
    const cancelTimeout = afterDelay(10000, () => finish(false));
    frame.addEventListener('load', onLoad);
    const sent = entries.every((entry, index) => postMessageToPreviewFrame(frame, {
      source: 'oc-app-preview-host',
      type: 'apply-auth-token',
      payload: {
        token: entry.value,
        storageKey: entry.name,
        reload: index === entries.length - 1,
      },
    }));
    if (!sent) finish(false);
  });
}
