import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import type {
  StudioBaselineEntryV1,
  StudioBaselinesProjectionV1,
} from '@/lib/app-studio/apiSchemas';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';

interface DataBaselinesViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
};

const baselineKey = (entry: Pick<StudioBaselineEntryV1, 'module' | 'baseline_id' | 'version'>): string =>
  `${entry.module}/${entry.baseline_id}@${entry.version}`;

const DataBaselinesContent: React.FC<DataBaselinesViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const [catalog, setCatalog] = React.useState<StudioBaselinesProjectionV1 | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshTick, setRefreshTick] = React.useState(0);

  const [moduleInput, setModuleInput] = React.useState('base');
  const [baselineIdInput, setBaselineIdInput] = React.useState('seed0');
  const [versionInput, setVersionInput] = React.useState('1');
  const [sourceMode, setSourceMode] = React.useState<'live_db' | 'sql'>('live_db');
  const [dumpSqlInput, setDumpSqlInput] = React.useState('');
  const [creating, setCreating] = React.useState(false);
  const [createNotice, setCreateNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const [restoringKey, setRestoringKey] = React.useState<string | null>(null);
  const [restoreNotice, setRestoreNotice] = React.useState<{ ok: boolean; text: string } | null>(
    null,
  );

  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    appStudioApi
      .getBaselines(targetDirectory, sliceId ?? undefined, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setCatalog(res);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : '加载数据基线目录失败');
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

  const handleInitBaseline = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const mod = moduleInput.trim();
    const bid = baselineIdInput.trim();
    const ver = versionInput.trim();
    if (!mod || !bid || !ver) {
      setCreateNotice({ ok: false, text: 'module、baseline_id 和 version 均不能为空。' });
      return;
    }
    if (sourceMode === 'sql' && !dumpSqlInput.trim()) {
      setCreateNotice({ ok: false, text: '请填写可重定位 SQL 内容，或切换为从当前数据库导出。' });
      return;
    }

    setCreating(true);
    setCreateNotice(null);
    try {
      const res = await appStudioApi.initBaseline({
        targetDir: targetDirectory,
        sliceId: sliceId ?? undefined,
        module: mod,
        baselineId: bid,
        version: ver,
        exportLiveDb: sourceMode === 'live_db',
        dumpSql: sourceMode === 'sql' ? dumpSqlInput : undefined,
      });
      setCatalog(res.catalog);
      setCreateNotice({
        ok: true,
        text: `已封存基线 ${res.module}/${res.baseline_id}@v${res.version}（${
          res.exported_live_db ? '实时库导出' : 'SQL 导入'
        }）`,
      });
      if (sourceMode === 'sql') {
        setDumpSqlInput('');
      }
    } catch (err) {
      setCreateNotice({
        ok: false,
        text: err instanceof Error ? err.message : '准备基线失败',
      });
    } finally {
      setCreating(false);
    }
  };

  const handleRestoreBaseline = async (entry: StudioBaselineEntryV1) => {
    const key = baselineKey(entry);
    setRestoringKey(key);
    setRestoreNotice(null);
    try {
      const res = await appStudioApi.resetBaseline(targetDirectory, {
        module: entry.module,
        baselineId: entry.baseline_id,
        version: entry.version,
      });
      setRestoreNotice({
        ok: res.ok,
        text: res.ok
          ? `已恢复基线 ${entry.module}/${entry.baseline_id}@v${entry.version}（${res.mode} · 通过 ${res.checks_passed} 项校验）`
          : res.errors.join('；') || `恢复基线 ${entry.baseline_id} 失败`,
      });
    } catch (err) {
      setRestoreNotice({
        ok: false,
        text: err instanceof Error ? err.message : `恢复基线 ${entry.baseline_id} 失败`,
      });
    } finally {
      setRestoringKey(null);
    }
  };

  if (loading && !catalog) {
    return (
      <div
        data-baselines-view="true"
        className="flex h-full items-center justify-center gap-2 p-6 text-xs text-muted-foreground"
      >
        <Icon name="loader-4" className="size-4 animate-spin" />
        <span>正在加载数据基线目录...</span>
      </div>
    );
  }

  if (error && !catalog) {
    return (
      <div
        data-baselines-view="true"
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

  const baselines = catalog?.baselines ?? [];

  return (
    <div
      data-baselines-view="true"
      className="flex h-full min-h-0 flex-col overflow-y-auto bg-background p-4 [overflow-wrap:anywhere]"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        <section
          data-baselines-catalog-section="true"
          className="oc-tile rounded-xl p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted pb-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Icon name="archive-stack" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="typography-ui-label font-semibold text-foreground">
                已准备基线目录 ({baselines.length})
              </h3>
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 typography-micro font-medium text-foreground',
                )}
              >
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    catalog?.database_configured ? 'bg-[var(--status-success)]' : 'bg-[var(--status-warning)]',
                  )}
                />
                <span>{catalog?.database_configured ? '已配置数据库' : '未检测到数据库'}</span>
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {baselines.length > 0 && catalog?.catalog_path ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenFile(catalog.catalog_path)}
                  className="h-7 gap-1 whitespace-nowrap px-2.5 text-xs"
                >
                  <Icon name="file-code" className="size-3.5 text-muted-foreground" />
                  <span>catalog.json</span>
                </Button>
              ) : null}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="刷新基线目录"
                onClick={() => setRefreshTick((tick) => tick + 1)}
                className="h-7 w-7 shrink-0"
              >
                <Icon
                  name={loading ? 'loader-4' : 'refresh'}
                  className={cn('size-3.5', loading && 'animate-spin')}
                />
              </Button>
            </div>
          </div>

          {restoreNotice ? (
            <p
              role={restoreNotice.ok ? 'status' : 'alert'}
              data-baselines-restore-notice="true"
              className={cn(
                'mt-2.5 text-xs',
                restoreNotice.ok ? 'text-[var(--status-success-text)]' : 'text-[var(--status-error-text)]',
              )}
            >
              {restoreNotice.text}
            </p>
          ) : null}

          {baselines.length === 0 ? (
            <div className="mt-3 oc-tile rounded-lg p-4 text-center text-xs text-muted-foreground">
              <p>当前项目尚未在 `.fda/baselines/` 准备固定数据基线。</p>
              <p className="mt-1">
                按 AA 流程，请在下方提前准备并封存一组或多组基线（如 `base/seed0`），测试执行前按需恢复。
              </p>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-2.5">
              {baselines.map((entry) => {
                const key = baselineKey(entry);
                const isRestoring = restoringKey === key;
                return (
                  <article
                    key={key}
                    data-baseline-entry={key}
                    className="space-y-2 oc-tile-inset rounded-lg p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="font-mono typography-ui-label font-semibold text-foreground">
                          {entry.module}/{entry.baseline_id}
                        </span>
                        <span className="rounded bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
                          v{entry.version}
                        </span>
                        <span
                          data-baseline-integrity={entry.integrity_ok ? 'ok' : 'error'}
                          className="inline-flex items-center gap-1 rounded bg-muted/60 px-1.5 py-0.5 typography-micro font-medium text-foreground"
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              entry.integrity_ok ? 'bg-[var(--status-success)]' : 'bg-[var(--status-error)]',
                            )}
                          />
                          <span>{entry.integrity_ok ? 'SHA-256 完整' : '摘要异常'}</span>
                        </span>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={restoringKey !== null || !entry.integrity_ok}
                        data-baseline-restore={key}
                        onClick={() => void handleRestoreBaseline(entry)}
                        className="h-7 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs"
                      >
                        <Icon
                          name={isRestoring ? 'loader-4' : 'restart'}
                          className={cn(
                            'size-3.5 text-muted-foreground',
                            isRestoring && 'animate-spin',
                          )}
                        />
                        <span>恢复此基线</span>
                      </Button>
                    </div>

                    {entry.integrity_error ? (
                      <p role="alert" className="typography-micro text-[var(--status-error-text)]">
                        {entry.integrity_error}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 font-mono typography-micro text-muted-foreground tabular-nums">
                      <span title={entry.dump_sha256}>
                        dump: {entry.dump_sha256.slice(0, 12)} ({formatBytes(entry.dump_size_bytes)})
                      </span>
                      <span>schema: {entry.schema_id}</span>
                      <span>guarantees: {entry.guarantees.length}</span>
                      {entry.forbidden_checks.length > 0 ? (
                        <span>forbidden: {entry.forbidden_checks.length}</span>
                      ) : null}
                    </div>

                    {entry.guarantees.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 typography-micro">
                        {entry.guarantees.map((g) => (
                          <span
                            key={g.name}
                            title={g.description || g.name}
                            className="rounded-md bg-muted/40 px-2 py-0.5 font-mono text-foreground"
                          >
                            {g.name}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        data-baseline-open-profile={key}
                        onClick={() => handleOpenFile(entry.profile_path)}
                        className="inline-flex max-w-full items-center gap-1 typography-micro text-muted-foreground hover:text-foreground hover:underline"
                      >
                        <Icon name="file-code" className="size-3 shrink-0" />
                        <span className="truncate font-mono">{entry.profile_path}</span>
                      </button>
                      <button
                        type="button"
                        data-baseline-open-dump={key}
                        onClick={() => handleOpenFile(entry.dump_path)}
                        className="inline-flex max-w-full items-center gap-1 typography-micro text-muted-foreground hover:text-foreground hover:underline"
                      >
                        <Icon name="file-code" className="size-3 shrink-0" />
                        <span className="truncate font-mono">{entry.dump_path}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section
          data-baselines-init-section="true"
          className="oc-tile rounded-xl p-4"
        >
          <div className="flex items-center gap-2 border-b border-edge-muted pb-2.5">
            <Icon name="add" className="size-3.5 shrink-0 text-muted-foreground" />
            <h3 className="typography-ui-label font-semibold text-foreground">前置准备新基线</h3>
          </div>

          <form
            data-baselines-init-form="true"
            onSubmit={(event) => void handleInitBaseline(event)}
            className="mt-3 flex flex-col gap-3 text-xs"
          >
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="flex min-w-0 flex-[1_1_8rem] flex-col gap-1">
                <span className="typography-micro text-muted-foreground">模块 (module)</span>
                <input
                  type="text"
                  data-baseline-init-module="true"
                  value={moduleInput}
                  onChange={(event) => setModuleInput(event.target.value)}
                  placeholder="base"
                  className="h-7 w-full min-w-0 rounded border border-border bg-background px-2 font-mono text-xs"
                />
              </label>
              <label className="flex min-w-0 flex-[1_1_9rem] flex-col gap-1">
                <span className="typography-micro text-muted-foreground">基线名 (baseline_id)</span>
                <input
                  type="text"
                  data-baseline-init-id="true"
                  value={baselineIdInput}
                  onChange={(event) => setBaselineIdInput(event.target.value)}
                  placeholder="seed0"
                  className="h-7 w-full min-w-0 rounded border border-border bg-background px-2 font-mono text-xs"
                />
              </label>
              <label className="flex w-24 shrink-0 flex-col gap-1">
                <span className="typography-micro text-muted-foreground">版本</span>
                <input
                  type="text"
                  data-baseline-init-version="true"
                  value={versionInput}
                  onChange={(event) => setVersionInput(event.target.value)}
                  placeholder="1"
                  className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-0.5 oc-recessed rounded-lg p-0.5">
                <button
                  type="button"
                  data-baseline-source-mode="live_db"
                  aria-pressed={sourceMode === 'live_db'}
                  onClick={() => setSourceMode('live_db')}
                  className={cn(
                    'rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                    sourceMode === 'live_db'
                      ? 'oc-raised text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  从当前数据库导出快照
                </button>
                <button
                  type="button"
                  data-baseline-source-mode="sql"
                  aria-pressed={sourceMode === 'sql'}
                  onClick={() => setSourceMode('sql')}
                  className={cn(
                    'rounded px-2.5 py-1 typography-micro font-medium transition-colors',
                    sourceMode === 'sql'
                      ? 'oc-raised text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  导入可重定位 SQL
                </button>
              </div>
            </div>

            {sourceMode === 'sql' ? (
              <label className="flex flex-col gap-1">
                <span className="typography-micro text-muted-foreground">
                  可重定位 SQL 内容（禁止 CREATE/DROP DATABASE 与 \connect）
                </span>
                <textarea
                  rows={4}
                  data-baseline-init-sql="true"
                  value={dumpSqlInput}
                  onChange={(event) => setDumpSqlInput(event.target.value)}
                  placeholder="-- INSERT INTO ..."
                  className="w-full rounded border border-border bg-background p-2 font-mono text-xs"
                />
              </label>
            ) : null}

            <div className="flex items-center justify-end">
              <Button
                type="submit"
                size="sm"
                disabled={creating}
                data-baseline-init-submit="true"
                className="h-7 gap-1 whitespace-nowrap px-3 text-xs"
              >
                <Icon
                  name={creating ? 'loader-4' : 'check'}
                  className={cn('size-3.5', creating && 'animate-spin')}
                />
                <span>准备并封存基线</span>
              </Button>
            </div>

            {createNotice ? (
              <p
                role={createNotice.ok ? 'status' : 'alert'}
                data-baselines-init-notice="true"
                className={cn(
                  'text-xs',
                  createNotice.ok ? 'text-[var(--status-success-text)]' : 'text-[var(--status-error-text)]',
                )}
              >
                {createNotice.text}
              </p>
            ) : null}
          </form>
        </section>
      </div>
    </div>
  );
};

export const DataBaselinesView: React.FC<DataBaselinesViewProps> = ({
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
    <DataBaselinesContent
      key={`${runtimeKey}::${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
