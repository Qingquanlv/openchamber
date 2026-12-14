import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { useSyncCodeDrawerFileSelection } from '@/hooks/useAppStudioPreviewBridge';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useAppStudioStageStore, type CodeDrawerMode } from '@/stores/useAppStudioStageStore';

const LazyWalkthroughView = React.lazy(() =>
  import('@/components/views/walkthrough/WalkthroughView').then((mod) => ({
    default: mod.WalkthroughView,
  })),
);
const LazyDiffView = React.lazy(() =>
  import('@/components/views/DiffView').then((mod) => ({
    default: mod.DiffView,
  })),
);
const LazyFilesView = React.lazy(() =>
  import('@/components/views/FilesView').then((mod) => ({
    default: mod.FilesView,
  })),
);

const MODE_LABELS: { id: CodeDrawerMode; label: string }[] = [
  { id: 'walkthrough', label: '改动走查' },
  { id: 'diff', label: 'Git Diff' },
  { id: 'file', label: '源文件' },
];

export const CodeWalkthroughDrawer: React.FC = () => {
  const open = useAppStudioStageStore((state) => state.codeDrawerOpen);
  const mode = useAppStudioStageStore((state) => state.codeDrawerMode);
  const filePath = useAppStudioStageStore((state) => state.codeDrawerFilePath);
  const drawerTargetDir = useAppStudioStageStore((state) => state.codeDrawerTargetDirectory);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const closeCodeDrawer = useAppStudioStageStore((state) => state.closeCodeDrawer);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const runtimeApis = React.useContext(RuntimeAPIContext);

  const targetDirectory = drawerTargetDir ?? activeTargetDir ?? '';

  useSyncCodeDrawerFileSelection({
    open,
    mode,
    targetDirectory: targetDirectory || null,
    filePath,
  });

  if (!open) {
    return null;
  }

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label="代码与改动走查抽屉"
      data-app-studio-code-drawer="true"
      data-code-drawer-mode={mode}
      className="absolute inset-e-0 inset-y-0 z-40 flex w-[min(780px,92vw)] max-w-full flex-col border-s border-border bg-background shadow-2xl"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-muted/30 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Icon name="code" className="size-4 shrink-0 text-primary" />
          <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-foreground">
            代码与改动抽屉
          </span>
          {filePath && mode === 'file' ? (
            <span
              title={filePath}
              className="min-w-0 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground"
            >
              {filePath}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div className="inline-flex items-center rounded-md border border-border/80 bg-background p-0.5">
            {MODE_LABELS.map((item) => (
              <button
                key={item.id}
                type="button"
                data-code-drawer-tab={item.id}
                onClick={() => openCodeDrawer({ mode: item.id })}
                className={cn(
                  'shrink-0 whitespace-nowrap rounded px-2 py-1 text-[0.6875rem] font-medium transition-colors',
                  mode === item.id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-code-drawer-close="true"
            aria-label="关闭代码抽屉"
            onClick={closeCodeDrawer}
            className="h-7 w-7 shrink-0"
          >
            <Icon name="close" className="size-4" />
          </Button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        {!runtimeApis || !targetDirectory ? (
          <div
            data-code-drawer-fallback="true"
            className="flex h-full flex-col items-start justify-start gap-2 p-4 text-xs text-muted-foreground"
          >
            <div className="flex items-center gap-2 font-medium text-foreground">
              <Icon name="file-code" className="size-4 text-primary" />
              <span>
                {mode === 'file'
                  ? filePath || '只读源文件视图'
                  : mode === 'diff'
                    ? '工作区 Diff 视图'
                    : '改动走查视图'}
              </span>
            </div>
            <div className="font-mono text-[0.6875rem] text-muted-foreground">
              工作区：{targetDirectory || '未选择工作区'}
            </div>
          </div>
        ) : (
          <ErrorBoundary>
            <React.Suspense
              fallback={
                <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                  <Icon name="loader-4" className="size-4 animate-spin" />
                  <span>正在加载代码视图...</span>
                </div>
              }
            >
              {mode === 'walkthrough' ? (
                <WalkthroughViewPlaceholderSafe directory={targetDirectory} visible={open} />
              ) : mode === 'diff' ? (
                <LazyDiffView
                  directory={targetDirectory}
                  visible={open}
                  showOpenInEditorAction
                  flushContent
                />
              ) : (
                <LazyFilesView visible={open} onCloseFile={closeCodeDrawer} />
              )}
            </React.Suspense>
          </ErrorBoundary>
        )}
      </div>
    </aside>
  );
};

const WalkthroughViewPlaceholderSafe: React.FC<{ directory: string; visible: boolean }> = ({
  directory,
  visible,
}) => <LazyWalkthroughView directory={directory} visible={visible} />;
