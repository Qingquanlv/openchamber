import React from 'react';
import {
  deriveRouteLabel,
  discoverWorkspacePreviewRoutes,
  mergePreviewRouteOptions,
  normalizeRoutePath,
  type PreviewRouteOption,
} from '@/components/app-studio/preview/previewRoutes';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import type { FilesAPI } from '@/lib/api/files-api';
import type { FileListEntry, FileSearchResult } from '@/lib/api/types';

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

const IGNORED_DIRECTORY_NAMES = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.vite',
  '.cache',
  '__pycache__',
  '.venv',
  'venv',
]);

const DEFAULT_ENTRY_FILES = [
  'package.json',
  'README.md',
  'index.html',
];

export function normalizeCodeDirPath(raw: string): string {
  const replaced = raw.trim().replace(/\\/g, '/');
  return replaced.length > 1 ? replaced.replace(/\/+$/, '') : replaced;
}

export function toCodeRelativePath(rootDir: string, entryPath: string): string {
  const normRoot = normalizeCodeDirPath(rootDir);
  const normEntry = normalizeCodeDirPath(entryPath);
  if (!normRoot) return normEntry;
  if (normEntry === normRoot) return '';
  if (normEntry.startsWith(`${normRoot}/`)) {
    return normEntry.slice(normRoot.length + 1);
  }
  return normEntry.replace(/^\.\//, '');
}

function sortEntries(entries: readonly FileListEntry[]): FileListEntry[] {
  return entries
    .filter((entry) => !(entry.isDirectory && IGNORED_DIRECTORY_NAMES.has(entry.name)))
    .sort((left, right) => {
      if (left.isDirectory !== right.isDirectory) {
        return left.isDirectory ? -1 : 1;
      }
      return left.name.localeCompare(right.name);
    });
}

export function useCodeWorkspaceTree(options: {
  rootDirectory: string;
  filesApi: FilesAPI | undefined;
}) {
  const { rootDirectory, filesApi } = options;
  const [searchQuery, setSearchQuery] = React.useState('');
  const debouncedQuery = useDebouncedValue(searchQuery.trim(), 140);
  const [searchResults, setSearchResults] = React.useState<FileSearchResult[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [entriesByDir, setEntriesByDir] = React.useState<{ [dir: string]: FileListEntry[] }>({});
  const [loadingDirs, setLoadingDirs] = React.useState<{ [dir: string]: boolean }>({});
  const [expandedDirs, setExpandedDirs] = React.useState<{ [dir: string]: boolean }>({});
  const [rootError, setRootError] = React.useState<string | null>(null);
  const [openTabs, setOpenTabs] = React.useState<string[]>([]);
  const [activeFilePath, setActiveFilePath] = React.useState<string | null>(null);
  const workspaceGenerationRef = React.useRef(0);

  const loadDirectory = React.useCallback(
    async (dirPath: string, expectedGeneration?: number): Promise<FileListEntry[] | null> => {
      if (!filesApi || !dirPath) return null;
      const norm = normalizeCodeDirPath(dirPath);
      const generation = expectedGeneration ?? workspaceGenerationRef.current;
      setLoadingDirs((prev) => ({ ...prev, [norm]: true }));
      try {
        const res = await filesApi.listDirectory(norm, { respectGitignore: true });
        if (workspaceGenerationRef.current !== generation) return null;
        const sorted = sortEntries(res.entries ?? []);
        setEntriesByDir((prev) => ({ ...prev, [norm]: sorted }));
        if (norm === rootDirectory) {
          setRootError(null);
        }
        return sorted;
      } catch (error) {
        if (workspaceGenerationRef.current !== generation) return null;
        if (norm === rootDirectory) {
          setRootError(error instanceof Error ? error.message : '读取项目目录失败');
        }
        return null;
      } finally {
        if (workspaceGenerationRef.current === generation) {
          setLoadingDirs((prev) => ({ ...prev, [norm]: false }));
        }
      }
    },
    [filesApi, rootDirectory],
  );

  React.useEffect(() => {
    const generation = ++workspaceGenerationRef.current;
    setEntriesByDir({});
    setLoadingDirs({});
    setExpandedDirs({});
    setOpenTabs([]);
    setActiveFilePath(null);
    setSearchQuery('');
    setSearchResults([]);
    setRootError(null);

    if (!rootDirectory || !filesApi) return;

    void loadDirectory(rootDirectory, generation).then((rootEntries) => {
      if (workspaceGenerationRef.current !== generation || !rootEntries) return;
      const srcDir = rootEntries.find(
        (entry) => entry.isDirectory && (entry.name === 'src' || entry.name === 'frontend'),
      );
      if (srcDir) {
        const srcPath = normalizeCodeDirPath(srcDir.path);
        setExpandedDirs((prev) => ({ ...prev, [srcPath]: true }));
        void loadDirectory(srcPath, generation);
      }
      const preferredEntry =
        DEFAULT_ENTRY_FILES.map((name) =>
          rootEntries.find((entry) => !entry.isDirectory && entry.name === name),
        ).find(Boolean) ?? rootEntries.find((entry) => !entry.isDirectory);
      if (preferredEntry) {
        const rel = toCodeRelativePath(rootDirectory, preferredEntry.path);
        if (rel) {
          setOpenTabs([rel]);
          setActiveFilePath(rel);
        }
      }
    });
  }, [filesApi, loadDirectory, rootDirectory]);

  React.useEffect(() => {
    if (!debouncedQuery || !rootDirectory || !filesApi) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    void filesApi
      .search({
        directory: rootDirectory,
        query: debouncedQuery,
        maxResults: 60,
        respectGitignore: true,
        signal: controller.signal,
      })
      .then((results) => {
        if (!controller.signal.aborted) {
          setSearchResults(results);
          setSearching(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSearchResults([]);
          setSearching(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [debouncedQuery, filesApi, rootDirectory]);

  const handleOpenFile = React.useCallback(
    (rawPath: string) => {
      const rel = toCodeRelativePath(rootDirectory, rawPath);
      if (!rel) return;
      setOpenTabs((prev) => (prev.includes(rel) ? prev : [...prev, rel]));
      setActiveFilePath(rel);
    },
    [rootDirectory],
  );

  const handleCloseTab = React.useCallback((tabPath: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((item) => item !== tabPath);
      setActiveFilePath((current) => (current === tabPath ? next[next.length - 1] ?? null : current));
      return next;
    });
  }, []);

  const handleToggleDirectory = React.useCallback(
    (entry: FileListEntry) => {
      const norm = normalizeCodeDirPath(entry.path);
      const nextExpanded = !expandedDirs[norm];
      setExpandedDirs((prev) => ({ ...prev, [norm]: nextExpanded }));
      if (nextExpanded && !entriesByDir[norm] && !loadingDirs[norm]) {
        void loadDirectory(norm);
      }
    },
    [entriesByDir, expandedDirs, loadDirectory, loadingDirs],
  );

  return {
    searchQuery,
    setSearchQuery,
    searchResults,
    searching,
    entriesByDir,
    loadingDirs,
    expandedDirs,
    rootError,
    openTabs,
    activeFilePath,
    setActiveFilePath,
    loadDirectory,
    handleOpenFile,
    handleCloseTab,
    handleToggleDirectory,
  };
}
