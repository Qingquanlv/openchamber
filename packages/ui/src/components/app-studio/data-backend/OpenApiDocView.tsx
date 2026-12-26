import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useOpenApiDocument } from '@/hooks/useAppStudioDataBackend';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { useI18n } from '@/lib/i18n';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { cn } from '@/lib/utils';
import {
  resolveEffectivePreviewTarget,
  resolvePreviewWorkspaceKey,
  useAppStudioStageStore,
} from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { studioBadge, statusText, type BadgeTone } from '../studioStatus';
import { StudioQueryBody } from './StudioQueryBody';
import { attachContextToChat, buildOpenApiDraftPayload } from './chatContextBridge';
import {
  buildSampleValue,
  describeSchemaType,
  parseOpenApiDocument,
  resolveSchemaRef,
  type OpenApiSchemaNode,
  type ParsedOpenApiEndpoint,
} from './openApiSpecParser';

interface OpenApiDocViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

const METHOD_TONES = {
  GET: 'success',
  POST: 'info',
  PUT: 'warning',
  PATCH: 'warning',
  DELETE: 'error',
  OPTIONS: 'neutral',
  HEAD: 'neutral',
} satisfies Record<ParsedOpenApiEndpoint['method'], BadgeTone>;

function MethodBadge({ method, onTint }: Pick<ParsedOpenApiEndpoint, 'method'> & { onTint?: boolean }) {
  return (
    <span className={cn(
      'inline-flex w-[4.5em] shrink-0 justify-center rounded-md py-0.5 font-mono typography-micro font-semibold',
      onTint ? 'bg-background text-inherit' : studioBadge(METHOD_TONES[method]).className,
    )}>
      {method}
    </span>
  );
}

function EndpointPath({ path }: Pick<ParsedOpenApiEndpoint, 'path'>) {
  return (
    <code dir="ltr" className="min-w-0 font-mono text-foreground [overflow-wrap:anywhere]">
      {path.split(/(?=\/)/).map((segment, index) => (
        <React.Fragment key={index}>{index > 0 && <wbr />}{segment}</React.Fragment>
      ))}
    </code>
  );
}

