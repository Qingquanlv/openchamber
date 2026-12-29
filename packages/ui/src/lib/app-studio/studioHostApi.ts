import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { setCachedPortalOrigin } from './hostCapabilities';

const PLATFORM_API_BASE = '/api/platform/v1';

const studioAppSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
});

export type StudioAppSummary = z.infer<typeof studioAppSummarySchema>;

const studioAppSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  initial_prompt: z.string().nullable().optional(),
  initial_prompt_consumed: z.boolean().default(false),
  template_repo: z.string().default('templates/base-fullstack'),
  gitlab_project_id: z.number(),
  gitlab_path_with_namespace: z.string(),
  gitlab_http_url: z.string(),
  status: z.string().default('active'),
  owner_id: z.string(),
  created_at: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
  portal_origin: z.string().nullable().optional(),
  owner_is_superuser: z.boolean().default(false),
  switcher_apps: z.array(studioAppSummarySchema).default([]),
});

export type StudioApp = z.infer<typeof studioAppSchema>;

const gatewayTicketSchema = z.object({
  ticket: z.string(),
  redirect_url: z.string(),
});

const errorDetailSchema = z.object({
  detail: z.union([z.string(), z.array(z.object({ msg: z.string().optional() }))]).optional(),
  message: z.string().optional(),
});

class StudioHostApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'StudioHostApiError';
    this.status = status;
  }
}

async function parseError(response: Response): Promise<StudioHostApiError> {
  let detail = `Request failed (${response.status})`;
  try {
    const raw = await response.text();
    if (raw.trim()) {
      const parsed = errorDetailSchema.safeParse(JSON.parse(raw));
      if (parsed.success) {
        if (Array.isArray(parsed.data.detail)) {
          const firstMsg = parsed.data.detail[0]?.msg;
          if (firstMsg) detail = firstMsg;
        } else if (parsed.data.detail) {
          detail = parsed.data.detail;
        } else if (parsed.data.message) {
          detail = parsed.data.message;
        }
      }
    }
  } catch {
    void 0;
  }
  return new StudioHostApiError(detail, response.status);
}

async function hostFetchJson<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
): Promise<T> {
  const response = await runtimeFetch(`${PLATFORM_API_BASE}${path}`, {
    credentials: 'include',
    ...init,
  });
  if (!response.ok) {
    throw await parseError(response);
  }
  const data: unknown = await response.json();
  return schema.parse(data);
}

export function getAppDownloadUrl(appId: string): string {
  return `${PLATFORM_API_BASE}/apps/${encodeURIComponent(appId)}/download`;
}

let pendingApp: { id: string; current: () => boolean; request: Promise<StudioApp> } | undefined;

export const studioHostApi = {
  getApp(appId: string): Promise<StudioApp> {
    if (pendingApp?.id === appId && pendingApp.current()) return pendingApp.request;
    const current = captureRuntimeInstance();
    const request: Promise<StudioApp> = hostFetchJson(`/apps/${encodeURIComponent(appId)}`, studioAppSchema)
      .then((app) => {
        if (!current()) throw new DOMException('Runtime changed', 'AbortError');
        if (pendingApp?.request === request && app.portal_origin) setCachedPortalOrigin(app.portal_origin);
        return app;
      })
      .finally(() => {
        if (pendingApp?.request === request) pendingApp = undefined;
      });
    pendingApp = { id: appId, current, request };
    return request;
  },

  consumeInitialPrompt(appId: string): Promise<StudioApp> {
    return hostFetchJson(`/apps/${encodeURIComponent(appId)}/consume-prompt`, studioAppSchema, {
      method: 'POST',
    });
  },

  createSiblingApp(
    currentAppId: string,
    input: { name?: string; initial_prompt: string; template_repo?: string },
  ): Promise<StudioApp> {
    return hostFetchJson(`/apps/${encodeURIComponent(currentAppId)}/siblings`, studioAppSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  },

  queueSiblingAppPrompt(
    currentAppId: string,
    targetAppId: string,
    input: { initial_prompt: string },
  ): Promise<StudioApp> {
    return hostFetchJson(
      `/apps/${encodeURIComponent(currentAppId)}/siblings/${encodeURIComponent(targetAppId)}/queue-prompt`,
      studioAppSchema,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
  },

  mintTicket(appId: string, scope: 'studio' | 'preview'): Promise<z.infer<typeof gatewayTicketSchema>> {
    return hostFetchJson(`/apps/${encodeURIComponent(appId)}/tickets`, gatewayTicketSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope }),
    });
  },
};
