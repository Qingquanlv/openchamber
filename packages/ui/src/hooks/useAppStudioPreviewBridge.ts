import React from 'react';
import { z } from 'zod';
import { useFilesViewTabsStore } from '@/stores/useFilesViewTabsStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import {
  useAppStudioStageStore,
  type CodeDrawerMode,
  type PreviewRuntimeErrorState,
} from '@/stores/useAppStudioStageStore';

const elementPickedPayloadSchema = z.object({
  selector: z.string().default(''),
  tag: z.string().default('div'),
  classes: z.string().default(''),
  text: z.string().default(''),
  outerHTML: z.string().default(''),
  fileLine: z.string().nullable().optional(),
  debugSource: z
    .object({
      fileName: z.string().optional(),
      lineNumber: z.number().nullable().optional(),
    })
    .nullable()
    .optional(),
});

const routeChangedPayloadSchema = z.object({
  path: z.string(),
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
  type: z.enum(['element-picked', 'route-changed', 'runtime-error']),
  payload: z.unknown(),
});

export type HostToPreviewMessage =
  | { source: 'oc-app-preview-host'; type: 'set-pick-mode'; payload: { enabled: boolean } }
  | { source: 'oc-app-preview-host'; type: 'highlight-selector'; payload: { selector: string } }
  | { source: 'oc-app-preview-host'; type: 'clear-highlight'; payload: { clear: true } }
  | { source: 'oc-app-preview-host'; type: 'navigate'; payload: { path: string } }
  | {
      source: 'oc-app-preview-host';
      type: 'apply-auth-token';
      payload: { token: string; storageKey?: string; reload?: boolean };
    }
  | { source: 'oc-app-preview-host'; type: 'apply-theme-css'; payload: { cssText: string } };

export function postMessageToPreviewFrame(
  iframe: HTMLIFrameElement | null,
  message: HostToPreviewMessage,
): boolean {
  const targetWindow = iframe?.contentWindow;
  if (!targetWindow) return false;
  targetWindow.postMessage(message, window.location.origin);
  return true;
}

export function writePreviewPathQueryParam(path: string): void {
  const normalized = path.trim().startsWith('/') ? path.trim() : `/${path.trim()}`;
  const url = new URL(window.location.href);
  if (url.searchParams.get('preview-path') === normalized) return;
  url.searchParams.set('preview-path', normalized);
  window.history.replaceState(null, '', url.toString());
}

export function useUrlPreviewPathSync(enabled: boolean): void {
  const previewPath = useAppStudioStore((state) => state.previewPath);
  const setPreviewPath = useAppStudioStore((state) => state.setPreviewPath);
  const initialSyncedRef = React.useRef(false);

  React.useEffect(() => {
    if (!enabled) return;
    if (!initialSyncedRef.current) {
      initialSyncedRef.current = true;
      const fromUrl = new URLSearchParams(window.location.search).get('preview-path');
      if (fromUrl && fromUrl.trim()) {
        setPreviewPath(fromUrl);
      }
    }

    const handlePopState = () => {
      const fromUrl = new URLSearchParams(window.location.search).get('preview-path');
      if (fromUrl && fromUrl.trim()) {
        setPreviewPath(fromUrl);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [enabled, setPreviewPath]);

  React.useEffect(() => {
    if (!enabled) return;
    writePreviewPathQueryParam(previewPath);
  }, [enabled, previewPath]);
}

export function usePreviewPostMessageBridge(options: {
  enabled: boolean;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  targetDirectory: string | null;
  sessionId: string | null;
  previewPath: string;
  onRouteSync?: (path: string) => void;
}): void {
  const { enabled, iframeRef, targetDirectory, sessionId, previewPath, onRouteSync } = options;
  const previewPathRef = React.useRef(previewPath);
  previewPathRef.current = previewPath;
  const targetDirRef = React.useRef(targetDirectory);
  targetDirRef.current = targetDirectory;
  const sessionIdRef = React.useRef(sessionId);
  sessionIdRef.current = sessionId;
  const onRouteSyncRef = React.useRef(onRouteSync);
  onRouteSyncRef.current = onRouteSync;

  React.useEffect(() => {
    if (!enabled) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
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
        return;
      }

      if (type === 'route-changed') {
        const parsed = routeChangedPayloadSchema.safeParse(payload);
        if (!parsed.success) return;
        const nextPath = parsed.data.path.trim().startsWith('/')
          ? parsed.data.path.trim()
          : `/${parsed.data.path.trim()}`;
        useAppStudioStore.getState().setPreviewPath(nextPath);
        writePreviewPathQueryParam(nextPath);
        onRouteSyncRef.current?.(nextPath);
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

export function useAppStudioRuntimeBootstrap(options: {
  enabled: boolean;
  targetDirectory: string | null;
  includePreviewActors?: boolean;
}): void {
  const { enabled, targetDirectory, includePreviewActors = false } = options;

  React.useEffect(() => {
    if (!enabled) return;
    void useAppStudioStageStore.getState().loadPreviewTargets();
  }, [enabled]);

  React.useEffect(() => {
    if (!enabled || !targetDirectory) return;
    void useAppStudioStageStore.getState().loadSettings(targetDirectory);
    if (includePreviewActors) {
      void useAppStudioStageStore.getState().loadPreviewActors(targetDirectory);
    }
  }, [enabled, includePreviewActors, targetDirectory]);
}

export function useSyncCodeDrawerFileSelection(options: {
  open: boolean;
  mode: CodeDrawerMode;
  targetDirectory: string | null;
  filePath: string | null;
}): void {
  const { open, mode, targetDirectory, filePath } = options;

  React.useLayoutEffect(() => {
    if (!open || mode !== 'file' || !targetDirectory || !filePath) return;
    useFilesViewTabsStore
      .getState()
      .setSelectedPath(targetDirectory, filePath, { allowOutsideRoot: true });
  }, [filePath, mode, open, targetDirectory]);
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

