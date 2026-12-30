import React from 'react';

const STUDIO_HOST_PATTERN = /^([0-9a-f-]+)-studio\.(.+)$/i;

export function isStudioServiceDisabled(service: 'accounts' | 'shared-pages' | 'update-polling' | 'pwa-install-prompt'): boolean {
  return Boolean(globalThis.document?.head?.querySelector(
    `meta[name="app-studio-disabled-services"][content~="${service}"]`,
  ));
}

export interface HostCapabilities {
  readonly isHostedStudio: boolean;
  readonly studioAppId: string | null;
  readonly portalOrigin: string | null;
  readonly allowMultiProject: boolean;
  readonly allowDirectoryControls: boolean;
  readonly allowSessionRestore: boolean;
}

type LocationLike = Pick<Location, 'protocol' | 'hostname' | 'port'>;

let cachedPortalOrigin: string | null = null;
const portalOriginListeners = new Set<() => void>();

function normalizeHttpOrigin(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function setCachedPortalOrigin(origin: string | null | undefined): void {
  const next = normalizeHttpOrigin(origin);
  if (next === cachedPortalOrigin) return;
  cachedPortalOrigin = next;
  for (const listener of portalOriginListeners) {
    listener();
  }
}

export function subscribePortalOrigin(listener: () => void): () => void {
  portalOriginListeners.add(listener);
  return () => {
    portalOriginListeners.delete(listener);
  };
}

function extractStudioAppIdFromHostname(
  hostname: string = globalThis.window?.location?.hostname ?? '',
): string | null {
  const match = STUDIO_HOST_PATTERN.exec(hostname.trim());
  return match?.[1] ?? null;
}

function resolvePortalOrigin(
  locationLike: LocationLike | null | undefined = globalThis.window?.location,
): string | null {
  const configuredOrigin =
    cachedPortalOrigin ??
    normalizeHttpOrigin(
      (import.meta.env as Record<string, string | undefined> | undefined)
        ?.VITE_PLATFORM_PORTAL_ORIGIN,
    );
  if (configuredOrigin) {
    return configuredOrigin;
  }
  if (!locationLike) return null;
  const match = STUDIO_HOST_PATTERN.exec(locationLike.hostname.trim());
  if (!match?.[2]) return null;
  const portSuffix = locationLike.port ? `:${locationLike.port}` : '';
  return `${locationLike.protocol}//${match[2]}${portSuffix}`;
}

export function buildPortalNavigationUrl(targetPath: string): string {
  const normalized = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
  const origin = resolvePortalOrigin();
  return origin ? `${origin}${normalized}` : normalized;
}

export function getHostCapabilities(
  locationLike: LocationLike | null | undefined = globalThis.window?.location,
): HostCapabilities {
  const studioAppId = extractStudioAppIdFromHostname(locationLike?.hostname ?? '');
  const isHostedStudio = studioAppId !== null;
  const portalOrigin = resolvePortalOrigin(locationLike);
  return {
    isHostedStudio,
    studioAppId,
    portalOrigin,
    allowMultiProject: !isHostedStudio,
    allowDirectoryControls: !isHostedStudio,
    allowSessionRestore: true,
  };
}

const SERVER_FALLBACK_CAPABILITIES: HostCapabilities = Object.freeze({
  isHostedStudio: false,
  studioAppId: null,
  portalOrigin: null,
  allowMultiProject: true,
  allowDirectoryControls: true,
  allowSessionRestore: true,
});

let cachedSnapshotKey: string | null = null;
let cachedSnapshot: HostCapabilities = SERVER_FALLBACK_CAPABILITIES;

function getHostCapabilitiesSnapshot(): HostCapabilities {
  const next = getHostCapabilities();
  const key = `${next.studioAppId ?? ''}|${next.portalOrigin ?? ''}`;
  if (key !== cachedSnapshotKey) {
    cachedSnapshotKey = key;
    cachedSnapshot = next;
  }
  return cachedSnapshot;
}

export function useHostCapabilities(): HostCapabilities {
  return React.useSyncExternalStore(
    subscribePortalOrigin,
    getHostCapabilitiesSnapshot,
    () => SERVER_FALLBACK_CAPABILITIES,
  );
}
