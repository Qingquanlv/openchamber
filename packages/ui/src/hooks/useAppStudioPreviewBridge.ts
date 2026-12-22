import React from 'react';
import { z } from 'zod';
import {
  getDisplayPath,
  isAbsolutePath,
  isPathWithinRoot,
  normalizePath,
} from '@/components/views/files/view/fileViewPaths';
import type { FilesAPI } from '@/lib/api/files-api';
import {
  extractStudioAppIdFromHostname,
  platformApi,
} from '@/lib/app-studio/platformApi';
import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { fetchDevServers, type DevServerDiscovery } from '@/lib/browser/devServers';
import { isLoopbackHttpUrl } from '@/lib/url';
import { resolvePreviewWorkspaceKey, type PreviewTargetEntry } from '@/stores/appStudioStageHelpers';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import {
  buildPreviewIframeSrc,
  useAppStudioStageStore,
  type PreviewRuntimeErrorState,
} from '@/stores/useAppStudioStageStore';

const ancestorEntrySchema = z.object({
  selector: z.string(),
  tag: z.string(),
  label: z.string(),
  fileLine: z.string().nullable().optional(),
});

const elementPickedPayloadSchema = z.object({
  selector: z.string().default(''),
  tag: z.string().default('div'),
  classes: z.string().default(''),
  text: z.string().default(''),
  outerHTML: z.string().default(''),
  styles: z.record(z.string(), z.string()).optional(),
  rect: z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number(),
    })
    .optional(),
  ancestors: z.array(ancestorEntrySchema).optional(),
  editableText: z.boolean().optional(),
  attachToChat: z.boolean().optional(),
  fileLine: z.string().nullable().optional(),
  debugSource: z
    .object({
      fileName: z.string().optional(),
      lineNumber: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
});

const elementTextEditedPayloadSchema = z.object({
  selector: z.string(),
  originalText: z.string(),
  nextText: z.string(),
  fileLine: z.string().nullable().optional(),
  tag: z.string().default('div'),
  live: z.boolean().optional(),
});

export interface PreviewPickedElementInspection {
  selector: string;
  tag: string;
  classes: string;
  text: string;
  outerHTML: string;
  fileLine: string | null;
  styles: Record<string, string>;
  rect: { x: number; y: number; width: number; height: number } | null;
  ancestors: Array<{ selector: string; tag: string; label: string; fileLine?: string | null }>;
  editableText: boolean;
}

export interface PreviewElementTextEdited {
  selector: string;
  originalText: string;
  nextText: string;
  fileLine: string | null;
  tag: string;
  live: boolean;
}

const routeChangedPayloadSchema = z.object({
  path: z.string(),
});

const routesDiscoveredPayloadSchema = z.object({
  routes: z
    .array(
      z.object({
        path: z.string(),
        label: z.string().optional(),
      }),
    )
    .default([]),
});

const runtimeErrorPayloadSchema = z.object({
  kind: z.string().default('error'),
  message: z.string().default('Runtime error'),
  filename: z.string().optional(),
  lineno: z.number().optional(),
  colno: z.number().optional(),
  stack: z.string().optional(),
  status: z.number().optional(),
  url: z.string().optional(),
});

const previewBridgeEnvelopeSchema = z.object({
  source: z.literal('oc-app-preview'),
  type: z.enum([
    'element-picked',
    'element-text-edited',
    'route-changed',
    'routes-discovered',
    'runtime-error',
  ]),
  payload: z.unknown(),
});

export type HostToPreviewMessage =
  | { source: 'oc-app-preview-host'; type: 'set-pick-mode'; payload: { enabled: boolean } }
  | { source: 'oc-app-preview-host'; type: 'highlight-selector'; payload: { selector: string } }
  | { source: 'oc-app-preview-host'; type: 'clear-highlight'; payload: { clear: true } }
  | { source: 'oc-app-preview-host'; type: 'select-element-by-selector'; payload: { selector: string } }
  | { source: 'oc-app-preview-host'; type: 'start-inline-text-edit'; payload: { selector: string } }
  | {
      source: 'oc-app-preview-host';
      type: 'apply-element-preview-edit';
      payload: {
        selector: string;
        text?: string;
        styles?: Record<string, string>;
      };
    }
  | { source: 'oc-app-preview-host'; type: 'revert-element-preview-edit'; payload: { selector: string } }
  | { source: 'oc-app-preview-host'; type: 'commit-element-text-baseline'; payload: { selector: string; text: string } }
  | { source: 'oc-app-preview-host'; type: 'reset-all-preview-edits'; payload: { clear: true } }
  | { source: 'oc-app-preview-host'; type: 'navigate'; payload: { path: string } }
  | {
      source: 'oc-app-preview-host';
      type: 'apply-auth-token';
      payload: { token: string; storageKey?: string; reload?: boolean };
    }
  | {
      source: 'oc-app-preview-host';
      type: 'apply-theme-css';
      payload: { cssText: string; colorMode?: 'light' | 'dark' | null };
    }
  | {
      source: 'oc-app-preview-host';
      type: 'set-preview-actor';
      payload: { actorId: string; role: string; label: string; authenticated: boolean };
    }
  | {
      source: 'oc-app-preview-host';
      type: 'set-preview-route';
      payload: { path: string };
    };

function normalizePreviewRoutePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function resolvePreviewPeerOrigin(explicitOrigin?: string | null): string {
  if (explicitOrigin === '*') {
    return '*';
  }
  const configured = (explicitOrigin ?? useAppStudioStageStore.getState().previewOrigin)?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      return configured.replace(/\/+$/, '');
    }
  }
  return window.location.origin;
}

export function postMessageToPreviewFrame(
  iframe: HTMLIFrameElement | null,
  message: HostToPreviewMessage,
  targetOrigin?: string | null,
): boolean {
  const targetWindow = iframe?.contentWindow;
  if (!targetWindow) return false;
  targetWindow.postMessage(message, resolvePreviewPeerOrigin(targetOrigin));
  return true;
}

export function writePreviewPathQueryParam(path: string): void {
  const normalized = normalizePreviewRoutePath(path);
  const url = new URL(window.location.href);
  if (url.searchParams.get('preview-path') === normalized) return;
  url.searchParams.set('preview-path', normalized);
  window.history.replaceState(null, '', url.toString());
}

export function useUrlPreviewPathSync(enabled: boolean): void {
  const previewPath = useAppStudioStore((state) => state.previewPath);
  const setPreviewPath = useAppStudioStore((state) => state.setPreviewPath);
  const initialSyncedRef = React.useRef(false);
  const pendingInitialUrlPathRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!enabled) return;
    if (!initialSyncedRef.current) {
      initialSyncedRef.current = true;
      const fromUrl = new URLSearchParams(window.location.search).get('preview-path');
      if (fromUrl && fromUrl.trim()) {
        const normalizedUrlPath = normalizePreviewRoutePath(fromUrl);
        if (useAppStudioStore.getState().previewPath !== normalizedUrlPath) {
          pendingInitialUrlPathRef.current = normalizedUrlPath;
          setPreviewPath(normalizedUrlPath);
        }
      }
    }

    const handlePopState = () => {
      const fromUrl = new URLSearchParams(window.location.search).get('preview-path');
      if (fromUrl && fromUrl.trim()) {
        pendingInitialUrlPathRef.current = null;
        setPreviewPath(normalizePreviewRoutePath(fromUrl));
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [enabled, setPreviewPath]);

  React.useEffect(() => {
    if (!enabled) return;
    const pendingInitial = pendingInitialUrlPathRef.current;
    if (pendingInitial !== null) {
      if (previewPath === pendingInitial) {
        pendingInitialUrlPathRef.current = null;
      } else {
        return;
      }
    }
    writePreviewPathQueryParam(previewPath);
  }, [enabled, previewPath]);
}

