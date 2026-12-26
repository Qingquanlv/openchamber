import { z } from 'zod';
import { postMessageToPreviewFrame, resolvePreviewPeerOrigin } from '@/hooks/useAppStudioPreviewBridge';
import { afterDelay } from '@/lib/timing/afterDelay';
import { generateUuid } from '@/lib/uuid';
import type { PreviewAuthData, PreviewAuthEntry } from '@/stores/appStudioStageHelpers';

export function sendDraftActor(frame: HTMLIFrameElement | null, actor: PreviewAuthData['actors'][number]) {
  postMessageToPreviewFrame(frame, {
    source: 'oc-app-preview-host',
    type: 'set-preview-actor',
    payload: {
      actorId: actor.actor_id,
      role: actor.role,
      label: actor.label,
      authenticated: actor.authenticated,
    },
  }, '*');
}

const authReceipt = z.object({
  source: z.literal('oc-app-preview'),
  type: z.literal('preview-auth-result'),
  payload: z.object({ requestId: z.string(), ok: z.boolean() }),
});

export function applyPreviewIdentity(frame: HTMLIFrameElement, entries: PreviewAuthEntry[]) {
  const peer = frame.contentWindow;
  const origin = resolvePreviewPeerOrigin();
  const first = entries[0];
  if (!peer || !first || origin === '*' || origin === 'null') return Promise.resolve(false);
  const requestId = generateUuid();
  return new Promise<boolean>((resolve) => {
    let loaded = false;
    const finish = (ok: boolean) => {
      cancelTimeout();
      frame.removeEventListener('load', onLoad);
      window.removeEventListener('message', onResult);
      resolve(ok);
    };
    const send = (reload: boolean) => {
      try {
        if (frame.contentWindow !== peer || resolvePreviewPeerOrigin() !== origin) return finish(false);
        const sent = postMessageToPreviewFrame(frame, {
          source: 'oc-app-preview-host',
          type: reload ? 'apply-auth-token' : 'verify-auth-token',
          payload: { requestId, entries, storageKey: first.name, token: first.value, reload },
        }, origin);
        if (!sent) finish(false);
      } catch {
        finish(false);
      }
    };
    const onResult = (event: MessageEvent<unknown>) => {
      if (event.origin !== origin || event.source !== peer) return;
      const parsed = authReceipt.safeParse(event.data);
      if (!parsed.success || parsed.data.payload.requestId !== requestId) return;
      if (loaded || !parsed.data.payload.ok) finish(parsed.data.payload.ok);
    };
    const onLoad = () => {
      loaded = true;
      if (origin !== window.location.origin) return send(false);
      try {
        finish(entries.every(({ storage, name, value }) => (peer[storage].getItem(name) ?? '') === value));
      } catch {
        finish(false);
      }
    };
    const cancelTimeout = afterDelay(10000, () => finish(false));
    window.addEventListener('message', onResult);
    frame.addEventListener('load', onLoad);
    send(true);
  });
}
