import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import type { StudioKbProjectionV1 } from '@/lib/app-studio/apiSchemas';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';

interface KnowledgeBaseViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

const FILE_CATEGORY_LABEL: { [key: string]: string } = {
  index: '索引',
  domain: '领域规范',
  ui_map: 'UI 映射',
  memory: '情景记忆',
  generated: '生成产物',
  other: '其他',
};

const SEVERITY_DOT_CLASS: { [key: string]: string } = {
  critical: 'bg-[var(--status-error)]',
  high: 'bg-[var(--status-warning)]',
  medium: 'bg-[var(--status-info)]',
};

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
};

const KnowledgeBaseContent: React.FC<KnowledgeBaseViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const [kb, setKb] = React.useState<StudioKbProjectionV1 | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [syncing, setSyncing] = React.useState(false);
  const [syncNotice, setSyncNotice] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    appStudioApi
      .getKnowledgeBase(targetDirectory, sliceId ?? undefined, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setKb(res);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : '加载知识库失败');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [refreshTick, sliceId, targetDirectory]);

  const handleOpenFile = (filePath: string) => {
    const cleaned = filePath.trim();
    if (!cleaned) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleaned,
      targetDirectory,
    });
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncNotice(null);
    try {
      const res = await appStudioApi.syncKnowledgeBase(targetDirectory, sliceId ?? undefined);
      setKb(res.kb);
      const driftNote =
        res.sync.ui_map_drift.length > 0
          ? `，检测到 ${res.sync.ui_map_drift.length} 项 UI 映射漂移`
          : '';
      setSyncNotice({
        ok: true,
        text: `同步完成（${res.sync.status} · ${res.sync.routes_count} 接口 · ${res.sync.tables_count} 表${driftNote}）`,
      });
    } catch (err) {
      setSyncNotice({
        ok: false,
        text: err instanceof Error ? err.message : '同步知识库失败',
      });
    } finally {
      setSyncing(false);
    }
  };

  if (loading && !kb) {
    return (
      <div
        data-kb-view="true"
        className="flex h-full items-center justify-center gap-2 p-6 text-xs text-muted-foreground"
      >
        <Icon name="loader-4" className="size-4 animate-spin" />
        <span>正在加载项目知识库...</span>
      </div>
    );
  }

  if (error && !kb) {
    return (
      <div
        data-kb-view="true"
        className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground"
      >
        <Icon name="error-warning" className="size-6 text-[var(--status-error-text)]" />
        <p className="text-[var(--status-error-text)]">{error}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setRefreshTick((tick) => tick + 1)}
          className="h-7 px-2.5 text-xs"
        >
          重试
        </Button>
      </div>
    );
  }

  return (
    <div
      data-kb-view="true"
      className="flex h-full min-h-0 flex-col overflow-y-auto bg-background p-4 [overflow-wrap:anywhere]"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        <section
          data-kb-summary-section="true"
          className="oc-tile rounded-xl p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted pb-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Icon name="book-open" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="truncate typography-ui-label font-semibold text-foreground">
                {kb?.project || '项目知识库 (KB v2)'}
              </h3>
              {kb?.initialized && kb.lint ? (
                <span
                  data-kb-lint-badge={kb.lint.valid ? 'valid' : 'invalid'}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 typography-micro font-medium text-foreground"
                >
                  <span
                    className={cn(
                      'size-1.5 shrink-0 rounded-full',
                      kb.lint.valid ? 'bg-[var(--status-success)]' : 'bg-[var(--status-error)]',
                    )}
                  />
                  <span>
                    {kb.lint.valid ? 'Lint 通过' : `Lint ${kb.lint.errors.length} 项错误`}
                  </span>
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {kb?.initialized ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-kb-open-index="true"
                  onClick={() => handleOpenFile(kb.index_path)}
                  className="h-7 gap-1 whitespace-nowrap px-2.5 text-xs"
                >
                  <Icon name="file-code" className="size-3.5 text-muted-foreground" />
                  <span>查看 INDEX</span>
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={syncing || !kb?.initialized}
                data-kb-sync-button="true"
                onClick={() => void handleSync()}
                className="h-7 gap-1 whitespace-nowrap px-2.5 text-xs"
              >
                <Icon
                  name={syncing ? 'loader-4' : 'refresh'}
                  className={cn('size-3.5 text-muted-foreground', syncing && 'animate-spin')}
                />
                <span>同步知识库</span>
              </Button>
            </div>
          </div>

          {!kb?.initialized ? (
            <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">
              <p>
                当前工作区尚未初始化知识库索引（<code>{kb?.index_path ?? 'knowledge/INDEX.yaml'}</code>）。
              </p>
              <p>可通过 CLI 运行 `fda kb init` 或完成一次需求澄清后自动生成。</p>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {kb.architecture_summary ? (
                <p className="text-xs leading-relaxed text-foreground/90">
                  {kb.architecture_summary}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 typography-micro text-muted-foreground tabular-nums">
                <span>领域模块: {kb.domains.length}</span>
                <span>全局不变量: {kb.global_invariants.length}</span>
                <span>知识文件: {kb.files.length}</span>
                {kb.generated_defs_digest ? (
                  <span
                    title={kb.generated_defs_digest}
                    className="max-w-full truncate rounded-md bg-muted/60 px-1.5 py-0.5 font-mono"
                  >
                    defs: {kb.generated_defs_digest.slice(0, 12)}
                  </span>
                ) : null}
              </div>

              {kb.lint && (kb.lint.errors.length > 0 || kb.lint.warnings.length > 0) ? (
                <div className="space-y-1 rounded-md bg-muted/40 p-2.5 typography-micro">
                  {kb.lint.errors.map((msg) => (
                    <div key={`err-${msg}`} className="text-[var(--status-error-text)]">
                      错误: {msg}
                    </div>
                  ))}
                  {kb.lint.warnings.map((msg) => (
                    <div key={`warn-${msg}`} className="text-amber-600">
                      警告: {msg}
                    </div>
                  ))}
                </div>
              ) : null}

              {kb.shared_capabilities.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 typography-micro">
                  <span className="text-muted-foreground">共享能力:</span>
                  {kb.shared_capabilities.map((cap) => (
                    <span
                      key={cap}
                      className="rounded-md bg-muted/60 px-2 py-0.5 font-mono text-foreground"
                    >
                      {cap}
                    </span>
                  ))}
                </div>
              ) : null}

              {kb.global_invariants.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="typography-micro font-semibold text-muted-foreground">
                    全局不变量 ({kb.global_invariants.length})
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {kb.global_invariants.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-start gap-2 rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-xs"
                      >
                        <span
                          className={cn(
                            'mt-1.5 size-1.5 shrink-0 rounded-full',
                            SEVERITY_DOT_CLASS[inv.severity] ?? 'bg-muted-foreground',
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <span className="font-mono typography-micro font-medium text-muted-foreground">
                            {inv.id}
                          </span>
                          <p className="mt-0.5 text-xs text-foreground">{inv.statement}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {syncNotice ? (
            <p
              role={syncNotice.ok ? 'status' : 'alert'}
              data-kb-sync-notice="true"
              className={cn(
                'mt-2.5 text-xs',
                syncNotice.ok ? 'text-[var(--status-success-text)]' : 'text-[var(--status-error-text)]',
              )}
            >
              {syncNotice.text}
            </p>
          ) : null}
        </section>

        {kb?.initialized ? (
          <section
            data-kb-domains-section="true"
            className="oc-tile rounded-xl p-4"
          >
            <div className="flex items-center justify-between border-b border-edge-muted pb-2.5">
              <div className="flex items-center gap-2">
                <Icon name="folder" className="size-3.5 shrink-0 text-muted-foreground" />
                <h3 className="typography-ui-label font-semibold text-foreground">
                  领域知识 ({kb.domains.length})
                </h3>
              </div>
            </div>

            {kb.domains.length === 0 ? (
              <p className="mt-3 text-xs text-muted-foreground">暂无已登记的领域规范。</p>
            ) : (
              <div className="mt-3 flex flex-col gap-3">
                {kb.domains.map((domain) => (
                  <article
                    key={domain.id}
                    data-kb-domain={domain.id}
                    className="space-y-2 oc-tile-inset rounded-lg p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono typography-ui-label font-semibold text-foreground">
                          {domain.id}
                        </span>
                        <span className="truncate text-xs text-muted-foreground">
                          {domain.summary}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenFile(domain.spec_path)}
                        className="shrink-0 typography-micro text-muted-foreground hover:text-foreground hover:underline"
                      >
                        查看 Spec
                      </button>
                    </div>

                    {domain.responsibilities.length > 0 ? (
                      <ul className="list-disc space-y-0.5 ps-4 text-xs text-foreground/90">
                        {domain.responsibilities.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    ) : null}

                    {domain.invariants.length > 0 ? (
                      <div className="space-y-1">
                        <div className="typography-micro font-medium text-muted-foreground">
                          领域不变量 ({domain.invariants.length})
                        </div>
                        {domain.invariants.map((inv) => (
                          <div
                            key={inv.id}
                            className="flex items-start gap-2 rounded bg-muted/30 px-2 py-1 text-xs"
                          >
                            <span
                              className={cn(
                                'mt-1.5 size-1.5 shrink-0 rounded-full',
                                SEVERITY_DOT_CLASS[inv.severity] ?? 'bg-muted-foreground',
                              )}
                            />
                            <div className="min-w-0 flex-1">
                              <span className="font-mono typography-micro text-muted-foreground">
                                {inv.id}:
                              </span>{' '}
                              <span className="text-foreground">{inv.statement}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {domain.decisions.length > 0 ? (
                      <div className="space-y-1">
                        <div className="typography-micro font-medium text-muted-foreground">
                          架构决策 ({domain.decisions.length})
                        </div>
                        <ul className="list-disc space-y-0.5 ps-4 typography-micro text-muted-foreground">
                          {domain.decisions.map((dec) => (
                            <li key={dec}>{dec}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {domain.code_paths.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {domain.code_paths.map((codePath) => (
                          <button
                            key={codePath}
                            type="button"
                            onClick={() => handleOpenFile(codePath)}
                            className="inline-flex max-w-full items-center gap-1 rounded-md border border-border/60 bg-muted/20 px-2 py-0.5 font-mono typography-micro text-foreground transition-colors hover:bg-interactive-hover"
                          >
                            <Icon
                              name="file-code"
                              className="size-3 shrink-0 text-muted-foreground"
                            />
                            <span className="truncate">{codePath}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {kb && kb.files.length > 0 ? (
          <section
            data-kb-files-section="true"
            className="oc-tile rounded-xl p-4"
          >
            <div className="flex items-center justify-between border-b border-edge-muted pb-2.5">
              <div className="flex items-center gap-2">
                <Icon name="file-text" className="size-3.5 shrink-0 text-muted-foreground" />
                <h3 className="typography-ui-label font-semibold text-foreground">
                  知识库文件 ({kb.files.length})
                </h3>
              </div>
            </div>
            <div className="mt-3 flex flex-col gap-1.5">
              {kb.files.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  data-kb-file={file.path}
                  onClick={() => handleOpenFile(file.path)}
                  className="flex w-full items-center justify-between gap-2 rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-start text-xs transition-colors hover:bg-interactive-hover"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="shrink-0 rounded bg-muted/60 px-1.5 py-0.5 typography-micro text-muted-foreground">
                      {FILE_CATEGORY_LABEL[file.category] ?? file.category}
                    </span>
                    <span className="truncate font-mono typography-micro text-foreground">
                      {file.path}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono typography-micro text-muted-foreground tabular-nums">
                    {formatBytes(file.size_bytes)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
};

export const KnowledgeBaseView: React.FC<KnowledgeBaseViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <KnowledgeBaseContent
      key={`${runtimeKey}::${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
