import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import type {
  EgressGuardMode,
  StudioComponentItemV1,
  StudioComponentKind,
  StudioComponentsPayloadV1,
} from '@/lib/app-studio/apiSchemas';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import {
  attachContextToChat,
  buildComponentDraftPayload,
  stripLineSuffix,
} from './chatContextBridge';

export interface ComponentKindNavMeta {
  kind: StudioComponentKind;
  label: string;
  icon: IconName;
}

// oxlint-disable-next-line react/only-export-components -- shared nav metadata tightly coupled with ComponentKindExplorerView
export const COMPONENT_KIND_NAV_META: ReadonlyArray<ComponentKindNavMeta> = [
  { kind: 'http', label: '外部 HTTP', icon: 'external-link' },
  { kind: 'email', label: '邮件 (SMTP)', icon: 'mail' },
  { kind: 'mq', label: '消息队列 (MQ)', icon: 'send-plane-2' },
  { kind: 'redis', label: 'Redis 缓存', icon: 'cpu' },
  { kind: 'storage', label: '对象存储', icon: 'hard-drive-2' },
];

const KIND_META_BY_ID = new Map<StudioComponentKind, ComponentKindNavMeta>(
  COMPONENT_KIND_NAV_META.map((entry) => [entry.kind, entry]),
);

const HTTP_METHOD_BADGE_MAP = new Map<string, string>([
  ['GET', 'bg-muted/70 text-emerald-700 dark:text-emerald-400'],
  ['POST', 'bg-muted/70 text-sky-700 dark:text-sky-400'],
  ['PUT', 'bg-muted/70 text-amber-700 dark:text-amber-400'],
  ['PATCH', 'bg-muted/70 text-amber-700 dark:text-amber-400'],
  ['DELETE', 'bg-muted/70 text-rose-700 dark:text-rose-400'],
]);

const DIRECTION_BADGE_MAP = new Map<string, string>([
  ['PUB', 'bg-muted/70 text-sky-700 dark:text-sky-400'],
  ['SUB', 'bg-muted/70 text-emerald-700 dark:text-emerald-400'],
  ['READ', 'bg-muted/70 text-emerald-700 dark:text-emerald-400'],
  ['WRITE', 'bg-muted/70 text-amber-700 dark:text-amber-400'],
  ['SMTP', 'bg-muted/70 text-sky-700 dark:text-sky-400'],
]);

export interface ComponentKindExplorerViewProps {
  kind: StudioComponentKind;
  targetDirectory: string;
  sliceId: string | null;
  status: 'idle' | 'loading' | 'loaded' | 'error';
  data: StudioComponentsPayloadV1 | null;
  error: string | null;
  onRefresh: () => void;
}

function formatEgressGuardLabel(mode: EgressGuardMode): string {
  switch (mode) {
    case 'block_unmocked':
      return 'Egress: 拦截未 Mock';
    case 'warn':
      return 'Egress: 警告';
    case 'off':
      return 'Egress: 关闭';
  }
}

function resolveCompactBadge(item: StudioComponentItemV1): { label: string; className: string } {
  switch (item.kind) {
    case 'http': {
      const bindingMethod = item.mock_binding?.method?.trim();
      const rawMethod =
        bindingMethod && bindingMethod !== '*'
          ? bindingMethod.toUpperCase()
          : item.operation.trim().toUpperCase();
      const label = rawMethod || 'HTTP';
      return {
        label,
        className: HTTP_METHOD_BADGE_MAP.get(label) ?? 'bg-muted/60 text-muted-foreground',
      };
    }
    case 'email':
      return {
        label: 'SMTP',
        className: DIRECTION_BADGE_MAP.get('SMTP') ?? 'bg-muted/60 text-muted-foreground',
      };
    case 'mq': {
      const label = item.direction === 'subscribe' ? 'SUB' : 'PUB';
      return {
        label,
        className: DIRECTION_BADGE_MAP.get(label) ?? 'bg-muted/60 text-muted-foreground',
      };
    }
    case 'redis':
    case 'storage': {
      const label =
        item.direction === 'read'
          ? 'READ'
          : item.direction === 'write'
            ? 'WRITE'
            : item.operation.trim().toUpperCase() || item.kind.toUpperCase();
      return {
        label,
        className: DIRECTION_BADGE_MAP.get(label) ?? 'bg-muted/60 text-muted-foreground',
      };
    }
  }
}

