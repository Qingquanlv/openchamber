import { runtimeFetch } from '@/lib/runtime-fetch';
import { sanitizeRecordedUrl } from '@/lib/app-studio/urlSanitizer';
import {
  buildDiagnosticsScopeKey,
  useAppStudioDiagnosticsStore,
} from '@/stores/useAppStudioDiagnosticsStore';
import type { ParsedOpenApiEndpoint } from './openApiSpecParser';

export interface TryItResponseState {
  endpoint: string;
  status: number;
  durationMs: number;
  url: string;
  bodyText: string;
}

export function buildTryItRequestUrl(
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

export function formatTryItResponseBody(rawText: string): string {
  if (!rawText.trim()) return rawText;
  try {
    return JSON.stringify(JSON.parse(rawText), null, 2);
  } catch {
    return rawText;
  }
}

export function resolveTryItAllowedOrigins(previewOrigin: string | null | undefined): string[] {
  const allowed: string[] = [];
  const windowOrigin = globalThis.window?.location?.origin;
  if (windowOrigin) allowed.push(windowOrigin);
  const trimmedPreview = previewOrigin?.trim();
  if (trimmedPreview) allowed.push(trimmedPreview);
  return allowed;
}

export function recordTryItHttpRequest(input: {
  targetDirectory: string;
  sliceId: string | null;
  method: string;
  requestUrl: string;
  previewOrigin: string | null | undefined;
  status: number;
  ok: boolean;
  durationMs: number;
  error?: string;
}): void {
  const scopeKey = buildDiagnosticsScopeKey(input.targetDirectory, input.sliceId);
  if (!scopeKey) return;
  const sanitized = sanitizeRecordedUrl(
    input.requestUrl,
    resolveTryItAllowedOrigins(input.previewOrigin),
  );
  if (!sanitized) return;
  useAppStudioDiagnosticsStore.getState().recordHttpRequest(scopeKey, {
    method: input.method.toUpperCase(),
    url: sanitized.url,
    pathname: sanitized.pathname,
    sameOrigin: sanitized.sameOrigin,
    status: input.status,
    ok: input.ok,
    durationMs: input.durationMs,
    timestamp: Date.now(),
    route: sanitized.pathname,
    error: input.error,
  });
}

export async function executeTryItRequest(input: {
  targetDirectory: string;
  sliceId: string | null;
  cleanBaseUrl: string;
  isHostedStudio: boolean;
  endpoint: ParsedOpenApiEndpoint;
  paramDrafts: { [key: string]: string };
  bearerToken: string;
  bodyDraft: string;
  previewOrigin: string | null | undefined;
  invalidTokenMessage: string;
}): Promise<{ response: TryItResponseState } | { error: string }> {
  if (!input.cleanBaseUrl) {
    return {
      error: input.isHostedStudio
        ? '尚未就绪 Preview 服务地址，请在上方填写目标服务 Base URL 后再发送请求。'
        : '请先在“应用设置”中绑定 Preview 端口，或在上方填写目标服务 Base URL 后再发送请求。',
    };
  }
  const headers = new Headers({ Accept: 'application/json' });
  if (input.bearerToken.trim()) {
    try {
      headers.set('Authorization', `Bearer ${input.bearerToken.trim()}`);
    } catch {
      return { error: input.invalidTokenMessage };
    }
  }
  const hasBodyMethod = input.endpoint.method !== 'GET' && input.endpoint.method !== 'HEAD';
  const requestInit: RequestInit = { method: input.endpoint.method, headers };
  if (hasBodyMethod && input.bodyDraft.trim()) {
    headers.set('Content-Type', 'application/json');
    requestInit.body = input.bodyDraft;
  }

  const startedAt = performance.now();
  const requestUrl = buildTryItRequestUrl(input.cleanBaseUrl, input.endpoint, input.paramDrafts);
  try {
    const response = await runtimeFetch(requestUrl, requestInit);
    const bodyText = formatTryItResponseBody(await response.text());
    const durationMs = Math.round(performance.now() - startedAt);
    recordTryItHttpRequest({
      targetDirectory: input.targetDirectory,
      sliceId: input.sliceId,
      method: input.endpoint.method,
      requestUrl,
      previewOrigin: input.previewOrigin,
      status: response.status,
      ok: response.ok,
      durationMs,
      error: response.ok ? undefined : `HTTP ${response.status}`,
    });
    return {
      response: {
        endpoint: input.endpoint.id,
        status: response.status,
        durationMs,
        url: requestUrl,
        bodyText,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : '请求执行失败';
    recordTryItHttpRequest({
      targetDirectory: input.targetDirectory,
      sliceId: input.sliceId,
      method: input.endpoint.method,
      requestUrl,
      previewOrigin: input.previewOrigin,
      status: 0,
      ok: false,
      durationMs: Math.round(performance.now() - startedAt),
      error: message,
    });
    return { error: message };
  }
}
