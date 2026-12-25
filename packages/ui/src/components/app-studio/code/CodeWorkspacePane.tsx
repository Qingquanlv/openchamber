import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { SidebarFilesTree } from '@/components/layout/SidebarFilesTree';
import { Button } from '@/components/ui/button';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { normalizePath } from '@/components/views/files/view/fileViewPaths';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { useEffectiveStudioScope } from '@/hooks/useEffectiveStudioScope';
import { closeFilesKeepingDrafts, fileDraftKey, useFileDraftsStore } from '@/lib/fileDrafts';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useFilesViewTabsStore } from '@/stores/useFilesViewTabsStore';
import { useUIStore } from '@/stores/useUIStore';

type CodeWorkspaceSubView = 'files' | 'diff' | 'walkthrough';

const EMPTY_PATHS: string[] = [];

const LazyFilesView = React.lazy(() =>
  import('@/components/views/FilesView').then((mod) => ({
    default: mod.FilesView,
  })),
);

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

function extensionOf(filePath: string): string | undefined {
  const name = basenameOf(filePath);
  return name.includes('.') ? name.split('.').pop()?.toLowerCase() : undefined;
}

export const CodeWorkspacePane: React.FC = () => {
  const { t } = useI18n();
  const { activeProject } = useActiveProjectLayoutMode();
  const { effectiveTargetDirectory } = useEffectiveStudioScope(null, activeProject?.path);
  const runtimeApis = React.useContext(RuntimeAPIContext);
  const fileTreeSide = useUIStore((state) => state.fileTreeSide);

  const rootDirectory = normalizePath((effectiveTargetDirectory || activeProject?.path || '').trim());
  const openPaths = useFilesViewTabsStore((state) =>
    rootDirectory ? (state.byRoot[rootDirectory]?.openPaths ?? EMPTY_PATHS) : EMPTY_PATHS,
  );
  const selectedPath = useFilesViewTabsStore((state) =>
    rootDirectory ? (state.byRoot[rootDirectory]?.selectedPath ?? null) : null,
  );
  const setSelectedPath = useFilesViewTabsStore((state) => state.setSelectedPath);
  const removeOpenPath = useFilesViewTabsStore((state) => state.removeOpenPath);
  const drafts = useFileDraftsStore((state) => state.drafts);

  const [subView, setSubView] = React.useState<CodeWorkspaceSubView>('files');
  const [treeCollapsed, setTreeCollapsed] = React.useState(false);

  const hasOpenEditorFile = openPaths.length > 0;
  const activeFilePath = selectedPath ?? openPaths[0] ?? null;

  const handleCloseFile = React.useCallback(
    (path: string) => {
      if (!rootDirectory) return;
      closeFilesKeepingDrafts([path], () => {
        removeOpenPath(rootDirectory, path);
      });
    },
    [removeOpenPath, rootDirectory],
  );

  if (!rootDirectory) {
    return (
      <div
        data-code-workspace-pane="true"
        data-code-workspace-empty="true"
        className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground"
      >
        <Icon name="folder-open" className="size-6 text-muted-foreground" />
        <div className="font-medium text-foreground">暂未绑定项目工作区</div>
        <p className="max-w-sm">在左侧选择项目或打开会话后，可在此直接浏览和编辑项目代码、查看 Diff 与改动走查。</p>
      </div>
    );
  }

  return (
    <div
      data-code-workspace-pane="true"
      className="@container/code flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 border-b border-edge-muted bg-background px-3 py-1.5 @[600px]/code:grid-cols-[auto_minmax(0,1fr)_auto]">
        <div className="contents">
          <div
            role="tablist"
            aria-label="代码视图切换"
            className="oc-recessed inline-flex min-w-0 items-center justify-self-start gap-0.5 rounded-lg p-0.5"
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
                  'h-6 shrink-0 whitespace-nowrap rounded-md px-2 typography-micro font-medium transition-colors',
                  subView === item.id
                    ? 'oc-raised text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {subView === 'files' && openPaths.length > 0 ? (
            <div
              data-code-open-tabs="true"
              className="scrollbar-none col-span-full row-start-2 flex min-w-0 items-center gap-1 overflow-x-auto @[600px]/code:col-start-2 @[600px]/code:col-end-3 @[600px]/code:row-start-1"
            >
              {openPaths.map((tabPath) => {
                const active = activeFilePath === tabPath;
                const hasDraft = Boolean(drafts[fileDraftKey(tabPath)]);
                return (
                  <div
                    key={tabPath}
                    className={cn(
                      'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-xs transition-colors',
                      active
                        ? 'bg-interactive-selection font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                    )}
                  >
                    <button
                      type="button"
                      title={tabPath}
                      onClick={() => setSelectedPath(rootDirectory, tabPath)}
                      className="inline-flex max-w-[12rem] items-center gap-1.5 truncate font-mono typography-micro"
                    >
                      <FileTypeIcon
                        filePath={tabPath}
                        extension={extensionOf(tabPath)}
                        className="size-3.5 shrink-0"
                      />
                      <span className="truncate">{basenameOf(tabPath)}</span>
                      {hasDraft ? (
                        <span
                          aria-label="未保存修改"
                          className="size-1.5 shrink-0 rounded-full bg-[var(--status-info)]"
                        />
                      ) : null}
                    </button>
                    <button
                      type="button"
                      aria-label={`关闭 ${basenameOf(tabPath)}`}
                      onClick={() => handleCloseFile(tabPath)}
                      className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
                    >
                      <Icon name="close" className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="col-end-[-1] row-start-1 flex items-center gap-1.5">
          <span
            dir="ltr"
            title={rootDirectory}
            className="hidden max-w-[12rem] truncate font-mono typography-micro text-muted-foreground @[640px]/code:inline"
          >
            {basenameOf(rootDirectory)}
          </span>
          {subView === 'files' ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={treeCollapsed ? '展开文件树' : '收起文件树'}
              title={treeCollapsed ? '展开文件树' : '收起文件树'}
              aria-pressed={!treeCollapsed}
              onClick={() => setTreeCollapsed((prev) => !prev)}
              className="oc-quiet-icon size-7 shrink-0 rounded-lg"
            >
              <Icon name="folder" className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      {!runtimeApis ? (
        <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
          当前运行环境不支持加载项目代码视图
        </div>
      ) : subView === 'files' ? (
        <div
          className={cn(
            'flex min-h-0 flex-1 overflow-hidden',
            fileTreeSide === 'left' && 'flex-row-reverse',
          )}
        >
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
            {hasOpenEditorFile ? (
              <ErrorBoundary>
                <React.Suspense
                  fallback={
                    <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                      <Icon name="loader-4" className="size-4 animate-spin" />
                      <span>正在加载代码编辑器...</span>
                    </div>
                  }
                >
                  <LazyFilesView
                    visible
                    directoryOverride={rootDirectory}
                    onCloseFile={handleCloseFile}
                  />
                </React.Suspense>
              </ErrorBoundary>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <Icon name="file-code" className="size-7 text-muted-foreground/70" />
                <div className="typography-ui-header text-foreground">
                  {t('contextPanel.editorEmpty.title')}
                </div>
                <div className="max-w-sm typography-micro text-muted-foreground">
                  {t('contextPanel.editorEmpty.description')}
                </div>
              </div>
            )}
          </div>

          {!treeCollapsed ? (
            <aside
              aria-label="项目文件目录树"
              data-code-file-tree="true"
              className={cn(
                'flex w-[min(16rem,45%)] min-w-[10rem] shrink-0 flex-col overflow-hidden bg-background',
                fileTreeSide === 'left'
                  ? 'border-e border-edge-muted'
                  : 'border-s border-edge-muted',
              )}
            >
              <ErrorBoundary>
                <SidebarFilesTree visible directoryOverride={rootDirectory} />
              </ErrorBoundary>
            </aside>
          ) : null}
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