function resolvePrimaryLabel(item: StudioComponentItemV1): string {
  switch (item.kind) {
    case 'http':
      return item.effective_url_pattern || item.url_pattern || item.target || item.id;
    case 'mq':
      return item.effective_topic || item.topic || item.target || item.id;
    case 'redis':
      return item.effective_key_template || item.key_template || item.target || item.id;
    case 'email':
    case 'storage':
      return item.target || item.id;
  }
}

function formatSourceLocation(sourceFile: string, line: number): string {
  const cleaned = stripLineSuffix(sourceFile);
  return cleaned ? `${cleaned}:${line}` : '';
}

function renderTemplateWithPlaceholders(template: string): React.ReactNode {
  if (!template) {
    return <span className="text-muted-foreground">-</span>;
  }
  const parts = template.split(/(\{[^}]+\})/g);
  return (
    <span className="inline-flex flex-wrap items-center gap-0.5 font-mono text-xs text-foreground">
      {parts.map((part, index) => {
        if (!part) return null;
        if (part.startsWith('{') && part.endsWith('}') && part.length > 2) {
          return (
            <span
              key={`${index}:${part}`}
              data-template-param={part}
              className="rounded bg-muted/70 px-1 py-0.5 font-mono text-foreground"
            >
              {part}
            </span>
          );
        }
        return <span key={`${index}:${part}`}>{part}</span>;
      })}
    </span>
  );
}

interface MetaRowProps {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}

const MetaRow: React.FC<MetaRowProps> = ({ label, value, mono = false }) => (
  <div className="flex flex-col gap-0.5">
    <span className="text-[0.6875rem] font-medium text-muted-foreground">{label}</span>
    <span className={cn('break-all text-xs text-foreground', mono && 'font-mono')}>
      {value || <span className="text-muted-foreground">-</span>}
    </span>
  </div>
);

