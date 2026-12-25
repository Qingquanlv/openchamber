import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useOpenApiDocument } from '@/hooks/useAppStudioDataBackend';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { cn } from '@/lib/utils';
import {
  resolveEffectivePreviewTarget,
  resolvePreviewWorkspaceKey,
  useAppStudioStageStore,
} from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { attachContextToChat, buildOpenApiDraftPayload } from './chatContextBridge';
import {
  buildSampleValue,
  describeSchemaType,
  normalizePathAliases,
  parseOpenApiDocument,
  resolveSchemaRef,
  type OpenApiSchemaNode,
  type ParsedOpenApiEndpoint,
} from './openApiSpecParser';

export interface OpenApiModule {
  title: string;
  route_ids: readonly string[];
}

interface OpenApiDocViewProps {
  initialModule?: OpenApiModule;
  targetDirectory: string;
  sliceId: string | null;
}

const METHOD_BADGE_MAP = new Map<ParsedOpenApiEndpoint['method'], string>([
  ['GET', 'bg-muted/70 text-emerald-700 dark:text-emerald-400'],
  ['POST', 'bg-muted/70 text-sky-700 dark:text-sky-400'],
  ['PUT', 'bg-muted/70 text-amber-700 dark:text-amber-400'],
  ['PATCH', 'bg-muted/70 text-amber-700 dark:text-amber-400'],
  ['DELETE', 'bg-muted/70 text-rose-700 dark:text-rose-400'],
  ['OPTIONS', 'bg-muted/60 text-muted-foreground'],
  ['HEAD', 'bg-muted/60 text-muted-foreground'],
]);

