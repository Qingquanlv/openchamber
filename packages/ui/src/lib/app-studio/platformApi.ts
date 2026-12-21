import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';

const PLATFORM_API_BASE = '/api/platform/v1';

const platformUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  full_name: z.string().nullable().optional(),
  is_active: z.boolean().default(true),
  is_superuser: z.boolean().default(false),
  monthly_budget_usd: z.number().default(25),
  daily_limit_usd: z.number().default(5),
});

export type PlatformUser = z.infer<typeof platformUserSchema>;

const platformUsersListSchema = z.object({
  data: z.array(platformUserSchema),
  count: z.number(),
});

const adminAppSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  status: z.string(),
  owner_id: z.string(),
  owner_email: z.string(),
  gitlab_path_with_namespace: z.string(),
  workspace_status: z.string().nullable().optional(),
  last_active_at: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
});

export type AdminApp = z.infer<typeof adminAppSchema>;

const adminAppsListSchema = z.object({
  data: z.array(adminAppSchema),
  count: z.number(),
});

const adminWorkspaceSchema = z.object({
  id: z.string(),
  app_id: z.string(),
  app_name: z.string(),
  owner_email: z.string(),
  container_name: z.string(),
  container_id: z.string().nullable().optional(),
  status: z.string(),
  last_active_at: z.string().nullable().optional(),
  sync_error: z.string().nullable().optional(),
});

export type AdminWorkspace = z.infer<typeof adminWorkspaceSchema>;

const adminWorkspacesListSchema = z.object({
  data: z.array(adminWorkspaceSchema),
  count: z.number(),
});

const platformAuthProvidersSchema = z.object({
  password: z.boolean().default(true),
  google: z.boolean().default(false),
});

export type PlatformAuthProviders = z.infer<typeof platformAuthProvidersSchema>;

const accountCreditsSchema = z.object({
  monthly_spend_usd: z.number(),
  monthly_budget_usd: z.number(),
  renews_at: z.string().nullable().optional(),
  daily_spend_usd: z.number(),
  daily_limit_usd: z.number(),
});

export type AccountCredits = z.infer<typeof accountCreditsSchema>;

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

const studioAppsListSchema = z.object({
  data: z.array(studioAppSchema),
  count: z.number(),
});

type StudioAppsList = z.infer<typeof studioAppsListSchema>;

const workspaceStatusSchema = z.object({
  id: z.string().optional(),
  app_id: z.string(),
  container_name: z.string().optional(),
  status: z.string(),
  last_active_at: z.string().nullable().optional(),
  sync_error: z.string().nullable().optional(),
});

type WorkspaceStatus = z.infer<typeof workspaceStatusSchema>;

const gatewayTicketSchema = z.object({
  ticket: z.string(),
  redirect_url: z.string(),
});

type GatewayTicket = z.infer<typeof gatewayTicketSchema>;

const messageSchema = z.object({
  message: z.string(),
});

const tokenResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.string().optional(),
});

const errorDetailSchema = z.object({
  detail: z.union([z.string(), z.array(z.object({ msg: z.string().optional() }))]).optional(),
  message: z.string().optional(),
});

export class PlatformApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'PlatformApiError';
    this.status = status;
  }
}

async function parseError(response: Response): Promise<PlatformApiError> {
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
  return new PlatformApiError(detail, response.status);
}