export function usePreviewIframeNavigation(options: {
  enabled: boolean;
  workspaceKey: string;
  previewReloadNonce: number;
  previewPath: string;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  previewOrigin?: string | null;
  studioAppId?: string | null;
}) {
  const {
    enabled,
    workspaceKey,
    previewReloadNonce,
    previewPath,
    iframeRef,
    previewOrigin: previewOriginOverride,
    studioAppId: studioAppIdOverride,
  } = options;
  const storePreviewOrigin = useAppStudioStageStore((state) => state.previewOrigin);
  const previewOrigin = previewOriginOverride !== undefined ? previewOriginOverride : storePreviewOrigin;
  const [navigation, setNavigation] = React.useState<{
    workspaceKey: string;
    previewReloadNonce: number;
    previewOrigin: string | null | undefined;
    path: string;
    ticket?: string;
  }>({ workspaceKey, previewReloadNonce, previewOrigin, path: previewPath });
  const bootstrapKey = previewOrigin ? `${previewOrigin}\0${previewReloadNonce}` : null;
  const [bootstrappedKey, setBootstrappedKey] = React.useState<string | null>(null);
  const isCurrentNav =
    navigation.workspaceKey === workspaceKey &&
    navigation.previewReloadNonce === previewReloadNonce &&
    navigation.previewOrigin === previewOrigin;
  const effectivePath = isCurrentNav ? navigation.path : previewPath;
  const frameSrc = previewOrigin
    ? bootstrappedKey === bootstrapKey
      ? buildPreviewIframeSrc(workspaceKey, effectivePath, {
          previewOrigin,
          ...(isCurrentNav && navigation.ticket ? { ticket: navigation.ticket } : {}),
        })
      : 'about:blank'
    : buildPreviewIframeSrc(workspaceKey, effectivePath);
  const [routeDraft, setRouteDraft] = React.useState(previewPath);

  const hasIframeLoadedRef = React.useRef(false);
  const iframeReportedRouteRef = React.useRef(false);
  const lastBridgeReportedPathRef = React.useRef<string | null>(null);
  const completedBootstrapKeyRef = React.useRef<string | null>(null);
  const inFlightBootstrapKeyRef = React.useRef<string | null>(null);
  const prevWorkspaceKeyRef = React.useRef(workspaceKey);
  const prevReloadNonceRef = React.useRef(previewReloadNonce);
  const prevPreviewPathRef = React.useRef(previewPath);
  const prevPreviewOriginRef = React.useRef(previewOrigin);

  // Clear any one-time gateway ticket once the preview is disabled/unmounted
  // (e.g. switching to a session without a live preview) so re-enabling uses
  // the established preview cookie instead of replaying a consumed ticket.
  React.useEffect(() => {
    if (!enabled) {
      setNavigation((prev) => (prev.ticket ? { ...prev, ticket: undefined } : prev));
    }
  }, [enabled]);

  React.useEffect(() => {
    if (!enabled || !previewOrigin || !bootstrapKey) return;
    if (
      completedBootstrapKeyRef.current === bootstrapKey ||
      inFlightBootstrapKeyRef.current === bootstrapKey
    ) {
      return;
    }
    const appId = studioAppIdOverride ?? extractStudioAppIdFromHostname();
    if (!appId) {
      completedBootstrapKeyRef.current = bootstrapKey;
      setBootstrappedKey(bootstrapKey);
      setNavigation({ workspaceKey, previewReloadNonce, previewOrigin, path: previewPath });
      return;
    }

    let cancelled = false;
    inFlightBootstrapKeyRef.current = bootstrapKey;
    void platformApi
      .mintTicket(appId, 'preview')
      .then((res) => {
        if (cancelled) return;
        completedBootstrapKeyRef.current = bootstrapKey;
        inFlightBootstrapKeyRef.current = null;
        hasIframeLoadedRef.current = false;
        iframeReportedRouteRef.current = false;
        setBootstrappedKey(bootstrapKey);
        setNavigation({
          workspaceKey,
          previewReloadNonce,
          previewOrigin,
          path: previewPath,
          ticket: res.ticket,
        });
      })
      .catch(() => {
        if (cancelled) return;
        completedBootstrapKeyRef.current = bootstrapKey;
        inFlightBootstrapKeyRef.current = null;
        setBootstrappedKey(bootstrapKey);
        setNavigation({ workspaceKey, previewReloadNonce, previewOrigin, path: previewPath });
      });

    return () => {
      cancelled = true;
      if (inFlightBootstrapKeyRef.current === bootstrapKey) {
        inFlightBootstrapKeyRef.current = null;
      }
    };
  }, [bootstrapKey, enabled, previewOrigin, previewPath, previewReloadNonce, studioAppIdOverride, workspaceKey]);

  React.useEffect(() => {
    if (!enabled) return;
    const waitingForCrossOriginBootstrap =
      Boolean(bootstrapKey) && completedBootstrapKeyRef.current !== bootstrapKey;
    if (
      prevWorkspaceKeyRef.current !== workspaceKey ||
      prevReloadNonceRef.current !== previewReloadNonce ||
      prevPreviewOriginRef.current !== previewOrigin
    ) {
      prevWorkspaceKeyRef.current = workspaceKey;
      prevReloadNonceRef.current = previewReloadNonce;
      prevPreviewOriginRef.current = previewOrigin;
      prevPreviewPathRef.current = previewPath;
      hasIframeLoadedRef.current = false;
      iframeReportedRouteRef.current = false;
      lastBridgeReportedPathRef.current = null;
      setRouteDraft(previewPath);
      if (!waitingForCrossOriginBootstrap) {
        setNavigation({ workspaceKey, previewReloadNonce, previewOrigin, path: previewPath });
      }
      return;
    }

    if (prevPreviewPathRef.current !== previewPath) {
      prevPreviewPathRef.current = previewPath;
      setRouteDraft(previewPath);
      if (lastBridgeReportedPathRef.current === previewPath) {
        lastBridgeReportedPathRef.current = null;
        return;
      }
      if (waitingForCrossOriginBootstrap) {
        return;
      }
      const canNavigateInFrame =
        (hasIframeLoadedRef.current || iframeReportedRouteRef.current) &&
        Boolean(iframeRef.current?.contentWindow);
      if (canNavigateInFrame) {
        postMessageToPreviewFrame(
          iframeRef.current,
          {
            source: 'oc-app-preview-host',
            type: 'navigate',
            payload: { path: previewPath },
          },
          previewOrigin,
        );
      } else {
        setNavigation({ workspaceKey, previewReloadNonce, previewOrigin, path: previewPath });
      }
    }
  }, [bootstrapKey, enabled, iframeRef, previewOrigin, previewPath, previewReloadNonce, workspaceKey]);

  const markIframeLoaded = React.useCallback(() => {
    hasIframeLoadedRef.current = true;
  }, []);

  const markRouteChangedFromIframe = React.useCallback((nextPath: string) => {
    hasIframeLoadedRef.current = true;
    iframeReportedRouteRef.current = true;
    lastBridgeReportedPathRef.current = nextPath;
    setRouteDraft(nextPath);
  }, []);

  const commitManualRouteNavigation = React.useCallback(
    (normalizedPath: string) => {
      prevPreviewPathRef.current = normalizedPath;
      lastBridgeReportedPathRef.current = null;
      setRouteDraft(normalizedPath);
      const posted = postMessageToPreviewFrame(
        iframeRef.current,
        {
          source: 'oc-app-preview-host',
          type: 'navigate',
          payload: { path: normalizedPath },
        },
        previewOrigin,
      );
      if (!posted) {
        setNavigation({ workspaceKey, previewReloadNonce, previewOrigin, path: normalizedPath });
      }
    },
    [iframeRef, previewOrigin, previewReloadNonce, workspaceKey],
  );

  return {
    frameSrc,
    routeDraft,
    setRouteDraft,
    markIframeLoaded,
    markRouteChangedFromIframe,
    commitManualRouteNavigation,
  };
}