function renderSchemaFields(
  schema: OpenApiSchemaNode | null,
  schemas: { [name: string]: OpenApiSchemaNode },
  onSelectField?: (field: { name: string; type: string; required: boolean }) => void,
) {
  const resolved = resolveSchemaRef(schema, schemas);
  const properties = resolved?.properties;
  if (!properties || Object.keys(properties).length === 0) {
    return (
      <div className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-2 font-mono typography-micro text-muted-foreground">
        {describeSchemaType(schema, schemas)}
      </div>
    );
  }
  const requiredSet = new Set(resolved?.required ?? []);
  return (
    <div className="min-w-0 overflow-x-auto rounded-lg bg-muted/40">
      <table className="w-full border-collapse text-start text-xs">
        <thead className="bg-muted/40 typography-micro text-muted-foreground">
          <tr>
            <th className="px-2.5 py-1.5 text-start font-medium">字段</th>
            <th className="px-2.5 py-1.5 text-start font-medium">类型</th>
            <th className="px-2.5 py-1.5 text-start font-medium">必填</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-edge-muted">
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
                <td className="px-2.5 py-1.5 font-mono typography-micro text-foreground">
                  {fieldName}
                </td>
                <td className="px-2.5 py-1.5 font-mono typography-micro text-muted-foreground">
                  {fieldType}
                </td>
                <td className="px-2.5 py-1.5 typography-micro">
                  {required ? (
                    <span className="font-medium text-foreground">必填</span>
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

const OpenApiDocContent: React.FC<OpenApiDocViewProps> = ({ targetDirectory, sliceId }) => {
  const { t } = useI18n();
  const detailRef = React.useRef<HTMLDivElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [onlyChanged, setOnlyChanged] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedEndpointId, setSelectedEndpointId] = React.useState<string | null>(null);
  const [tryOpen, setTryOpen] = React.useState(false);
  const [baseUrlOverride, setBaseUrlOverride] = React.useState<string | null>(null);
  const [bearerToken, setBearerToken] = React.useState('');
  const [paramDraftsByOp, setParamDraftsByOp] = React.useState<{
    [opId: string]: { [name: string]: string };
  }>({});
  const [bodyDraftByOp, setBodyDraftByOp] = React.useState<{ [opId: string]: string }>({});
  const [pendingEndpoint, setPendingEndpoint] = React.useState<string | null>(null);
  const [tryError, setTryError] = React.useState<{ endpoint: string; message: string } | null>(null);
  const [lastPinnedHint, setLastPinnedHint] = React.useState<string | null>(null);
  const [tryResponse, setTryResponse] = React.useState<{
    endpoint: string;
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
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return endpoints;
    return endpoints.filter(
      (ep) =>
        ep.signature.toLowerCase().includes(needle) ||
        ep.operationId.toLowerCase().includes(needle) ||
        ep.summary.toLowerCase().includes(needle) ||
        ep.tag.toLowerCase().includes(needle),
    );
  }, [parsedDoc, searchQuery]);

  const activeEndpoint = React.useMemo(() => {
    if (filteredEndpoints.length === 0) return null;
    return filteredEndpoints.find((ep) => ep.id === selectedEndpointId) ?? filteredEndpoints[0];
  }, [filteredEndpoints, selectedEndpointId]);

  const { isHostedStudio } = useHostCapabilities();
  const needsApiPrefix = isHostedStudio && data?.source === 'ast' && activeEndpoint
    && !/^\/(?:api|v\d+)(?:\/|$)/.test(activeEndpoint.path);
  const defaultBaseUrl = hasRegisteredTarget
    ? `/__app_preview/${encodeURIComponent(workspaceKey)}${needsApiPrefix ? '/api/v1' : ''}`
    : '';
  const effectiveBaseUrl = baseUrlOverride ?? defaultBaseUrl;
  const cleanBaseUrl = effectiveBaseUrl.trim().replace(/\/+$/, '');

  const groupedEndpoints = React.useMemo(() => {
    const groups = new Map<string, ParsedOpenApiEndpoint[]>();
    for (const ep of filteredEndpoints) {
      const list = groups.get(ep.tag) ?? [];
      list.push(ep);
      groups.set(ep.tag, list);
    }
    return Array.from(groups.entries());
  }, [filteredEndpoints]);

  const sending = pendingEndpoint === activeEndpoint?.id;
  const activeParamDrafts = activeEndpoint ? paramDraftsByOp[activeEndpoint.id] ?? {} : {};
  const defaultBodyDraft = React.useMemo(() => {
    if (!activeEndpoint?.requestBodySchema || !parsedDoc) return '';
    return JSON.stringify(buildSampleValue(activeEndpoint.requestBodySchema, parsedDoc.schemas), null, 2);
  }, [activeEndpoint, parsedDoc]);
  const activeBodyDraft = activeEndpoint
    ? bodyDraftByOp[activeEndpoint.id] ?? defaultBodyDraft
    : '';

  const clearSearch = () => {
    setSearchQuery('');
    searchRef.current?.focus();
  };

  const cancelHint = React.useRef<(() => void) | null>(null);
  const handleAttach = (
    endpoint: ParsedOpenApiEndpoint,
    field?: { name: string; type: string; required: boolean },
  ) => {
    const payload = buildOpenApiDraftPayload(endpoint, field);
    setLastPinnedHint(attachContextToChat(targetDirectory, payload));
    cancelHint.current?.();
    cancelHint.current = afterDelay(3000, () => setLastPinnedHint(null));
  };

  const handleSendTryIt = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeEndpoint || pendingEndpoint) return;
    const endpoint = activeEndpoint.id;
    setTryResponse(null);
    if (!cleanBaseUrl) {
      setTryError({
        endpoint,
        message: isHostedStudio
          ? '尚未就绪 Preview 服务地址，请在上方填写目标服务 Base URL 后再发送请求。'
          : '请先在“应用设置”中绑定 Preview 端口，或在上方填写目标服务 Base URL 后再发送请求。',
      });
      return;
    }
    const headers = new Headers({ Accept: 'application/json' });
    if (bearerToken.trim()) {
      try {
        headers.set('Authorization', `Bearer ${bearerToken.trim()}`);
      } catch {
        setTryError({ endpoint, message: t('studio.api.invalidToken') });
        return;
      }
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

    setPendingEndpoint(endpoint);
    setTryError(null);
    const startedAt = performance.now();
    try {
      const requestUrl = buildTryItRequestUrl(cleanBaseUrl, activeEndpoint, activeParamDrafts);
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
        endpoint,
        status: response.status,
        durationMs: Math.round(performance.now() - startedAt),
        url: requestUrl,
        bodyText: formattedBody,
      });
    } catch (err) {
      setTryError({ endpoint, message: err instanceof Error ? err.message : '请求执行失败' });
    } finally {
      setPendingEndpoint(null);
    }
  };

  return (
    <div data-openapi-doc-view="true" className="@container/doc relative flex h-full min-h-0 min-w-0 flex-col bg-background">
      <div className="flex shrink-0 items-center gap-3 border-b border-edge-muted px-3 py-2">
        <div className="hidden min-w-0 items-center gap-2 @[640px]/doc:flex">
          <span className="truncate typography-ui-label font-semibold text-foreground">
            {parsedDoc?.title ?? t('studio.data.openapi')}
          </span>
          {parsedDoc ? (
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
              v{parsedDoc.version}
            </span>
          ) : null}
          {data?.source ? (
            <span className="rounded-md bg-muted/60 px-1.5 py-0.5 font-mono typography-micro text-muted-foreground">
              {data.source}
            </span>
          ) : null}
          {data && (
            <span className="shrink-0 typography-meta text-muted-foreground tabular-nums">{filteredEndpoints.length} 个接口</span>
          )}
        </div>

        <div className="ms-auto flex min-w-0 flex-1 items-center gap-1.5 @[640px]/doc:max-w-md">
          <div className="oc-recessed inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-lg p-0.5">
            <button
              type="button"
              data-openapi-filter="all"
              aria-pressed={!onlyChanged}
              onClick={() => setOnlyChanged(false)}
              className={cn(
                'rounded-md px-1.5 py-1 typography-micro font-medium transition-colors @[400px]/doc:px-2.5',
                !onlyChanged
                  ? 'oc-raised text-foreground'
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
                'rounded-md px-1.5 py-1 typography-micro font-medium transition-colors @[400px]/doc:px-2.5',
                onlyChanged
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              仅看本次变更
            </button>
          </div>

          <div className="relative flex min-w-0 flex-1 items-center">
            <Icon name="search" className="pointer-events-none absolute inset-s-2 size-3.5 text-muted-foreground" />
            <Input
              ref={searchRef}
              inputSize="compact"
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="筛选路径或方法..."
              aria-label="筛选接口"
              className="pe-7 ps-7"
            />
            {searchQuery && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t('sessions.sidebar.header.search.clear')}
                className="absolute inset-e-0 size-7 text-muted-foreground"
                onClick={clearSearch}
              >
                <Icon name="close" className="size-3.5" />
              </Button>
            )}
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="刷新 OpenAPI"
            onClick={refresh}
            className="oc-quiet-icon size-7 shrink-0 rounded-lg"
          >
            <Icon name={status === 'loading' ? 'loader-4' : 'refresh'} className={cn('size-3.5', status === 'loading' && 'animate-spin')} />
          </Button>
        </div>
      </div>

      <StudioQueryBody error={error} hasData={Boolean(data)} className="flex-col @[660px]/doc:flex-row">
        {!activeEndpoint ? (
          <div role="status" className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 p-4 text-center typography-ui-label text-muted-foreground">
            {status === 'loading' ? (
              <><Icon name="loader-4" className="size-5 animate-spin" />{t('common.loading')}</>
            ) : searchQuery.trim() ? (
              <>
                <Icon name="search" className="size-5" />
                {t('chat.fileMentionAutocomplete.empty')}
                <Button variant="outline" size="sm" onClick={clearSearch}>{t('sessions.sidebar.header.search.clear')}</Button>
              </>
            ) : onlyChanged ? '当前需求暂无新增或变更的接口。' : '未发现可展示的 OpenAPI 路由。'}
          </div>
        ) : (
          <>
            <aside className="max-h-[28%] w-full shrink-0 overflow-y-auto border-b border-edge bg-[color-mix(in_srgb,var(--status-info)_5%,var(--background))] p-2 @[660px]/doc:max-h-none @[660px]/doc:w-[clamp(16rem,33%,21rem)] @[660px]/doc:border-b-0 @[660px]/doc:border-e">
              {groupedEndpoints.map(([tag, endpoints]) => (
                <div key={tag} className="mb-3 flex min-w-0 flex-col gap-1 last:mb-0">
                  <div className="flex items-center gap-2 px-2 py-1 typography-micro font-medium uppercase tracking-wide text-muted-foreground">
                    <span className="min-w-0 [overflow-wrap:anywhere]">{tag}</span>
                    <span className="tabular-nums">{endpoints.length}</span>
                  </div>
                  {endpoints.map((ep) => {
                    const selected = activeEndpoint.id === ep.id;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        data-openapi-endpoint={ep.signature}
                        aria-current={selected ? 'true' : undefined}
                        title={ep.summary}
                        onClick={() => setSelectedEndpointId(ep.id)}
                        className={cn(
                          'relative flex min-w-0 items-start gap-2 rounded-lg p-2 text-start transition-colors pointer-coarse:min-h-11',
                          statusText[METHOD_TONES[ep.method]],
                          selected
                            ? 'bg-[color-mix(in_srgb,currentColor_21%,var(--background))] focus-visible:bg-[color-mix(in_srgb,currentColor_29%,var(--background))] before:absolute before:inset-s-0 before:inset-y-1.5 before:w-[3px] before:rounded-full before:bg-current'
                            : 'bg-[color-mix(in_srgb,currentColor_8%,var(--background))] hover:bg-[color-mix(in_srgb,currentColor_14%,var(--background))] focus-visible:bg-[color-mix(in_srgb,currentColor_14%,var(--background))]',
                        )}
                      >
                        <MethodBadge method={ep.method} onTint />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5 typography-micro">
                          <EndpointPath path={ep.path} />
                          {ep.summary !== ep.operationId && ep.summary !== ep.path && (
                            <span className="truncate typography-micro text-muted-foreground">{ep.summary}</span>
                          )}
                          {ep.changed && (
                            <span className="inline-flex items-center gap-1 typography-micro text-muted-foreground">
                              <span className="size-1.5 rounded-full bg-[var(--status-warning)]" />变更
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </aside>

            <div key={activeEndpoint.id} ref={detailRef} className="@container/detail min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto px-3 pb-5 @[800px]/doc:px-5">
              <div className="top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted bg-background py-3 @[660px]/doc:sticky">
                <div className="flex min-w-0 flex-[1_1_13rem] flex-col gap-1">
                  <div className="flex items-start gap-2">
                    <MethodBadge method={activeEndpoint.method} />
                    <h3 className="min-w-0 typography-ui-header font-semibold">
                      <EndpointPath path={activeEndpoint.path} />
                    </h3>
                  </div>
                  {activeEndpoint.changed && (
                    <span className={cn('typography-micro', statusText.warning)}>本次变更接口</span>
                  )}
                  {activeEndpoint.summary !== activeEndpoint.path && (
                    <p className="typography-meta text-muted-foreground [overflow-wrap:anywhere]">{activeEndpoint.summary}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-openapi-attach-chat="true"
                    onClick={() => handleAttach(activeEndpoint)}
                  >
                    <Icon name="chat-forward" className="size-3.5" />
                    <span>引用到对话</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="chip"
                    aria-pressed={tryOpen}
                    aria-expanded={tryOpen}
                    data-openapi-try-toggle="true"
                    onClick={() => {
                      if (!tryOpen && detailRef.current) detailRef.current.scrollTop = 0;
                      setTryOpen(!tryOpen);
                    }}
                  >
                    <Icon name={tryOpen ? 'arrow-up-s' : 'play'} className="size-3.5" />
                    <span>{tryOpen ? '收起调试' : t('studio.api.try')}</span>
                  </Button>
                </div>
              </div>

              {tryOpen ? (
                <form
                  data-openapi-try-form="true"
                  onSubmit={(event) => void handleSendTryIt(event)}
                  className="oc-tile flex flex-col gap-3 rounded-xl p-3 typography-ui-label @[500px]/detail:p-4"
                >
                  <div className="grid grid-cols-1 gap-3 @[520px]/detail:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="typography-micro font-medium text-muted-foreground">
                        目标服务地址 / 代理前缀
                      </span>
                      <Input
                        dir="ltr"
                        type="text"
                        value={effectiveBaseUrl}
                        onChange={(event) => {
                          setBaseUrlOverride(event.target.value);
                          setTryError(null);
                        }}
                        data-openapi-try-base="true"
                        placeholder="http://127.0.0.1:8000 或 /__app_preview/..."
                        className="font-mono typography-meta"
                      />
                      {!cleanBaseUrl ? (
                        <span className={cn('typography-micro', statusText.warning)}>
                          {isHostedStudio
                            ? '尚未就绪 Preview 服务地址，可手动输入 Base URL。'
                            : '尚未绑定 Preview 端口，请先在应用设置绑定或手动输入 Base URL。'}
                        </span>
                      ) : null}
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="typography-micro font-medium text-muted-foreground">
                          Bearer Token（可选）
                        </span>
                        {previewAuth?.access_token ? (
                          <button
                            type="button"
                            onClick={() => setBearerToken(previewAuth.access_token ?? '')}
                            className="typography-micro text-muted-foreground hover:text-foreground hover:underline"
                          >
                            填入预览 Token
                          </button>
                        ) : null}
                      </div>
                      <Input
                        dir="ltr"
                        type="password"
                        value={bearerToken}
                        onChange={(event) => setBearerToken(event.target.value)}
                        data-openapi-try-token="true"
                        placeholder="粘贴 access_token"
                        className="font-mono typography-meta"
                      />
                    </label>
                  </div>

                  {activeEndpoint.parameters.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <span className="typography-micro font-medium text-muted-foreground">请求参数</span>
                      <div className="grid grid-cols-1 gap-3 @[520px]/detail:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                        {activeEndpoint.parameters.map((param) => (
                          <label key={`${param.in}:${param.name}`} className="flex min-w-0 flex-col gap-1.5">
                            <span className="font-mono typography-micro text-foreground [overflow-wrap:anywhere]">
                              {param.name}
                              <span className="ms-1 text-muted-foreground">({param.in})</span>
                            </span>
                            <Input
                              dir="ltr"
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
                              className="flex-1 font-mono typography-meta"
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {activeEndpoint.method !== 'GET' && activeEndpoint.method !== 'HEAD' ? (
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="typography-micro font-medium text-muted-foreground">
                        {t('studio.api.body')} · JSON
                      </span>
                      <textarea
                        dir="ltr"
                        rows={4}
                        spellCheck={false}
                        value={activeBodyDraft}
                        onChange={(event) => {
                          const val = event.target.value;
                          setBodyDraftByOp((prev) => ({
                            ...prev,
                            [activeEndpoint.id]: val,
                          }));
                        }}
                        data-openapi-try-body="true"
                        className="oc-raised oc-field min-h-20 w-full resize-y rounded-lg bg-background px-3 py-2 font-mono typography-meta text-foreground outline-none"
                      />
                    </label>
                  ) : null}

                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={pendingEndpoint !== null}
                      data-openapi-try-send="true"
                    >
                      <Icon name={sending ? 'loader-4' : 'send-plane'} className={cn('size-3.5', sending && 'animate-spin')} />
                      <span>{sending ? '发送中...' : '发送请求'}</span>
                    </Button>
                  </div>

                  {tryError?.endpoint === activeEndpoint.id ? (
                    <div
                      role="alert"
                      data-openapi-try-error="true"
                      className="rounded [overflow-wrap:anywhere] bg-[color-mix(in_srgb,var(--status-error)_9%,transparent)] p-2 text-[var(--status-error-text)]"
                    >
                      {tryError.message}
                    </div>
                  ) : null}

                  {tryResponse?.endpoint === activeEndpoint.id ? (
                    <div
                      data-openapi-try-response="true"
                      role="status"
                      className="flex min-w-0 flex-col gap-2 pt-1"
                    >
                      <div className="flex items-start justify-between gap-2 typography-micro">
                        <span dir="ltr" className="min-w-0 font-mono [overflow-wrap:anywhere]">
                          <strong className={tryResponse.status < 400 ? statusText.success : statusText.error}>HTTP {tryResponse.status}</strong> · {tryResponse.url}
                        </span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          {tryResponse.durationMs} ms
                        </span>
                      </div>
                      <pre dir="ltr" className="max-h-56 overflow-auto rounded-lg bg-background p-3 font-mono typography-meta text-foreground">
                        {tryResponse.bodyText || '(空响应体)'}
                      </pre>
                    </div>
                  ) : null}
                </form>
              ) : null}

              {activeEndpoint.description && (
                <p className="typography-ui-label text-muted-foreground [overflow-wrap:anywhere]">{activeEndpoint.description}</p>
              )}

              {activeEndpoint.parameters.length > 0 && (
                <div className="flex flex-col gap-2">
                  <h4 className="typography-ui-label font-semibold text-foreground">请求参数</h4>
                  <div className="min-w-0 overflow-x-auto rounded-lg bg-muted/40">
                    <table className="w-full border-collapse text-start text-xs">
                      <thead className="bg-muted/40 typography-micro text-muted-foreground">
                        <tr>
                          <th className="px-2.5 py-1.5 text-start font-medium">名称</th>
                          <th className="px-2.5 py-1.5 text-start font-medium">位置</th>
                          <th className="px-2.5 py-1.5 text-start font-medium">类型</th>
                          <th className="px-2.5 py-1.5 text-start font-medium">必填</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-edge-muted">
                        {activeEndpoint.parameters.map((param) => (
                          <tr key={`${param.in}:${param.name}`}>
                            <td className="px-2.5 py-1.5 font-mono typography-micro">{param.name}</td>
                            <td className="px-2.5 py-1.5 typography-micro text-muted-foreground">{param.in}</td>
                            <td className="px-2.5 py-1.5 font-mono typography-micro text-muted-foreground">
                              {parsedDoc ? describeSchemaType(param.schema, parsedDoc.schemas) : 'string'}
                            </td>
                            <td className="px-2.5 py-1.5 typography-micro">
                              {param.required ? '是' : '否'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeEndpoint.requestBodySchema && parsedDoc ? (
                <div className="flex flex-col gap-2">
                  <h4 className="typography-ui-label font-semibold text-foreground">
                    {t('studio.api.body')} {activeEndpoint.requestBodyRequired ? '(必填)' : '(可选)'}
                  </h4>
                  {renderSchemaFields(activeEndpoint.requestBodySchema, parsedDoc.schemas, (field) =>
                    handleAttach(activeEndpoint, field),
                  )}
                </div>
              ) : null}

              <div className="flex flex-col gap-2">
                <h4 className="typography-ui-label font-semibold text-foreground">响应定义</h4>
                <div className="flex flex-col gap-2">
                  {activeEndpoint.responses.map((resp) => (
                    <div key={resp.status} className="oc-tile min-w-0 rounded-lg p-3">
                      <div className="flex items-center gap-2 text-xs">
                        <span className={cn('rounded px-1.5 py-0.5 font-mono font-semibold', studioBadge(resp.status.startsWith('2') ? 'success' : 'neutral').className)}>
                          {resp.status}
                        </span>
                        <span className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{resp.description || 'Response'}</span>
                      </div>
                      {resp.schema && parsedDoc ? (
                        <div className="mt-2">
                          {renderSchemaFields(resp.schema, parsedDoc.schemas, (field) =>
                            handleAttach(activeEndpoint, field),
                          )}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </StudioQueryBody>
      {lastPinnedHint && (
        <span
          role="status"
          data-openapi-pinned-hint="true"
          className="oc-surface-floating oc-glass-floating pointer-events-none absolute inset-e-3 bottom-3 z-20 max-w-[90%] [overflow-wrap:anywhere] rounded-lg px-3 py-2 typography-meta text-foreground"
        >
          {lastPinnedHint}
        </span>
      )}
    </div>
  );
};

export const OpenApiDocView: React.FC<OpenApiDocViewProps> = ({ targetDirectory, sliceId }) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  const scopeKey = `${normalizedTargetDirectory}::${sliceId ?? ''}`;
  return (
    <OpenApiDocContent
      key={scopeKey}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
