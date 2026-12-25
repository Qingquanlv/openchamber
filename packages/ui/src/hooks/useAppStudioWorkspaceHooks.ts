import React from 'react';
import type { ActiveStageTab } from '@/components/app-studio/sidebar/projectRequirementModel';
import type { StudioPrimaryCta } from '@/lib/app-studio/studioPrimaryCta';
import type { Locale } from '@/lib/i18n';
import {
  deriveRouteLabel,
  discoverWorkspacePreviewRoutes,
  mergePreviewRouteOptions,
  normalizeRoutePath,
  type PreviewRouteOption,
} from '@/components/app-studio/preview/previewRoutes';
import type { FilesAPI } from '@/lib/api/files-api';

export function useElementWidth<T extends HTMLElement>(): [React.RefCallback<T>, number] {
  const [width, setWidth] = React.useState(0);
  const ref = React.useCallback((element: T | null) => {
    if (!element) return;
    const measure = () => {
      const next = Math.round(element.getBoundingClientRect().width || element.clientWidth || 0);
      setWidth((prev) => (prev === next ? prev : next));
    };
    measure();
    const ResizeObserverCtor = globalThis.ResizeObserver;
    if (!ResizeObserverCtor) return;
    const observer = new ResizeObserverCtor(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export function useActiveStageTabRef(
  activeStageTab: ActiveStageTab,
  headerWidth: number,
  locale: Locale,
  ctaKind: StudioPrimaryCta['kind'],
) {
  const activeTabRef = React.useRef<HTMLButtonElement>(null);
  React.useLayoutEffect(() => {
    activeTabRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeStageTab, headerWidth, locale, ctaKind]);
  return activeTabRef;
}

export function usePreviewDiscoveredRoutes(options: {
  enabled: boolean;
  workspaceKey: string;
  previewReloadNonce: number;
  targetDirectory: string | null;
  previewPath: string;
  filesApi: FilesAPI | undefined;
}) {
  const { enabled, workspaceKey, previewReloadNonce, targetDirectory, previewPath, filesApi } = options;
  const [detectedRoutes, setDetectedRoutes] = React.useState<PreviewRouteOption[]>([]);
  const [liveRoutes, setLiveRoutes] = React.useState<PreviewRouteOption[]>([]);
  const [visitedRoutes, setVisitedRoutes] = React.useState<string[]>([]);

  React.useEffect(() => {
    setVisitedRoutes([]);
    setLiveRoutes([]);
  }, [targetDirectory, workspaceKey]);

  React.useEffect(() => {
    setLiveRoutes([]);
  }, [previewReloadNonce]);

  React.useEffect(() => {
    const normalized = normalizeRoutePath(previewPath);
    setVisitedRoutes((prev) => (prev.includes(normalized) ? prev : [...prev, normalized].slice(-20)));
  }, [previewPath, workspaceKey]);

  React.useEffect(() => {
    setDetectedRoutes([]);
    if (!enabled || !targetDirectory || !filesApi) return;

    const controller = new AbortController();
    void discoverWorkspacePreviewRoutes(filesApi, targetDirectory, controller.signal).then(
      (routes) => {
        if (!controller.signal.aborted) {
          setDetectedRoutes(routes);
        }
      },
    );
    return () => {
      controller.abort();
    };
  }, [enabled, filesApi, targetDirectory]);

  const handleRoutesDiscovered = React.useCallback(
    (incoming: ReadonlyArray<{ path: string; label?: string }>) => {
      setLiveRoutes(
        incoming.map((item) => {
          const normalized = normalizeRoutePath(item.path);
          return {
            path: normalized,
            label: deriveRouteLabel(normalized, item.label),
            source: normalized === '/' ? 'home' : 'live',
          };
        }),
      );
    },
    [],
  );

  const routeOptions = React.useMemo(
    () =>
      mergePreviewRouteOptions({
        detected: detectedRoutes,
        live: liveRoutes,
        visited: visitedRoutes,
        currentPath: previewPath,
      }),
    [detectedRoutes, liveRoutes, previewPath, visitedRoutes],
  );

  return { routeOptions, handleRoutesDiscovered };
}
