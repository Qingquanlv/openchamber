import { createConfiguredWebAPIs, getDesktopRelayRestoreReady } from './runtimeConfig';
import { registerSW } from 'virtual:pwa-register';

import type { RuntimeAPIs } from '@openchamber/ui/lib/api/types';
import { resolveHostedSurface, watchHostedSurfaceViewport, type HostedSurface } from '@openchamber/ui/lib/runtimeSurface';
import { importAtStartup, startApp } from '@openchamber/ui/lib/chunkLoadRecovery';
import { getHostCapabilities } from '@openchamber/ui/lib/app-studio/hostCapabilities';
import '@openchamber/ui/index.css';
import '@openchamber/ui/styles/fonts';
import '@openchamber/ui/styles/katex-css';

declare global {
  interface Window {
    __OPENCHAMBER_RUNTIME_APIS__?: RuntimeAPIs;
    __OPENCHAMBER_SURFACE__?: HostedSurface;
  }
}

const hostedSurface: HostedSurface = resolveHostedSurface();

type PrerenderingDocument = Document & {
  prerendering?: boolean;
};

const canUseServiceWorker = (): boolean => {
  if (!('serviceWorker' in navigator)) return false;
  if (!window.isSecureContext) return false;
  if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return false;

  const documentState = document as PrerenderingDocument;
  if (documentState.prerendering || String(document.visibilityState) === 'prerender') {
    return false;
  }

  return true;
};

const runWhenDocumentCanRegisterServiceWorker = (task: () => void): void => {
  let completed = false;
  const run = () => {
    if (completed) return;
    if (canUseServiceWorker()) {
      completed = true;
      task();
    }
  };

  const afterLoad = () => {
    setTimeout(run, 0);
  };

  if (document.readyState === 'complete') {
    afterLoad();
  } else {
    window.addEventListener('load', afterLoad, { once: true });
  }

  const documentState = document as PrerenderingDocument;
  if (documentState.prerendering || String(document.visibilityState) === 'prerender') {
    document.addEventListener('visibilitychange', run, { once: true });
  }
};

const registerPwaServiceWorker = (): void => {
  runWhenDocumentCanRegisterServiceWorker(() => {
    try {
      registerSW({
        onRegisterError(error: unknown) {
          console.warn('[PWA] service worker registration skipped:', error);
        },
      });
    } catch (error) {
      console.warn('[PWA] service worker registration skipped:', error);
    }
  });
};

const unregisterDevelopmentServiceWorkers = (): void => {
  runWhenDocumentCanRegisterServiceWorker(() => {
    void navigator.serviceWorker.getRegistrations()
      .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
      .catch(() => {});
  });
};

const start = async (): Promise<void> => {
  if (import.meta.env.VITE_PLATFORM_MODE === '1') {
    const { isHostedStudio, portalOrigin } = getHostCapabilities();
    if (!isHostedStudio) {
      if (portalOrigin && portalOrigin !== window.location.origin) {
        window.location.replace(portalOrigin);
        return;
      }
      const rootElement = document.getElementById('root');
      if (rootElement) {
        const portalHref = portalOrigin ?? '/';
        rootElement.innerHTML =
          '<main style="font-family:system-ui,sans-serif;max-width:420px;margin:16vh auto;padding:24px;text-align:center">' +
          '<h1 style="font-size:18px;font-weight:600;margin:0 0 8px">OpenChamber Studio</h1>' +
          '<p style="font-size:13px;color:#64748b;margin:0 0 16px">Launch a hosted workspace from the Demoso Portal to open this Studio instance.</p>' +
          `<a href="${portalHref}" style="display:inline-block;padding:8px 16px;border-radius:8px;background:#111827;color:#fff;font-size:13px;text-decoration:none">Go to Portal</a>` +
          '</main>';
        return;
      }
    }
  }

  window.__OPENCHAMBER_RUNTIME_APIS__ = createConfiguredWebAPIs();



  watchHostedSurfaceViewport();

  if (hostedSurface === 'mobile') {
    const { renderMobileApp } = await importAtStartup(() => import('@openchamber/ui/apps/renderMobileApp'));
    renderMobileApp(window.__OPENCHAMBER_RUNTIME_APIS__);
    return;
  }


  await getDesktopRelayRestoreReady();



  await importAtStartup(() => import('@openchamber/ui/main'));
};

startApp(start);

if (import.meta.hot) {
  import.meta.hot.on('openchamber:theme-updated', (theme: unknown) => {
    window.dispatchEvent(new CustomEvent('openchamber:theme-hmr', { detail: theme }));
  });
}

if (import.meta.env.PROD) {
  registerPwaServiceWorker();
} else {
  unregisterDevelopmentServiceWorkers();
}