export function usePreviewPostMessageBridge(options: {
  enabled: boolean;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  targetDirectory: string | null;
  sessionId: string | null;
  previewPath: string;
  previewOrigin?: string | null;
  onRouteSync?: (path: string) => void;
  onRoutesDiscovered?: (routes: ReadonlyArray<{ path: string; label?: string }>) => void;
  onElementPicked?: (inspection: PreviewPickedElementInspection) => void;
  onElementTextEdited?: (edit: PreviewElementTextEdited) => void;
}): void {
  const {
    enabled,
    iframeRef,
    targetDirectory,
    sessionId,
    previewPath,
    previewOrigin: previewOriginOverride,
    onRouteSync,
    onRoutesDiscovered,
    onElementPicked,
    onElementTextEdited,
  } = options;
  const storePreviewOrigin = useAppStudioStageStore((state) => state.previewOrigin);
  const previewOrigin = previewOriginOverride !== undefined ? previewOriginOverride : storePreviewOrigin;
  const previewOriginRef = React.useRef(previewOrigin);
  previewOriginRef.current = previewOrigin;
  const previewPathRef = React.useRef(previewPath);
  previewPathRef.current = previewPath;
  const targetDirRef = React.useRef(targetDirectory);
  targetDirRef.current = targetDirectory;
  const sessionIdRef = React.useRef(sessionId);
  sessionIdRef.current = sessionId;
  const onRouteSyncRef = React.useRef(onRouteSync);
  onRouteSyncRef.current = onRouteSync;
  const onRoutesDiscoveredRef = React.useRef(onRoutesDiscovered);
  onRoutesDiscoveredRef.current = onRoutesDiscovered;
  const onElementPickedRef = React.useRef(onElementPicked);
  onElementPickedRef.current = onElementPicked;
  const onElementTextEditedRef = React.useRef(onElementTextEdited);
  onElementTextEditedRef.current = onElementTextEdited;

  React.useEffect(() => {
    if (!enabled) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== resolvePreviewPeerOrigin(previewOriginRef.current)) return;
      const frameWindow = iframeRef.current?.contentWindow;
      if (!frameWindow || event.source !== frameWindow) return;

      const envelope = previewBridgeEnvelopeSchema.safeParse(event.data);
      if (!envelope.success) return;

      const { type, payload } = envelope.data;
      if (type === 'element-picked') {
        const parsed = elementPickedPayloadSchema.safeParse(payload);
        if (!parsed.success) return;
        const rawSource = parsed.data.debugSource;
        const derivedFileLine =
          parsed.data.fileLine ||
          (rawSource?.fileName
            ? rawSource.lineNumber
              ? `${rawSource.fileName}:${rawSource.lineNumber}`
              : rawSource.fileName
            : null);

        if (parsed.data.attachToChat !== false) {
          useAppStudioStageStore.getState().attachPickedElement({
            selector: parsed.data.selector,
            tag: parsed.data.tag,
            classes: parsed.data.classes,
            text: parsed.data.text,
            outerHTML: parsed.data.outerHTML,
            fileLine: derivedFileLine,
            previewPath: previewPathRef.current,
            targetDirectory: targetDirRef.current,
            sessionId: sessionIdRef.current,
          });
        }
        onElementPickedRef.current?.({
          selector: parsed.data.selector,
          tag: parsed.data.tag,
          classes: parsed.data.classes,
          text: parsed.data.text,
          outerHTML: parsed.data.outerHTML,
          fileLine: derivedFileLine,
          styles: parsed.data.styles ?? {},
          rect: parsed.data.rect ?? null,
          ancestors: parsed.data.ancestors ?? [],
          editableText: Boolean(parsed.data.editableText),
        });
        return;
      }

      if (type === 'element-text-edited') {
        const parsed = elementTextEditedPayloadSchema.safeParse(payload);
        if (!parsed.success) return;
        onElementTextEditedRef.current?.({
          selector: parsed.data.selector,
          originalText: parsed.data.originalText,
          nextText: parsed.data.nextText,
          fileLine: parsed.data.fileLine ?? null,
          tag: parsed.data.tag,
          live: Boolean(parsed.data.live),
        });
        return;
      }

      if (type === 'route-changed') {
        const parsed = routeChangedPayloadSchema.safeParse(payload);
        if (!parsed.success) return;
        const nextPath = normalizePreviewRoutePath(parsed.data.path);
        onRouteSyncRef.current?.(nextPath);
        useAppStudioStore.getState().setPreviewPath(nextPath);
        writePreviewPathQueryParam(nextPath);
        return;
      }

      if (type === 'routes-discovered') {
        const parsed = routesDiscoveredPayloadSchema.safeParse(payload);
        if (!parsed.success) return;
        onRoutesDiscoveredRef.current?.(parsed.data.routes);
        return;
      }

      if (type === 'runtime-error') {
        const parsed = runtimeErrorPayloadSchema.safeParse(payload);
        if (!parsed.success) return;
        const errState: PreviewRuntimeErrorState = {
          kind: parsed.data.kind,
          message: parsed.data.message,
          filename: parsed.data.filename,
          lineno: parsed.data.lineno,
          colno: parsed.data.colno,
          stack: parsed.data.stack,
          status: parsed.data.status,
          url: parsed.data.url,
          previewPath: previewPathRef.current,
          occurredAt: Date.now(),
        };
        useAppStudioStageStore.getState().setPreviewRuntimeError(errState);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [enabled, iframeRef]);
}

function ownsPreviewPort(result: DevServerDiscovery, directory: string, port: number) {
  return result.kind === 'ready' && result.servers.some((server) =>
    server.port === port && isLoopbackHttpUrl(server.url) &&
    server.directory && isPathWithinRoot(server.directory, directory),
  );
}

export function useRestoredPreview(workspaceKey: string, directory: string, previewVerified: boolean) {
  const registry = useAppStudioStageStore((state) => state.previewTargetsStatus);
  const target = useAppStudioStageStore((state) =>
    state.previewTargets.find((entry) => entry.workspaceKey === workspaceKey),
  );
  const registered = useAppStudioStageStore((state) => state.lastRegisteredTarget);
  const [checked, setChecked] = React.useState<{ target: PreviewTargetEntry; owned: boolean } | null>(null);
  React.useEffect(() => {
    if (registry !== 'ready' || !target || target === registered || !isAbsolutePath(directory)) return;
    const current = captureRuntimeInstance();
    const controller = new AbortController();
    void fetchDevServers(controller.signal, directory).then((result) => {
      if (!current() || controller.signal.aborted) return;
      setChecked({ target, owned: ownsPreviewPort(result, directory, target.port) });
    });
    return () => controller.abort();
  }, [directory, registry, registered, target]);
  if (registry !== 'ready') return registry;
  if (!target) return previewVerified ? 'ready' : 'inactive';
  if (target === registered) return 'ready';
  if (!isAbsolutePath(directory)) return 'failed';
  if (target !== checked?.target) return 'pending';
  return checked.owned ? 'ready' : 'failed';
}

export function useVerifiedStudioPreview(sliceId: string, directory: string, port: number | null) {
  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, directory);
  const loaded = useAppStudioStageStore((state) => state.previewTargetsStatus === 'ready');
  const boundPort = useAppStudioStageStore((state) =>
    state.previewTargets.find((target) => target.workspaceKey === workspaceKey)?.port,
  );

  React.useEffect(() => {
    if (!loaded || !port || port === boundPort || !isAbsolutePath(directory)) return;
    const current = captureRuntimeInstance();
    const controller = new AbortController();
    void fetchDevServers(controller.signal, directory).then((result) => {
      if (!current() || controller.signal.aborted || result.kind !== 'ready') return;
      const active = useAppStudioStore.getState();
      if (resolvePreviewWorkspaceKey(active.activeSliceId, active.activeTargetDirectory) !== workspaceKey) return;
      const studio = useAppStudioStageStore.getState();
      if (studio.previewTargetRegistration ||
        studio.previewTargets.find((target) => target.workspaceKey === workspaceKey)?.port !== boundPort) return;
      if (boundPort && ownsPreviewPort(result, directory, boundPort)) return;
      if (ownsPreviewPort(result, directory, port)) void studio.registerPreviewTarget({ workspaceKey, port });
    });
    return () => controller.abort();
  }, [boundPort, directory, loaded, port, workspaceKey]);
}

