import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { extractStudioAppIdFromHostname } from '@/lib/app-studio/platformApi';
import { initializeLocale, I18nProvider } from '@/lib/i18n';
import { PortalShell } from './PortalShell';

const PORTAL_PATH_PATTERN = /^\/(?:(?:login|new|apps|admin|wake\/[^/]+)\/?)?$/;

export function isPlatformPortalPath(
  pathname: string,
  hostname: string = globalThis.window?.location?.hostname ?? '',
): boolean {
  if (extractStudioAppIdFromHostname(hostname) !== null) {
    return false;
  }
  return PORTAL_PATH_PATTERN.test(pathname);
}

export function renderPlatformPortal(rootElement: HTMLElement): void {
  initializeLocale();
  createRoot(rootElement).render(
    <StrictMode>
      <I18nProvider>
        <ThemeSystemProvider disableServerSync>
          <ThemeProvider>
            <PortalShell />
          </ThemeProvider>
        </ThemeSystemProvider>
      </I18nProvider>
    </StrictMode>,
  );
}