function renderSchemaFields(
  schema: OpenApiSchemaNode | null,
  schemas: { [name: string]: OpenApiSchemaNode },
  onSelectField?: (field: { name: string; type: string; required: boolean }) => void,
) {
  const resolved = resolveSchemaRef(schema, schemas);
  const properties = resolved?.properties;
  if (!properties || Object.keys(properties).length === 0) {
    return (
      <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-2 font-mono text-[0.6875rem] text-muted-foreground">
        {describeSchemaType(schema, schemas)}
      </div>
    );
  }
  const requiredSet = new Set(resolved?.required ?? []);
  return (
    <div className="overflow-hidden rounded-md border border-border/70">
      <table className="w-full border-collapse text-start text-xs">
        <thead className="bg-muted/40 text-[0.6875rem] text-muted-foreground">
          <tr>
            <th className="px-2.5 py-1.5 text-start font-medium">字段</th>
            <th className="px-2.5 py-1.5 text-start font-medium">类型</th>
            <th className="px-2.5 py-1.5 text-start font-medium">必填</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/50">
          {Object.entries(properties).map(([fieldName, propSchema]) => {
            const fieldType = describeSchemaType(propSchema, schemas);
            const required = requiredSet.has(fieldName);
            const triggerSelect = onSelectField
              ? () => onSelectField({ name: fieldName, type: fieldType, required })
              : undefined;
            return (
              <tr
                key={fieldName}
                data-openapi-field-row={fieldName}
                tabIndex={onSelectField ? 0 : undefined}
                onClick={triggerSelect}
                onKeyDown={
                  triggerSelect
                    ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          triggerSelect();
                        }
                      }
                    : undefined
                }
                title={onSelectField ? '点击引用此字段到左侧对话' : undefined}
                className={cn(
                  onSelectField &&
                    'cursor-pointer transition-colors hover:bg-interactive-hover focus-visible:bg-interactive-hover focus-visible:outline-none',
                )}
              >
                <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-foreground">
                  {fieldName}
                </td>
                <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                  {fieldType}
                </td>
                <td className="px-2.5 py-1.5 text-[0.6875rem]">
                  {required ? (
                    <span className="font-medium text-rose-600 dark:text-rose-400">必填</span>
                  ) : (
                    <span className="text-muted-foreground">可选</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function buildTryItRequestUrl(
  baseUrl: string,
  endpoint: ParsedOpenApiEndpoint,
  paramDrafts: { [key: string]: string },
): string {
  let pathPart = endpoint.path;
  const queryEntries: Array<[string, string]> = [];

  for (const param of endpoint.parameters) {
    const val = (paramDrafts[param.name] ?? '').trim();
    if (param.in === 'path') {
      pathPart = pathPart.replace(`{${param.name}}`, encodeURIComponent(val || param.name));
    } else if (param.in === 'query' && val) {
      queryEntries.push([param.name, val]);
    }
  }

  pathPart = pathPart.replace(/\{([^}]+)\}/g, (_, rawName: string) => {
    const val = (paramDrafts[rawName] ?? '').trim();
    return encodeURIComponent(val || rawName);
  });

  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const fullPath = `${cleanBase}${cleanPath}`;
  if (queryEntries.length === 0) return fullPath;
  const qs = new URLSearchParams(queryEntries).toString();
  return fullPath.includes('?') ? `${fullPath}&${qs}` : `${fullPath}?${qs}`;
}

const OpenApiDocContent: React.FC<OpenApiDocViewProps> = ({ targetDirectory, sliceId, initialModule }) => {
  const [onlyChanged, setOnlyChanged] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState<string | null>(null);
  const moduleFilter = searchQuery === null ? initialModule : undefined;
  const [selectedEndpointId, setSelectedEndpointId] = React.useState<string | null>(null);
  const [tryOpen, setTryOpen] = React.useState(false);
  const [baseUrlOverride, setBaseUrlOverride] = React.useState<string | null>(null);
  const [bearerToken, setBearerToken] = React.useState('');
  const [paramDraftsByOp, setParamDraftsByOp] = React.useState<{
    [opId: string]: { [name: string]: string };
  }>({});
  const [bodyDraftByOp, setBodyDraftByOp] = React.useState<{ [opId: string]: string }>({});
  const [sending, setSending] = React.useState(false);
  const [tryError, setTryError] = React.useState<string | null>(null);
  const [lastPinnedHint, setLastPinnedHint] = React.useState<string | null>(null);
  const [tryResponse, setTryResponse] = React.useState<{
    status: number;
    durationMs: number;
    url: string;
    bodyText: string;
  } | null>(null);

  const previewTargets = useAppStudioStageStore((state) => state.previewTargets);
  const defaultPreviewTarget = useAppStudioStageStore((state) => state.defaultPreviewTarget);
  const previewAuth = useAppStudioStageStore((state) => state.previewAuthByDir[targetDirectory]);

  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, targetDirectory);
  const hasRegisteredTarget = Boolean(
    resolveEffectivePreviewTarget(previewTargets, defaultPreviewTarget, workspaceKey),
  );
  const defaultBaseUrl = hasRegisteredTarget ? `/__app_preview/${encodeURIComponent(workspaceKey)}` : '';
  const effectiveBaseUrl = baseUrlOverride ?? defaultBaseUrl;
  const cleanBaseUrl = effectiveBaseUrl.trim().replace(/\/+$/, '');

  const { status, data, error, refresh } = useOpenApiDocument({
    enabled: true,
    targetDirectory,
    sliceId,
    onlyChanged,
  });

  const parsedDoc = React.useMemo(() => {
    if (!data) return null;
    return parseOpenApiDocument(data.openapi, data.changed_route_signatures);
  }, [data]);

  const filteredEndpoints = React.useMemo(() => {
    const endpoints = parsedDoc?.endpoints ?? [];
    if (moduleFilter) {
      const routes = new Set(moduleFilter.route_ids.map((id) => id.replace(/^api:/, '').trim()));
      return endpoints.filter((ep) => normalizePathAliases(ep.method, ep.path).some((alias) => routes.has(alias)));
    }
    const needle = searchQuery?.trim().toLowerCase();
    if (!needle) return endpoints;
    return endpoints.filter(
      (ep) =>
        ep.path.toLowerCase().includes(needle) ||
        ep.method.toLowerCase().includes(needle) ||
        ep.summary.toLowerCase().includes(needle) ||
        ep.tag.toLowerCase().includes(needle),
    );
  }, [parsedDoc, searchQuery, moduleFilter]);

  const activeEndpoint = React.useMemo(() => {
    if (filteredEndpoints.length === 0) return null;
    return filteredEndpoints.find((ep) => ep.id === selectedEndpointId) ?? filteredEndpoints[0];
  }, [filteredEndpoints, selectedEndpointId]);

  const groupedEndpoints = React.useMemo(() => {
    const groups = new Map<string, ParsedOpenApiEndpoint[]>();
    for (const ep of filteredEndpoints) {
      const list = groups.get(ep.tag) ?? [];
      list.push(ep);
      groups.set(ep.tag, list);
    }
    return Array.from(groups.entries());
  }, [filteredEndpoints]);

  const activeParamDrafts = activeEndpoint ? paramDraftsByOp[activeEndpoint.id] ?? {} : {};
  const defaultBodyDraft = React.useMemo(() => {
    if (!activeEndpoint?.requestBodySchema || !parsedDoc) return '';
    return JSON.stringify(buildSampleValue(activeEndpoint.requestBodySchema, parsedDoc.schemas), null, 2);
  }, [activeEndpoint, parsedDoc]);
  const activeBodyDraft = activeEndpoint
    ? bodyDraftByOp[activeEndpoint.id] ?? defaultBodyDraft
    : '';

  const handleSelectEndpoint = (endpoint: ParsedOpenApiEndpoint) => {
    setSelectedEndpointId(endpoint.id);
    setTryResponse(null);
    setTryError(null);
  };

  const handleAttachEndpoint = (endpoint: ParsedOpenApiEndpoint) => {
    const hint = attachContextToChat(
      targetDirectory,
      buildOpenApiDraftPayload({
        method: endpoint.method,
        path: endpoint.path,
        summary: endpoint.summary,
      }),
    );
    setLastPinnedHint(hint);
  };

  const handleAttachField = (
    endpoint: ParsedOpenApiEndpoint,
    field: { name: string; type: string; required: boolean },
  ) => {
    const hint = attachContextToChat(
      targetDirectory,
      buildOpenApiDraftPayload(
        {
          method: endpoint.method,
          path: endpoint.path,
          summary: endpoint.summary,
        },
        field,
      ),
    );
    setLastPinnedHint(hint);
  };

  const handleSendTryIt = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeEndpoint) return;
    if (!cleanBaseUrl) {
      setTryResponse(null);
      setTryError('请先在“应用设置”中绑定 Preview 端口，或在上方填写目标服务 Base URL 后再发送请求。');
      return;
    }
    setSending(true);
    setTryError(null);
    const requestUrl = buildTryItRequestUrl(cleanBaseUrl, activeEndpoint, activeParamDrafts);
    const headers = new Headers({ Accept: 'application/json' });
    if (bearerToken.trim()) {
      headers.set('Authorization', `Bearer ${bearerToken.trim()}`);
    }
    const hasBodyMethod = activeEndpoint.method !== 'GET' && activeEndpoint.method !== 'HEAD';
    const requestInit: RequestInit = {
      method: activeEndpoint.method,
      headers,
    };
    if (hasBodyMethod && activeBodyDraft.trim()) {
      headers.set('Content-Type', 'application/json');
      requestInit.body = activeBodyDraft;
    }

    const startedAt = performance.now();
    try {
      const response = await runtimeFetch(requestUrl, requestInit);
      const rawText = await response.text();
      let formattedBody = rawText;
      if (rawText.trim()) {
        try {
          formattedBody = JSON.stringify(JSON.parse(rawText), null, 2);
        } catch {
          formattedBody = rawText;
        }
      }
      setTryResponse({
        status: response.status,
        durationMs: Math.round(performance.now() - startedAt),
        url: requestUrl,
        bodyText: formattedBody,
      });
    } catch (err) {
      setTryError(err instanceof Error ? err.message : '请求执行失败');
    } finally {
      setSending(false);
    }
  };

  return (
    <div data-openapi-doc-view="true" className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-background px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-foreground">
            {parsedDoc?.title ?? 'OpenAPI 接口文档'}
          </span>
          {parsedDoc ? (
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
              v{parsedDoc.version}
            </span>
          ) : null}
          {data?.source ? (
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground">
              {data.source}
            </span>
          ) : null}
          <span className="text-[0.6875rem] text-muted-foreground tabular-nums">
            {filteredEndpoints.length} 个接口
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-0.5 rounded-md bg-muted/50 p-0.5">
            <button
              type="button"
              data-openapi-filter="all"
              aria-pressed={!onlyChanged && !moduleFilter}
              onClick={() => {
                setOnlyChanged(false);
                if (moduleFilter) setSearchQuery('');
              }}
              className={cn(
                'rounded px-2 py-1 text-[0.6875rem] font-medium transition-colors',
                !onlyChanged && !moduleFilter
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              全部接口
            </button>
            <button
              type="button"
              data-openapi-filter="only-changed"
              aria-pressed={onlyChanged}
              onClick={() => setOnlyChanged(true)}
              className={cn(
                'rounded px-2 py-1 text-[0.6875rem] font-medium transition-colors',
                onlyChanged
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              仅看本次变更
            </button>
          </div>

          <div className="relative flex items-center">
            <Icon name="search" className="pointer-events-none absolute inset-s-2 size-3.5 text-muted-foreground" />
            <input
              type="search"
              value={searchQuery ?? moduleFilter?.title ?? ''}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="筛选路径或方法..."
              aria-label="筛选接口"
              className="h-7 w-44 rounded-md border border-border/80 bg-background pe-2 ps-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          {lastPinnedHint ? (
            <span
              role="status"
              data-openapi-pinned-hint="true"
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
            aria-label="刷新 OpenAPI"
            onClick={refresh}
            className="h-7 w-7 shrink-0"
          >
            <Icon name={status === 'loading' ? 'loader-4' : 'refresh'} className={cn('size-3.5', status === 'loading' && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {error ? (
        <div role="alert" className="m-3 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-e border-border/60 bg-muted/10 p-2">
          {status === 'loading' && filteredEndpoints.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Icon name="loader-4" className="size-4 animate-spin" />
              <span>正在解析接口契约...</span>
            </div>
          ) : filteredEndpoints.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs text-muted-foreground">
              {onlyChanged ? '当前需求暂无新增或变更的接口。' : '未发现可展示的 OpenAPI 路由。'}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {groupedEndpoints.map(([tag, endpoints]) => (
                <div key={tag} className="flex flex-col gap-0.5">
                  <div className="px-2.5 pb-0.5 text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
                    {tag}
                  </div>
                  {endpoints.map((ep) => {
                    const selected = activeEndpoint?.id === ep.id;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        data-openapi-endpoint={ep.signature}
                        aria-pressed={selected}
                        onClick={() => handleSelectEndpoint(ep)}
                        className={cn(
                          'flex flex-col gap-1 rounded-md px-2.5 py-1.5 text-start transition-colors',
                          selected
                            ? 'bg-interactive-selection text-foreground'
                            : 'hover:bg-interactive-hover',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={cn(
                              'rounded-md px-1.5 py-0.5 font-mono text-[0.625rem] font-semibold',
                              METHOD_BADGE_MAP.get(ep.method) ?? '',
                            )}
                          >
                            {ep.method}
                          </span>
                          {ep.changed ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 text-[0.625rem] font-medium text-foreground">
                              <span className="size-1.5 rounded-full bg-amber-500" />
                              <span>变更</span>
                            </span>
                          ) : null}
                        </div>
                        <span className="truncate font-mono text-[0.6875rem] font-medium text-foreground">
                          {ep.path}
                        </span>
                        <span className="truncate text-[0.6875rem] text-muted-foreground">
                          {ep.summary}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </aside>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {!activeEndpoint ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              从左侧选择一个接口以查看契约与离线调试。
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 pb-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'rounded-md px-2 py-0.5 font-mono text-xs font-semibold',
                        METHOD_BADGE_MAP.get(activeEndpoint.method) ?? '',
                      )}
                    >
                      {activeEndpoint.method}
                    </span>
                    <code className="font-mono text-sm font-semibold text-foreground">
                      {activeEndpoint.path}
                    </code>
                    {activeEndpoint.changed ? (
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2 py-0.5 text-[0.6875rem] font-medium text-foreground">
                        <span className="size-1.5 rounded-full bg-amber-500" />
                        <span>本次变更接口</span>
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">{activeEndpoint.summary}</p>
                  {activeEndpoint.description ? (
                    <p className="text-xs text-muted-foreground/90">{activeEndpoint.description}</p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-openapi-attach-chat="true"
                    onClick={() => handleAttachEndpoint(activeEndpoint)}
                    className="h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs"
                  >
                    <Icon name="chat-forward" className="size-3.5 shrink-0 text-muted-foreground" />
                    <span>引用到对话</span>
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-openapi-try-toggle="true"
                    onClick={() => setTryOpen((prev) => !prev)}
                    className={cn(
                      'h-7 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs',
                      tryOpen && 'bg-interactive-selection text-foreground',
                    )}
                  >
                    <Icon name="play" className="size-3.5 shrink-0 text-muted-foreground" />
                    <span>{tryOpen ? '收起调试' : '试运行 Try-It'}</span>
                  </Button>
                </div>
              </div>

              {tryOpen ? (
                <form
                  data-openapi-try-form="true"
                  onSubmit={(event) => void handleSendTryIt(event)}
                  className="flex flex-col gap-3 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[0.6875rem] font-medium text-muted-foreground">
                        目标服务地址 / 代理前缀
                      </span>
                      <input
                        type="text"
                        value={effectiveBaseUrl}
                        onChange={(event) => {
                          setBaseUrlOverride(event.target.value);
                          setTryError(null);
                        }}
                        data-openapi-try-base="true"
                        placeholder="http://127.0.0.1:8000 或 /__app_preview/..."
                        className="h-7 rounded border border-border bg-background px-2 font-mono text-xs text-foreground"
                      />
                      {!cleanBaseUrl ? (
                        <span className="text-[0.6875rem] text-amber-700">
                          尚未绑定 Preview 端口，请先在应用设置绑定或手动输入 Base URL。
                        </span>
                      ) : null}
                    </label>
                    <label className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.6875rem] font-medium text-muted-foreground">
                          Bearer Token（可选）
                        </span>
                        {previewAuth?.access_token ? (
                          <button
                            type="button"
                            onClick={() => setBearerToken(previewAuth.access_token ?? '')}
                            className="text-[0.6875rem] text-muted-foreground hover:text-foreground hover:underline"
                          >
                            填入预览 Token
                          </button>
                        ) : null}
                      </div>
                      <input
                        type="text"
                        value={bearerToken}
                        onChange={(event) => setBearerToken(event.target.value)}
                        data-openapi-try-token="true"
                        placeholder="粘贴 access_token"
                        className="h-7 rounded border border-border bg-background px-2 font-mono text-xs text-foreground"
                      />
                    </label>
                  </div>

                  {activeEndpoint.parameters.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[0.6875rem] font-medium text-muted-foreground">请求参数</span>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {activeEndpoint.parameters.map((param) => (
                          <label key={`${param.in}:${param.name}`} className="flex items-center gap-2">
                            <span className="w-28 shrink-0 truncate font-mono text-[0.6875rem] text-foreground">
                              {param.name}
                              <span className="ms-1 text-muted-foreground">({param.in})</span>
                            </span>
                            <input
                              type="text"
                              value={activeParamDrafts[param.name] ?? ''}
                              onChange={(event) => {
                                const val = event.target.value;
                                setParamDraftsByOp((prev) => ({
                                  ...prev,
                                  [activeEndpoint.id]: {
                                    ...(prev[activeEndpoint.id] ?? {}),
                                    [param.name]: val,
                                  },
                                }));
                              }}
                              data-openapi-param-input={param.name}
                              placeholder={param.required ? '必填' : '可选'}
                              className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 font-mono text-xs"
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {activeEndpoint.method !== 'GET' && activeEndpoint.method !== 'HEAD' ? (
                    <label className="flex flex-col gap-1">
                      <span className="text-[0.6875rem] font-medium text-muted-foreground">
                        JSON Request Body
                      </span>
                      <textarea
                        rows={5}
                        value={activeBodyDraft}
                        onChange={(event) => {
                          const val = event.target.value;
                          setBodyDraftByOp((prev) => ({
                            ...prev,
                            [activeEndpoint.id]: val,
                          }));
                        }}
                        data-openapi-try-body="true"
                        className="w-full rounded border border-border bg-background p-2 font-mono text-xs text-foreground"
                      />
                    </label>
                  ) : null}

                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={sending}
                      data-openapi-try-send="true"
                      className="h-7 gap-1 whitespace-nowrap px-3 text-xs"
                    >
                      <Icon name={sending ? 'loader-4' : 'send-plane'} className={cn('size-3.5', sending && 'animate-spin')} />
                      <span>{sending ? '发送中...' : '发送请求'}</span>
                    </Button>
                  </div>

                  {tryError ? (
                    <div
                      role="alert"
                      data-openapi-try-error="true"
                      className="rounded border border-destructive/40 bg-destructive/10 p-2 text-destructive"
                    >
                      {tryError}
                    </div>
                  ) : null}

                  {tryResponse ? (
                    <div
                      data-openapi-try-response="true"
                      className="flex flex-col gap-1.5 rounded border border-border bg-background p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[0.6875rem]">
                        <span className="font-mono font-semibold text-foreground">
                          HTTP {tryResponse.status} · {tryResponse.url}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {tryResponse.durationMs} ms
                        </span>
                      </div>
                      <pre className="max-h-56 overflow-auto rounded bg-muted/40 p-2 font-mono text-[0.6875rem] text-foreground">
                        {tryResponse.bodyText || '(空响应体)'}
                      </pre>
                    </div>
                  ) : null}
                </form>
              ) : null}

              <div className="flex flex-col gap-2">
                <h4 className="text-xs font-semibold text-foreground">请求参数</h4>
                {activeEndpoint.parameters.length === 0 ? (
                  <p className="text-xs text-muted-foreground">无路径或查询参数。</p>
                ) : (
                  <div className="overflow-hidden rounded-md border border-border/70">
                    <table className="w-full border-collapse text-start text-xs">
                      <thead className="bg-muted/40 text-[0.6875rem] text-muted-foreground">
                        <tr>
                          <th className="px-2.5 py-1.5 text-start font-medium">名称</th>
                          <th className="px-2.5 py-1.5 text-start font-medium">位置</th>
                          <th className="px-2.5 py-1.5 text-start font-medium">类型</th>
                          <th className="px-2.5 py-1.5 text-start font-medium">必填</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {activeEndpoint.parameters.map((param) => (
                          <tr key={`${param.in}:${param.name}`}>
                            <td className="px-2.5 py-1.5 font-mono text-[0.6875rem]">{param.name}</td>
                            <td className="px-2.5 py-1.5 text-[0.6875rem] text-muted-foreground">{param.in}</td>
                            <td className="px-2.5 py-1.5 font-mono text-[0.6875rem] text-muted-foreground">
                              {parsedDoc ? describeSchemaType(param.schema, parsedDoc.schemas) : 'string'}
                            </td>
                            <td className="px-2.5 py-1.5 text-[0.6875rem]">
                              {param.required ? '是' : '否'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {activeEndpoint.requestBodySchema && parsedDoc ? (
                <div className="flex flex-col gap-2">
                  <h4 className="text-xs font-semibold text-foreground">
                    Request Body {activeEndpoint.requestBodyRequired ? '(必填)' : '(可选)'}
                  </h4>
                  {renderSchemaFields(activeEndpoint.requestBodySchema, parsedDoc.schemas, (field) =>
                    handleAttachField(activeEndpoint, field),
                  )}
                </div>
              ) : null}

              <div className="flex flex-col gap-2">
                <h4 className="text-xs font-semibold text-foreground">响应定义</h4>
                <div className="flex flex-col gap-2">
                  {activeEndpoint.responses.map((resp) => (
                    <div key={resp.status} className="rounded-md border border-border/70 p-2.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono font-semibold text-foreground">
                          {resp.status}
                        </span>
                        <span className="text-muted-foreground">{resp.description || 'Response'}</span>
                      </div>
                      {resp.schema && parsedDoc ? (
                        <div className="mt-2">
                          {renderSchemaFields(resp.schema, parsedDoc.schemas, (field) =>
                            handleAttachField(activeEndpoint, field),
                          )}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const OpenApiDocView: React.FC<OpenApiDocViewProps> = ({ targetDirectory, sliceId, initialModule }) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  const scopeKey = `${normalizedTargetDirectory}::${sliceId ?? ''}`;
  return (
    <OpenApiDocContent
      key={scopeKey}
      initialModule={initialModule}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