export function useAppStudioRuntimeBootstrap(options: {
  enabled: boolean;
  targetDirectory: string | null;
  includePreviewActors?: boolean;
}): void {
  const { enabled, targetDirectory, includePreviewActors = false } = options;

  React.useEffect(() => {
    if (!enabled) return;
    void useAppStudioStageStore.getState().loadPreviewTargets();
    return subscribeRuntimeEndpointChanged(() => {
      void useAppStudioStageStore.getState().loadPreviewTargets();
    });
  }, [enabled]);

  React.useEffect(() => {
    if (!enabled || !targetDirectory) return;
    void useAppStudioStageStore.getState().loadSettings(targetDirectory);
    if (includePreviewActors) {
      void useAppStudioStageStore.getState().loadPreviewActors(targetDirectory);
    }
  }, [enabled, includePreviewActors, targetDirectory]);
}

type ScopedFileResolution =
  | { ok: true; rootDirectory: string; resolvedPath: string; relativePath: string }
  | { ok: false; rootDirectory: string; reason: string };

export function resolveFilePathWithinDirectory(
  targetDirectory: string | null,
  filePath: string | null,
): ScopedFileResolution {
  const rootDirectory = normalizePath((targetDirectory ?? '').trim());
  const rawFile = (filePath ?? '').trim().replace(/\\/g, '/');
  if (!rootDirectory || !rawFile) {
    return { ok: false, rootDirectory, reason: '缺少目标工作区或文件路径' };
  }

  if (isAbsolutePath(rawFile)) {
    const rawSegments = rawFile.split('/');
    if (rawSegments.some((seg) => seg === '..')) {
      return {
        ok: false,
        rootDirectory,
        reason: `非法的绝对路径：${rawFile}`,
      };
    }
    const cleanAbsolute = rawFile.replace(/\/\.(?=\/|$)/g, '') || '/';
    const normalizedAbsolute = normalizePath(cleanAbsolute);
    if (!isPathWithinRoot(normalizedAbsolute, rootDirectory)) {
      return {
        ok: false,
        rootDirectory,
        reason: `文件路径超出当前工作区范围：${rawFile}`,
      };
    }
    return {
      ok: true,
      rootDirectory,
      resolvedPath: normalizedAbsolute,
      relativePath: getDisplayPath(rootDirectory, normalizedAbsolute),
    };
  }

  const stripped = rawFile.replace(/^(?:\.\/)+/, '');
  const segments = stripped.split('/').filter(Boolean);
  if (segments.length === 0 || segments.some((seg) => seg === '..' || seg === '.')) {
    return {
      ok: false,
      rootDirectory,
      reason: `非法的相对路径：${rawFile}`,
    };
  }
  const relativePath = segments.join('/');
  const resolvedPath = rootDirectory === '/' ? `/${relativePath}` : `${rootDirectory}/${relativePath}`;
  return { ok: true, rootDirectory, resolvedPath, relativePath };
}

