import React from 'react';
import {
  getDisplayPath,
  isAbsolutePath,
  isPathWithinRoot,
  normalizePath,
} from '@/components/views/files/view/fileViewPaths';
import type { FilesAPI } from '@/lib/api/files-api';

export type ScopedFileResolution =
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
