import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useReadOnlyScopedFileContent } from '@/hooks/useAppStudioPreviewBridge';
import type { FilesAPI } from '@/lib/api/files-api';

interface CodeDrawerFileViewerProps {
  visible: boolean;
  targetDirectory: string;
  filePath: string | null;
  readFile?: FilesAPI['readFile'];
}

export const CodeDrawerFileViewer: React.FC<CodeDrawerFileViewerProps> = ({
  visible,
  targetDirectory,
  filePath,
  readFile,
}) => {
  const fileState = useReadOnlyScopedFileContent({
    enabled: visible,
    targetDirectory,
    filePath,
    readFile,
  });

  if (!filePath || !filePath.trim()) {
    return (
      <div
        data-code-drawer-empty="true"
        data-code-drawer-readonly="true"
        className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground"
      >
        <Icon name="file-code" className="size-6 text-muted-foreground/70" />
        <div className="font-medium text-foreground">暂未选择要查看的源文件</div>
        <p className="max-w-sm text-muted-foreground">
          请从工作区 Git Diff、架构图节点或测试列表详情中点击任意文件，即可在此只读预览源码。
        </p>
      </div>
    );
  }

  if (fileState.status === 'error') {
    return (
      <div
        role="alert"
        data-code-drawer-file-error="true"
        data-code-drawer-readonly="true"
        className="flex h-full flex-col gap-2 p-4 text-xs"
      >
        <div className="flex items-center gap-2 font-semibold text-destructive">
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span>无法打开目标源文件</span>
        </div>
        <p className="text-muted-foreground">{fileState.errorMessage}</p>
        <div className="font-mono text-[0.6875rem] text-muted-foreground">
          工作区：{fileState.rootDirectory || targetDirectory || '未选择工作区'}
        </div>
      </div>
    );
  }

  if (fileState.status === 'unavailable') {
    return (
      <div
        data-code-drawer-fallback="true"
        data-code-drawer-readonly="true"
        data-code-drawer-resolved-path={fileState.resolvedPath}
        className="flex h-full flex-col gap-2 p-4 text-xs text-muted-foreground"
      >
        <div className="flex items-center gap-2 font-medium text-foreground">
          <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
          <span>{fileState.relativePath || filePath || '只读源文件视图'}</span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[0.625rem] text-muted-foreground">
            只读
          </span>
        </div>
        <div className="font-mono text-[0.6875rem] text-muted-foreground">
          路径：{fileState.resolvedPath}
        </div>
      </div>
    );
  }

  if (fileState.status === 'loading' || fileState.status === 'idle') {
    return (
      <div
        data-code-drawer-readonly="true"
        data-code-drawer-resolved-path={fileState.resolvedPath}
        className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground"
      >
        <Icon name="loader-4" className="size-4 animate-spin" />
        <span>正在读取源文件...</span>
      </div>
    );
  }

  const lines = fileState.content.split(/\r?\n/);

  return (
    <div
      data-code-drawer-file-viewer="true"
      data-code-drawer-readonly="true"
      data-code-drawer-resolved-path={fileState.resolvedPath}
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-1.5 text-[0.6875rem]">
        <div className="flex min-w-0 items-center gap-2">
          <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
          <span
            title={fileState.resolvedPath}
            className="min-w-0 truncate font-mono font-medium text-foreground"
          >
            {fileState.relativePath || fileState.resolvedPath}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded border border-border/70 bg-muted px-1.5 py-0.5 text-[0.625rem] font-medium text-muted-foreground">
            只读预览
          </span>
          <span className="text-muted-foreground tabular-nums">{lines.length} 行</span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto bg-background font-mono text-xs leading-5">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((lineText, idx) => (
              <tr key={idx + 1} className="hover:bg-muted/30">
                <td className="w-12 select-none border-e border-border/50 px-2.5 py-0 text-end text-[0.6875rem] text-muted-foreground tabular-nums">
                  {idx + 1}
                </td>
                <td className="whitespace-pre px-3 py-0 text-foreground">
                  {lineText || ' '}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