export interface ReadOnlyScopedFileState {
  status: 'idle' | 'loading' | 'loaded' | 'error' | 'unavailable';
  rootDirectory: string;
  resolvedPath: string;
  relativePath: string;
  content: string;
  errorMessage: string | null;
}

export function useReadOnlyScopedFileContent(options: {
  enabled: boolean;
  targetDirectory: string | null;
  filePath: string | null;
  readFile?: FilesAPI['readFile'];
}): ReadOnlyScopedFileState {
  const { enabled, targetDirectory, filePath, readFile } = options;
  const hasFilePath = Boolean((filePath ?? '').trim());
  const resolution = React.useMemo(
    () => resolveFilePathWithinDirectory(targetDirectory, filePath),
    [filePath, targetDirectory],
  );

  const [state, setState] = React.useState<ReadOnlyScopedFileState>({
    status: 'idle',
    rootDirectory: resolution.rootDirectory,
    resolvedPath: resolution.ok ? resolution.resolvedPath : '',
    relativePath: resolution.ok ? resolution.relativePath : filePath ?? '',
    content: '',
    errorMessage: hasFilePath && !resolution.ok ? resolution.reason : null,
  });

  React.useEffect(() => {
    if (!enabled) return;
    if (!hasFilePath) {
      setState({
        status: 'idle',
        rootDirectory: resolution.rootDirectory,
        resolvedPath: '',
        relativePath: '',
        content: '',
        errorMessage: null,
      });
      return;
    }
    if (!resolution.ok) {
      setState({
        status: 'error',
        rootDirectory: resolution.rootDirectory,
        resolvedPath: '',
        relativePath: filePath ?? '',
        content: '',
        errorMessage: resolution.reason,
      });
      return;
    }
    if (!readFile) {
      setState({
        status: 'unavailable',
        rootDirectory: resolution.rootDirectory,
        resolvedPath: resolution.resolvedPath,
        relativePath: resolution.relativePath,
        content: '',
        errorMessage: null,
      });
      return;
    }

    let cancelled = false;
    setState({
      status: 'loading',
      rootDirectory: resolution.rootDirectory,
      resolvedPath: resolution.resolvedPath,
      relativePath: resolution.relativePath,
      content: '',
      errorMessage: null,
    });

    void readFile(resolution.resolvedPath, { directory: resolution.rootDirectory })
      .then((res) => {
        if (cancelled) return;
        setState({
          status: 'loaded',
          rootDirectory: resolution.rootDirectory,
          resolvedPath: res.path || resolution.resolvedPath,
          relativePath: resolution.relativePath,
          content: res.content,
          errorMessage: null,
        });
      })
      .catch((error) => {
        if (cancelled) return;
        const msg = error instanceof Error ? error.message : String(error);
        setState({
          status: 'error',
          rootDirectory: resolution.rootDirectory,
          resolvedPath: resolution.resolvedPath,
          relativePath: resolution.relativePath,
          content: '',
          errorMessage: msg || '读取源文件失败',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, filePath, hasFilePath, readFile, resolution]);

  return state;
}

export function useDismissOnOutsideOrEscape(
  open: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
  onClose: () => void,
): void {
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  React.useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      const root = containerRef.current;
      if (!root || (target instanceof Node && root.contains(target))) {
        return;
      }
      onCloseRef.current();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [containerRef, open]);
}