const ComponentKindExplorerContent: React.FC<ComponentKindExplorerViewProps> = ({
  kind,
  targetDirectory,
  status,
  data,
  error,
  onRefresh,
}) => {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [lastPinnedHint, setLastPinnedHint] = React.useState<string | null>(null);

  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const meta = KIND_META_BY_ID.get(kind) ?? COMPONENT_KIND_NAV_META[0];

  const kindItems = React.useMemo(
    () => (data?.items ?? []).filter((item) => item.kind === kind),
    [data, kind],
  );

  const filteredItems = React.useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return kindItems;
    return kindItems.filter((item) => {
      const haystacks = [
        item.id,
        item.business_name,
        item.description,
        item.target,
        item.source_file,
        item.operation,
        item.enclosing_symbol,
        item.effective_url_pattern,
        item.effective_topic,
        item.effective_key_template,
        item.payload_model,
      ];
      return haystacks.some((val) => val.toLowerCase().includes(needle));
    });
  }, [kindItems, searchQuery]);

  const activeItem = React.useMemo(() => {
    if (filteredItems.length === 0) return null;
    return filteredItems.find((item) => item.id === selectedId) ?? filteredItems[0];
  }, [filteredItems, selectedId]);

  const handleOpenSource = (sourceFile: string) => {
    const cleanedPath = stripLineSuffix(sourceFile);
    if (!cleanedPath) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleanedPath,
      targetDirectory,
    });
  };

  const handleAttachItem = (item: StudioComponentItemV1) => {
    const hint = attachContextToChat(targetDirectory, buildComponentDraftPayload(item));
    setLastPinnedHint(hint);
  };

  const handleAttachField = (
    item: StudioComponentItemV1,
    field: { name: string; type?: string; required?: boolean; sample?: string },
  ) => {
    const hint = attachContextToChat(targetDirectory, buildComponentDraftPayload(item, field));
    setLastPinnedHint(hint);
  };

  const showEgressBadge = Boolean(data && (kind === 'http' || kind === 'email'));
  const sandboxDisabled = Boolean(showEgressBadge && data?.sandbox_enabled === false);

  return (
    <div
      data-component-explorer-view={kind}
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Icon name={meta.icon} className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate text-xs font-semibold text-foreground">{meta.label}</span>
          <span className="rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground tabular-nums">
            {filteredItems.length} 项
          </span>
          <div className="relative flex items-center">
            <Icon
              name="search"
              className="pointer-events-none absolute inset-s-2 size-3.5 text-muted-foreground"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜索路径 / 名称 / 文件..."
              aria-label={`搜索${meta.label}`}
              className="h-7 w-48 rounded-md border border-border/80 bg-background pe-2 ps-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {showEgressBadge && data ? (
            <span
              data-component-egress-badge="true"
              className="rounded-md bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground"
            >
              {formatEgressGuardLabel(data.egress_guard)}
            </span>
          ) : null}

          {sandboxDisabled ? (
            <span
              data-component-sandbox-disabled-badge="true"
              className="rounded-md bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium text-amber-700 dark:text-amber-400"
            >
              沙盒已关闭
            </span>
          ) : null}

          {lastPinnedHint ? (
            <span
              role="status"
              data-component-pinned-hint="true"
              className="max-w-64 truncate rounded-md bg-muted/50 px-2 py-0.5 text-[0.6875rem] text-foreground"
              title={lastPinnedHint}
            >
              {lastPinnedHint}
            </span>
          ) : null}

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`刷新${meta.label}`}
            onClick={onRefresh}
            className="h-7 w-7 shrink-0"
          >
            <Icon
              name={status === 'loading' ? 'loader-4' : 'refresh'}
              className={cn('size-3.5', status === 'loading' && 'animate-spin')}
            />
          </Button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="m-3 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="@container/components flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden @[560px]/components:flex-row">
          <aside className="max-h-52 w-full shrink-0 space-y-1 overflow-y-auto border-b border-border/60 bg-muted/10 p-2 @[560px]/components:max-h-none @[560px]/components:w-60 @[560px]/components:border-b-0 @[560px]/components:border-e">
          {status === 'loading' && filteredItems.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>正在扫描组件契约...</span>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs text-muted-foreground">
              {searchQuery.trim() ? '没有匹配筛选条件的组件项。' : `当前工作区未检测到${meta.label}调用。`}
            </div>
          ) : (
            filteredItems.map((item) => {
              const selected = activeItem?.id === item.id;
              const badge = resolveCompactBadge(item);
              const primaryLabel = resolvePrimaryLabel(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  data-component-item={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    'flex w-full flex-col gap-1 rounded-md px-2.5 py-1.5 text-start transition-colors',
                    selected
                      ? 'bg-interactive-selection text-foreground'
                      : 'hover:bg-interactive-hover',
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        'rounded-md px-1.5 py-0.5 font-mono text-[0.625rem] font-semibold',
                        badge.className,
                      )}
                    >
                      {badge.label}
                    </span>
                    {item.mock_binding ? (
                      <span
                        data-component-mock-status="true"
                        className="rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.625rem] text-muted-foreground"
                      >
                        {item.mock_binding.enabled
                          ? sandboxDisabled
                            ? '全局沙盒已关闭'
                            : 'Mock 已启用'
                          : 'Mock 禁用'}
                      </span>
                    ) : null}
                  </div>
                  <span className="truncate font-mono text-[0.6875rem] font-medium text-foreground">
                    {primaryLabel}
                  </span>
                  {item.business_name ? (
                    <span className="truncate text-[0.6875rem] text-muted-foreground">
                      {item.business_name}
                    </span>
                  ) : null}
                  {item.source_file ? (
                    <span className="truncate font-mono text-[0.625rem] text-muted-foreground">
                      {formatSourceLocation(item.source_file, item.line)}
                    </span>
                  ) : null}
                </button>
              );
            })
          )}
        </aside>

        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto p-4">
          {!activeItem ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              从左侧选择一个组件项以查看离线契约与源码上下文。
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border/70 bg-muted/20 p-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 font-mono text-xs font-semibold',
                        resolveCompactBadge(activeItem).className,
                      )}
                    >
                      {resolveCompactBadge(activeItem).label}
                    </span>
                    <span className="text-sm font-semibold text-foreground">
                      {activeItem.business_name || activeItem.id}
                    </span>
                  </div>
                  <code className="font-mono text-[0.6875rem] text-muted-foreground">
                    {activeItem.id}
                  </code>
                  {activeItem.source_file ? (
                    <div className="pt-0.5">
                      <button
                        type="button"
                        data-component-open-source="true"
                        onClick={() => handleOpenSource(activeItem.source_file)}
                        className="inline-flex items-center gap-1 rounded font-mono text-[0.6875rem] text-muted-foreground transition-colors hover:text-foreground hover:underline"
                      >
                        <Icon name="file-code" className="size-3 shrink-0" />
                        <span>{formatSourceLocation(activeItem.source_file, activeItem.line)}</span>
                      </button>
                    </div>
                  ) : null}
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-component-attach-chat="true"
                  onClick={() => handleAttachItem(activeItem)}
                  className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
                >
                  <Icon name="chat-forward" className="size-3.5 shrink-0 text-muted-foreground" />
                  <span>引用到对话</span>
                </Button>
              </div>

              {activeItem.kind === 'http' ? (
                <>
                  <section className="space-y-2 rounded-lg border border-border/70 p-3">
                    <h4 className="text-xs font-semibold text-foreground">端点契约</h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <MetaRow
                        label="URL Pattern / 目标"
                        value={
                          activeItem.effective_url_pattern ||
                          activeItem.url_pattern ||
                          activeItem.target
                        }
                        mono
                      />
                      <MetaRow
                        label="Base URL 环境变量"
                        value={
                          activeItem.base_url_env || activeItem.mock_binding?.base_url_env || '-'
                        }
                        mono
                      />
                      <MetaRow label="操作 (Operation)" value={activeItem.operation} mono />
                      <MetaRow
                        label="所在符号 (Symbol)"
                        value={activeItem.enclosing_symbol}
                        mono
                      />
                    </div>
                    {activeItem.description ? (
                      <MetaRow label="说明" value={activeItem.description} />
                    ) : null}
                  </section>

                  <section className="space-y-2 rounded-lg border border-border/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-foreground">Mock 绑定</h4>
                      {activeItem.mock_binding ? (
                        <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted-foreground">
                          {activeItem.mock_binding.binding_key}
                        </span>
                      ) : null}
                    </div>
                    {!activeItem.mock_binding ? (
                      <p className="text-xs text-muted-foreground">
                        未配置 Mock 绑定（可在 Mock 沙盒中配置）
                      </p>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          <MetaRow
                            label="启用状态"
                            value={
                              activeItem.mock_binding.enabled
                                ? sandboxDisabled
                                  ? '全局沙盒已关闭'
                                  : '已启用'
                                : '已禁用'
                            }
                          />
                          <MetaRow
                            label="默认状态码"
                            value={String(activeItem.mock_binding.default_status)}
                            mono
                          />
                          <MetaRow
                            label="默认行为"
                            value={activeItem.mock_binding.default_behavior}
                            mono
                          />
                          <MetaRow
                            label="延迟"
                            value={`${activeItem.mock_binding.latency_ms} ms`}
                            mono
                          />
                        </div>

                        {activeItem.mock_binding.response_fields.length > 0 ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[0.6875rem] font-medium text-muted-foreground">
                                Mock 响应字段（点击行可引用到对话）
                              </span>
                            </div>
                            <div className="min-w-0 overflow-x-auto rounded-md border border-border/70">
                              <table className="w-full border-collapse text-start text-xs">
                                <thead className="bg-muted/40 text-[0.6875rem] text-muted-foreground">
                                  <tr>
                                    <th className="px-2.5 py-1.5 text-start font-medium">字段</th>
                                    <th className="px-2.5 py-1.5 text-start font-medium">类型</th>
                                    <th className="px-2.5 py-1.5 text-start font-medium">示例值</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border/50">
                                  {activeItem.mock_binding.response_fields.map((field) => (
                                    <tr
                                      key={field.name}
                                      tabIndex={0}
                                      data-component-response-field-row={field.name}
                                      onClick={() =>
                                        handleAttachField(activeItem, {
                                          name: field.name,
                                          type: field.type,
                                          sample: field.sample,
                                        })
                                      }
                                      onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                          event.preventDefault();
                                          handleAttachField(activeItem, {
                                            name: field.name,
                                            type: field.type,
                                            sample: field.sample,
                                          });
                                        }
                                      }}
                                      className="cursor-pointer transition-colors hover:bg-interactive-hover focus-visible:bg-interactive-hover focus-visible:outline-none"
                                    >
                                      <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-foreground">
                                        {field.name}
                                      </td>
                                      <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                                        {field.type}
                                      </td>
                                      <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                                        {field.sample || '-'}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </section>
                </>
              ) : null}

              {activeItem.kind === 'email' ? (
                <>
                  <section className="space-y-2 rounded-lg border border-border/70 p-3">
                    <h4 className="text-xs font-semibold text-foreground">邮件契约</h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <MetaRow label="目标 / 模板" value={activeItem.target} mono />
                      <MetaRow label="操作 (Operation)" value={activeItem.operation} mono />
                      <MetaRow
                        label="所在符号 (Symbol)"
                        value={activeItem.enclosing_symbol}
                        mono
                      />
                    </div>
                    {activeItem.description ? (
                      <MetaRow label="说明" value={activeItem.description} />
                    ) : null}
                  </section>

                  <section className="space-y-2 rounded-lg border border-border/70 p-3">
                    <h4 className="text-xs font-semibold text-foreground">SMTP Mock 绑定</h4>
                    {!activeItem.mock_binding ? (
                      <p className="text-xs text-muted-foreground">
                        未配置 SMTP Mock 绑定（可在 Mock 沙盒中配置）
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <MetaRow
                          label="SMTP Host 环境变量"
                          value={activeItem.mock_binding.smtp_host_env}
                          mono
                        />
                        <MetaRow
                          label="SMTP Port 环境变量"
                          value={activeItem.mock_binding.smtp_port_env}
                          mono
                        />
                        <MetaRow
                          label="启用状态"
                          value={
                            activeItem.mock_binding.enabled
                              ? sandboxDisabled
                                ? '全局沙盒已关闭'
                                : '已启用'
                              : '已禁用'
                          }
                        />
                        <MetaRow
                          label="默认行为"
                          value={activeItem.mock_binding.default_behavior}
                          mono
                        />
                        <MetaRow
                          label="延迟"
                          value={`${activeItem.mock_binding.latency_ms} ms`}
                          mono
                        />
                      </div>
                    )}
                  </section>
                </>
              ) : null}

              {activeItem.kind === 'mq' ? (
                <>
                  <section className="space-y-2 rounded-lg border border-border/70 p-3">
                    <h4 className="text-xs font-semibold text-foreground">消息通道契约</h4>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <MetaRow
                        label="方向 (Direction)"
                        value={activeItem.direction === 'subscribe' ? 'SUB (订阅)' : 'PUB (发布)'}
                      />
                      <MetaRow
                        label="Topic / Queue"
                        value={activeItem.effective_topic || activeItem.topic || activeItem.target}
                        mono
                      />
                      <MetaRow label="Target / Broker" value={activeItem.target} mono />
                      <MetaRow label="Payload 模型" value={activeItem.payload_model} mono />
                      <MetaRow
                        label="所在符号 (Symbol)"
                        value={activeItem.enclosing_symbol}
                        mono
                      />
                    </div>
                    {activeItem.description ? (
                      <MetaRow label="说明" value={activeItem.description} />
                    ) : null}
                  </section>

                  <section className="space-y-2 rounded-lg border border-border/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-foreground">Payload 字段表</h4>
                      {activeItem.payload_fields.length > 0 ? (
                        <span className="text-[0.6875rem] text-muted-foreground">
                          点击任意字段行引用到对话
                        </span>
                      ) : null}
                    </div>
                    {activeItem.payload_fields.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {activeItem.payload_model
                          ? `未解析到模型 ${activeItem.payload_model} 的字段定义。`
                          : '未声明 Payload 模型'}
                      </p>
                    ) : (
                      <div className="min-w-0 overflow-x-auto rounded-md border border-border/70">
                        <table className="w-full border-collapse text-start text-xs">
                          <thead className="bg-muted/40 text-[0.6875rem] text-muted-foreground">
                            <tr>
                              <th className="px-2.5 py-1.5 text-start font-medium">字段</th>
                              <th className="px-2.5 py-1.5 text-start font-medium">类型</th>
                              <th className="px-2.5 py-1.5 text-start font-medium">必填</th>
                              <th className="px-2.5 py-1.5 text-start font-medium">默认值</th>
                              <th className="px-2.5 py-1.5 text-start font-medium">约束</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {activeItem.payload_fields.map((field) => (
                              <tr
                                key={field.name}
                                tabIndex={0}
                                data-component-field-row={field.name}
                                onClick={() =>
                                  handleAttachField(activeItem, {
                                    name: field.name,
                                    type: field.type,
                                    required: field.required,
                                  })
                                }
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault();
                                    handleAttachField(activeItem, {
                                      name: field.name,
                                      type: field.type,
                                      required: field.required,
                                    });
                                  }
                                }}
                                className="cursor-pointer transition-colors hover:bg-interactive-hover focus-visible:bg-interactive-hover focus-visible:outline-none"
                              >
                                <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-foreground">
                                  {field.name}
                                </td>
                                <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                                  {field.type}
                                </td>
                                <td className="px-2.5 py-1.5 text-[0.6875rem]">
                                  {field.required ? (
                                    <span className="font-medium text-rose-600 dark:text-rose-400">
                                      必填
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground">可选</span>
                                  )}
                                </td>
                                <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                                  {field.default ?? '-'}
                                </td>
                                <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                                  {field.constraints.length > 0
                                    ? field.constraints.join(', ')
                                    : '-'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </>
              ) : null}

              {activeItem.kind === 'redis' ? (
                <section className="space-y-3 rounded-lg border border-border/70 p-3">
                  <h4 className="text-xs font-semibold text-foreground">Redis Key 模板契约</h4>
                  <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-2">
                    {renderTemplateWithPlaceholders(
                      activeItem.effective_key_template ||
                        activeItem.key_template ||
                        activeItem.target,
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <MetaRow label="角色 (Role)" value={activeItem.role} mono />
                    <MetaRow label="操作 (Operation)" value={activeItem.operation} mono />
                    <MetaRow label="Target" value={activeItem.target} mono />
                    <MetaRow
                      label="所在符号 (Symbol)"
                      value={activeItem.enclosing_symbol}
                      mono
                    />
                  </div>
                  {activeItem.description ? (
                    <MetaRow label="说明" value={activeItem.description} />
                  ) : null}
                  <p className="text-[0.6875rem] text-muted-foreground">
                    当前展示离线代码契约；运行态实时键值浏览将在后续版本接入
                  </p>
                </section>
              ) : null}

              {activeItem.kind === 'storage' ? (
                <section className="space-y-3 rounded-lg border border-border/70 p-3">
                  <h4 className="text-xs font-semibold text-foreground">Bucket / 路径前缀契约</h4>
                  <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-2">
                    {renderTemplateWithPlaceholders(activeItem.target)}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <MetaRow label="操作 (Operation)" value={activeItem.operation} mono />
                    <MetaRow label="角色 (Role)" value={activeItem.role} mono />
                    <MetaRow label="Target" value={activeItem.target} mono />
                    <MetaRow
                      label="所在符号 (Symbol)"
                      value={activeItem.enclosing_symbol}
                      mono
                    />
                  </div>
                  {activeItem.description ? (
                    <MetaRow label="说明" value={activeItem.description} />
                  ) : null}
                </section>
              ) : null}

              {activeItem.code_snippet.trim() ? (
                <section className="space-y-2 rounded-lg border border-border/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-foreground">源码上下文</h4>
                    {activeItem.source_file ? (
                      <span className="font-mono text-[0.6875rem] text-muted-foreground">
                        {formatSourceLocation(activeItem.source_file, activeItem.line)}
                      </span>
                    ) : null}
                  </div>
                  <div
                    data-component-source-snippet="true"
                    className="overflow-x-auto rounded-md border border-border/60 bg-muted/20 font-mono text-[0.6875rem]"
                  >
                    {activeItem.code_snippet.split(/\r?\n/).map((lineText, idx) => {
                      const lineNumber = activeItem.snippet_start_line + idx;
                      const isTargetLine = lineNumber === activeItem.line;
                      return (
                        <div
                          key={`${lineNumber}:${idx}`}
                          data-snippet-line={lineNumber}
                          data-snippet-active={isTargetLine ? 'true' : undefined}
                          className={cn(
                            'flex items-baseline gap-3 px-2.5 py-0.5',
                            isTargetLine && 'bg-interactive-selection/40',
                          )}
                        >
                          <span className="w-8 shrink-0 select-none text-end text-muted-foreground tabular-nums">
                            {lineNumber}
                          </span>
                          <span className="whitespace-pre text-foreground">{lineText}</span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}
            </>
          )}
        </div>
        </div>
      </div>
    </div>
  );
};

export const ComponentKindExplorerView: React.FC<ComponentKindExplorerViewProps> = (props) => {
  const scopeKey = `${props.kind}::${props.targetDirectory}::${props.sliceId ?? ''}`;
  return <ComponentKindExplorerContent key={scopeKey} {...props} />;
};