async function platformFetchJson<T>(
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

const STUDIO_HOST_PATTERN = /^([0-9a-f-]+)-studio\.(.+)$/i;

let cachedPortalOrigin: string | null = null;
const portalOriginListeners = new Set<() => void>();

function normalizeHttpOrigin(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function setCachedPortalOrigin(origin: string | null | undefined): void {
  const next = normalizeHttpOrigin(origin);
  if (next === cachedPortalOrigin) return;
  cachedPortalOrigin = next;
  for (const listener of portalOriginListeners) {
    listener();
  }
}

export function subscribePortalOrigin(listener: () => void): () => void {
  portalOriginListeners.add(listener);
  return () => {
    portalOriginListeners.delete(listener);
  };
}

export function extractStudioAppIdFromHostname(
  hostname: string = globalThis.window?.location?.hostname ?? '',
): string | null {
  const match = STUDIO_HOST_PATTERN.exec(hostname.trim());
  return match?.[1] ?? null;
}

export function buildPortalNavigationUrl(targetPath: string): string {
  const normalized = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
  const configuredOrigin =
    cachedPortalOrigin ??
    normalizeHttpOrigin(
      (import.meta.env as Record<string, string | undefined> | undefined)
        ?.VITE_PLATFORM_PORTAL_ORIGIN,
    );
  if (configuredOrigin) {
    return `${configuredOrigin}${normalized}`;
  }
  const loc = globalThis.window?.location;
  if (!loc) return normalized;
  const match = STUDIO_HOST_PATTERN.exec(loc.hostname.trim());
  if (!match?.[2]) return normalized;
  const portSuffix = loc.port ? `:${loc.port}` : '';
  return `${loc.protocol}//${match[2]}${portSuffix}${normalized}`;
}

export function getAppDownloadUrl(appId: string): string {
  return `${PLATFORM_API_BASE}/apps/${encodeURIComponent(appId)}/download`;
}

export const platformApi = {
  getProviders(): Promise<PlatformAuthProviders> {
    return platformFetchJson('/login/providers', platformAuthProvidersSchema);
  },

  loginWithPassword(email: string, password: string): Promise<z.infer<typeof tokenResponseSchema>> {
    const body = new URLSearchParams();
    body.set('username', email);
    body.set('password', password);
    return platformFetchJson('/login/access-token', tokenResponseSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
  },

  logout(): Promise<{ message: string }> {
    return platformFetchJson('/login/logout', messageSchema, { method: 'POST' });
  },

  getMe(): Promise<PlatformUser> {
    return platformFetchJson('/login/me', platformUserSchema);
  },

  getCredits(): Promise<AccountCredits> {
    return platformFetchJson('/account/credits', accountCreditsSchema);
  },

  listApps(options?: { recent?: boolean; limit?: number }): Promise<StudioAppsList> {
    const params = new URLSearchParams();
    if (options?.recent) params.set('recent', 'true');
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    const query = params.toString();
    return platformFetchJson(`/apps${query ? `?${query}` : ''}`, studioAppsListSchema);
  },

  createApp(input: {
    name?: string;
    initial_prompt: string;
    template_repo?: string;
  }): Promise<StudioApp> {
    return platformFetchJson('/apps', studioAppSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  },

  createSiblingApp(
    currentAppId: string,
    input: {
      name?: string;
      initial_prompt: string;
      template_repo?: string;
    },
  ): Promise<StudioApp> {
    return platformFetchJson(`/apps/${encodeURIComponent(currentAppId)}/siblings`, studioAppSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  },

  queueSiblingAppPrompt(
    currentAppId: string,
    targetAppId: string,
    input: {
      initial_prompt: string;
    },
  ): Promise<StudioApp> {
    return platformFetchJson(
      `/apps/${encodeURIComponent(currentAppId)}/siblings/${encodeURIComponent(targetAppId)}/queue-prompt`,
      studioAppSchema,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      },
    );
  },

  async getApp(appId: string): Promise<StudioApp> {
    const app = await platformFetchJson(`/apps/${encodeURIComponent(appId)}`, studioAppSchema);
    if (app.portal_origin) {
      setCachedPortalOrigin(app.portal_origin);
    }
    return app;
  },

  consumeInitialPrompt(appId: string): Promise<StudioApp> {
    return platformFetchJson(
      `/apps/${encodeURIComponent(appId)}/consume-prompt`,
      studioAppSchema,
      { method: 'POST' },
    );
  },

  deleteApp(appId: string): Promise<{ message: string }> {
    return platformFetchJson(`/apps/${encodeURIComponent(appId)}`, messageSchema, {
      method: 'DELETE',
    });
  },

  startWorkspace(appId: string): Promise<WorkspaceStatus> {
    return platformFetchJson(
      `/apps/${encodeURIComponent(appId)}/workspace/start`,
      workspaceStatusSchema,
      { method: 'POST' },
    );
  },

  getWorkspaceStatus(appId: string): Promise<WorkspaceStatus> {
    return platformFetchJson(
      `/apps/${encodeURIComponent(appId)}/workspace/status`,
      workspaceStatusSchema,
    );
  },

  mintTicket(appId: string, scope: 'studio' | 'preview'): Promise<GatewayTicket> {
    return platformFetchJson(
      `/apps/${encodeURIComponent(appId)}/tickets`,
      gatewayTicketSchema,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope }),
      },
    );
  },

  adminListUsers(): Promise<z.infer<typeof platformUsersListSchema>> {
    return platformFetchJson('/users/', platformUsersListSchema);
  },

  adminCreateUser(input: {
    email: string;
    password: string;
    full_name?: string | null;
    is_superuser?: boolean;
    monthly_budget_usd?: number;
    daily_limit_usd?: number;
  }): Promise<PlatformUser> {
    return platformFetchJson('/users/', platformUserSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  },

  adminUpdateUser(
    userId: string,
    input: {
      full_name?: string | null;
      is_active?: boolean;
      is_superuser?: boolean;
      monthly_budget_usd?: number;
      daily_limit_usd?: number;
    },
  ): Promise<PlatformUser> {
    return platformFetchJson(`/users/${encodeURIComponent(userId)}`, platformUserSchema, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
  },

  adminDeleteUser(userId: string): Promise<{ message: string }> {
    return platformFetchJson(`/users/${encodeURIComponent(userId)}`, messageSchema, {
      method: 'DELETE',
    });
  },

  adminListApps(): Promise<z.infer<typeof adminAppsListSchema>> {
    return platformFetchJson('/admin/apps', adminAppsListSchema);
  },

  adminArchiveApp(appId: string): Promise<{ message: string }> {
    return platformFetchJson(`/admin/apps/${encodeURIComponent(appId)}`, messageSchema, {
      method: 'DELETE',
    });
  },

  adminListWorkspaces(): Promise<z.infer<typeof adminWorkspacesListSchema>> {
    return platformFetchJson('/admin/workspaces', adminWorkspacesListSchema);
  },

  adminStopWorkspace(appId: string): Promise<WorkspaceStatus> {
    return platformFetchJson(
      `/admin/workspaces/${encodeURIComponent(appId)}/stop`,
      workspaceStatusSchema,
      { method: 'POST' },
    );
  },
};
