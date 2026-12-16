import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import {
  normalizeCodeDirPath,
  toCodeRelativePath,
  useCodeWorkspaceTree,
} from '@/hooks/useAppStudioWorkspaceHooks';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { CodeDrawerFileViewer } from '../CodeDrawerFileViewer';

type CodeWorkspaceSubView = 'files' | 'diff' | 'walkthrough';

const LazyDiffView = React.lazy(() =>
  import('@/components/views/DiffView').then((mod) => ({
    default: mod.DiffView,
  })),
);

const LazyWalkthroughView = React.lazy(() =>
  import('@/components/views/walkthrough/WalkthroughView').then((mod) => ({
    default: mod.WalkthroughView,
  })),
);

function basenameOf(filePath: string): string {
  const segments = filePath.replace(/\\/g, '/').split('/').filter(Boolean);
  return segments[segments.length - 1] ?? filePath;
}

export const CodeWorkspacePane: React.FC = () => {
  const { activeProject } = useActiveProjectLayoutMode();
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const runtimeApis = React.useContext(RuntimeAPIContext);

  const rootDirectory = normalizeCodeDirPath(activeTargetDir || activeProject?.path || '');
  const filesApi = runtimeApis?.files;

  const [subView, setSubView] = React.useState<CodeWorkspaceSubView>('files');
  const [treeCollapsed, setTreeCollapsed] = React.useState(false);

  const {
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
  } = useCodeWorkspaceTree({ rootDirectory, filesApi });

  const renderTreeNodes = (dirPath: string, depth: number): React.ReactNode => {
    const entries = entriesByDir[dirPath];
    if (!entries) {
      if (loadingDirs[dirPath]) {
        return (
          <div className="px-3 py-1.5 text-[0.6875rem] text-muted-foreground">正在加载...</div>
        );
      }
      return null;
    }

    return entries.map((entry) => {
      const normPath = normalizeCodeDirPath(entry.path);
      const relPath = toCodeRelativePath(rootDirectory, normPath);
      const isExpanded = Boolean(expandedDirs[normPath]);
      const isSelected = !entry.isDirectory && activeFilePath === relPath;
      const paddingStart = `${10 + depth * 12}px`;

      return (
        <React.Fragment key={normPath}>
          <button
            type="button"
            data-code-tree-item={relPath}
            data-code-tree-kind={entry.isDirectory ? 'directory' : 'file'}
            onClick={() => {
              if (entry.isDirectory) {
                handleToggleDirectory(entry);
              } else {
                handleOpenFile(normPath);
              }
            }}
            style={{ paddingInlineStart: paddingStart }}
            className={cn(
              'flex w-full items-center gap-1.5 rounded-md pe-2 py-1 text-start text-xs transition-colors',
              isSelected
                ? 'bg-interactive-selection font-medium text-foreground'
                : 'text-foreground hover:bg-interactive-hover',
            )}
          >
            {entry.isDirectory ? (
              <Icon
                name={isExpanded ? 'arrow-down-s' : 'arrow-right-s'}
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            ) : (
              <span className="w-3.5 shrink-0" />
            )}
            <Icon
              name={entry.isDirectory ? (isExpanded ? 'folder-open' : 'folder') : 'file-code'}
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span dir="auto" className="min-w-0 flex-1 truncate">
              {entry.name}
            </span>
          </button>
          {entry.isDirectory && isExpanded ? renderTreeNodes(normPath, depth + 1) : null}
        </React.Fragment>
      );
    });
  };

  if (!rootDirectory) {
    return (
      <div
        data-code-workspace-pane="true"
        data-code-workspace-empty="true"
        className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground"
      >
        <Icon name="folder-open" className="size-6 text-muted-foreground" />
        <div className="font-medium text-foreground">暂未绑定项目工作区</div>
        <p className="max-w-sm">在左侧选择项目或打开会话后，可在此直接浏览完整代码目录、Diff 与改动走查。</p>
      </div>
    );
  }

  return (
    <div
      data-code-workspace-pane="true"
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-edge-muted bg-background px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {subView === 'files' ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={treeCollapsed ? '展开文件树' : '收起文件树'}
              aria-pressed={!treeCollapsed}
              onClick={() => setTreeCollapsed((prev) => !prev)}
              className="h-7 w-7 shrink-0"
            >
              <Icon name="folder" className="size-3.5" />
            </Button>
          ) : null}

          <div
            role="tablist"
            aria-label="代码视图切换"
            className="oc-recessed inline-flex shrink-0 items-center gap-0.5 rounded-md p-0.5"
          >
            {(
              [
                { id: 'files', label: '项目文件' },
                { id: 'diff', label: 'Git Diff' },
                { id: 'walkthrough', label: '改动走查' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={subView === item.id}
                data-code-subview={item.id}
                onClick={() => setSubView(item.id)}
                className={cn(
                  'h-6 shrink-0 whitespace-nowrap rounded px-2 text-xs font-medium transition-colors',
                  subView === item.id
                    ? 'oc-raised text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-2">
          <span
            dir="ltr"
            title={rootDirectory}
            className="hidden min-w-0 max-w-[18rem] truncate font-mono text-[0.6875rem] text-muted-foreground sm:inline"
          >
            {basenameOf(rootDirectory)}
          </span>
          {subView === 'files' ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="刷新文件树"
              onClick={() => void loadDirectory(rootDirectory)}
              className="h-7 w-7 shrink-0"
            >
              <Icon name="refresh" className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      {subView === 'files' ? (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {!treeCollapsed ? (
            <aside
              aria-label="项目文件目录树"
              data-code-file-tree="true"
              className="flex w-56 shrink-0 flex-col border-e border-edge-muted bg-background sm:w-64"
            >
              <div className="p-2">
                <div className="oc-raised oc-field flex h-7 items-center gap-1.5 rounded-md px-2">
                  <Icon name="search" className="size-3.5 shrink-0 text-muted-foreground" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    data-code-tree-search="true"
                    aria-label="搜索项目文件"
                    placeholder="搜索文件..."
                    className="h-full w-full min-w-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      aria-label="清空文件搜索"
                      onClick={() => setSearchQuery('')}
                      className="inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                    >
                      <Icon name="close" className="size-3" />
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
                {!filesApi ? (
                  <div className="px-2 py-3 text-xs text-muted-foreground">当前运行环境不支持读取文件树</div>
                ) : rootError ? (
                  <div className="px-2 py-3 text-xs text-destructive">{rootError}</div>
                ) : searchQuery.trim() ? (
                  searching ? (
                    <div className="px-2 py-2 text-xs text-muted-foreground">搜索中...</div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-2 py-2 text-xs text-muted-foreground">未找到匹配文件</div>
                  ) : (
                    searchResults.map((hit) => {
                      const rel = toCodeRelativePath(rootDirectory, hit.path);
                      const isSelected = activeFilePath === rel;
                      return (
                        <button
                          key={hit.path}
                          type="button"
                          data-code-search-result={rel}
                          onClick={() => handleOpenFile(hit.path)}
                          className={cn(
                            'flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-start text-xs transition-colors',
                            isSelected
                              ? 'bg-interactive-selection font-medium text-foreground'
                              : 'text-foreground hover:bg-interactive-hover',
                          )}
                        >
                          <Icon name="file-code" className="size-3.5 shrink-0 text-muted-foreground" />
                          <span dir="ltr" className="min-w-0 flex-1 truncate font-mono text-[0.6875rem]">
                            {rel}
                          </span>
                        </button>
                      );
                    })
                  )
                ) : (
                  renderTreeNodes(rootDirectory, 0)
                )}
              </div>
            </aside>
          ) : null}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {openTabs.length > 0 ? (
              <div
                data-code-open-tabs="true"
                className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-edge-muted bg-background px-2 py-1"
              >
                {openTabs.map((tabPath) => {
                  const active = activeFilePath === tabPath;
                  return (
                    <div
                      key={tabPath}
                      className={cn(
                        'inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-xs transition-colors',
                        active
                          ? 'bg-interactive-selection font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                      )}
                    >
                      <button
                        type="button"
                        title={tabPath}
                        onClick={() => setActiveFilePath(tabPath)}
                        className="max-w-[12rem] truncate font-mono text-[0.6875rem]"
                      >
                        {basenameOf(tabPath)}
                      </button>
                      <button
                        type="button"
                        aria-label={`关闭 ${basenameOf(tabPath)}`}
                        onClick={() => handleCloseTab(tabPath)}
                        className="inline-flex size-3.5 shrink-0 items-center justify-center rounded hover:bg-muted"
                      >
                        <Icon name="close" className="size-2.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div className="min-h-0 flex-1 overflow-hidden">
              <ErrorBoundary>
                <CodeDrawerFileViewer
                  visible
                  targetDirectory={rootDirectory}
                  filePath={activeFilePath}
                  readFile={filesApi?.readFile}
                />
              </ErrorBoundary>
            </div>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-hidden">
          <ErrorBoundary>
            <React.Suspense
              fallback={
                <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                  <Icon name="loader-4" className="size-4 animate-spin" />
                  <span>正在加载代码视图...</span>
                </div>
              }
            >
              {subView === 'diff' ? (
                <LazyDiffView
                  directory={rootDirectory}
                  visible
                  showOpenInEditorAction
                  flushContent
                />
              ) : (
                <LazyWalkthroughView directory={rootDirectory} visible />
              )}
            </React.Suspense>
          </ErrorBoundary>
        </div>
      )}
    </div>
  );
};
