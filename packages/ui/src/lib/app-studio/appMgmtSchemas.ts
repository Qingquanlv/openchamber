import { z } from 'zod';
import { studioHealthSchema, studioSettingsSchema } from './apiSchemas';

export const studioHealthWithCapabilitiesSchema = studioHealthSchema.extend({
  read_only: z.boolean().optional(),
});
export type StudioHealthWithCapabilities = z.infer<typeof studioHealthWithCapabilitiesSchema>;

export const studioSettingsWithProtectedSchema = studioSettingsSchema.extend({
  protected_env_keys: z.array(z.string()).default([]),
});
export type StudioSettingsWithProtected = z.infer<typeof studioSettingsWithProtectedSchema>;

export const studioDatabaseEngineSchema = z.enum([
  'postgresql',
  'mysql',
  'sqlite',
  'unconfigured',
  'unsupported',
]);
export type StudioDatabaseEngine = z.infer<typeof studioDatabaseEngineSchema>;

export const studioDatabaseStatusSchema = z.object({
  schema_version: z.literal('1').default('1'),
  configured: z.boolean(),
  reachable: z.boolean(),
  engine: studioDatabaseEngineSchema,
  read_only_override: z.boolean().default(false),
  code: z.string().nullable().default(null),
  error: z.string().nullable().default(null),
});
export type StudioDatabaseStatusV1 = z.infer<typeof studioDatabaseStatusSchema>;

export const studioAuthorizationModeSchema = z.enum([
  'public',
  'authenticated',
  'permission',
  'roles',
  'superuser',
  'unknown',
]);
export type StudioAuthorizationMode = z.infer<typeof studioAuthorizationModeSchema>;

export const studioAuthorizationCellSchema = z.enum(['own', 'all', 'deny', 'unknown']);
export type StudioAuthorizationCell = z.infer<typeof studioAuthorizationCellSchema>;

export const studioAuthorizationRoleSchema = z.object({
  code: z.string(),
  name: z.string(),
  source_file: z.string(),
  line: z.number(),
});
export type StudioAuthorizationRoleV1 = z.infer<typeof studioAuthorizationRoleSchema>;

export const studioAuthorizationRouteSchema = z.object({
  route_id: z.string(),
  method: z.string(),
  path: z.string(),
  module: z.string(),
  source_file: z.string(),
  line: z.number(),
  mode: studioAuthorizationModeSchema,
  permission: z.string().nullable(),
  all_records: z.boolean(),
  source_dependency: z.string().nullable(),
  cells: z.record(z.string(), studioAuthorizationCellSchema),
});
export type StudioAuthorizationRouteV1 = z.infer<typeof studioAuthorizationRouteSchema>;

export const studioAuthorizationSchema = z.object({
  schema_version: z.literal('1').default('1'),
  slice_id: z.string().nullable().default(null),
  source_digest: z.string(),
  roles: z.array(studioAuthorizationRoleSchema),
  routes: z.array(studioAuthorizationRouteSchema),
});
export type StudioAuthorizationV1 = z.infer<typeof studioAuthorizationSchema>;

export const studioBackendLogLevelSchema = z.enum(['error', 'warn', 'info', 'debug']);
export type StudioBackendLogLevel = z.infer<typeof studioBackendLogLevelSchema>;

export const studioBackendLogEntrySchema = z.object({
  id: z.number(),
  raw: z.string(),
  level: studioBackendLogLevelSchema,
  timestamp: z.string().nullable(),
});
export type StudioBackendLogEntry = z.infer<typeof studioBackendLogEntrySchema>;

export const studioBackendLogsSchema = z.object({
  exists: z.boolean(),
  truncated: z.boolean(),
  totalLines: z.number(),
  entries: z.array(studioBackendLogEntrySchema),
});
export type StudioBackendLogsResponse = z.infer<typeof studioBackendLogsSchema>;

export const studioPreviewReadResultSchema = z.object({
  status: z.number(),
  ok: z.boolean(),
  durationMs: z.number(),
  contentType: z.string(),
  bodyText: z.string(),
  redirected: z.boolean(),
  redirectLocation: z.string().nullable(),
});
export type StudioPreviewReadResult = z.infer<typeof studioPreviewReadResultSchema>;

export const studioAppUserItemSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String).optional(),
  email: z.string().nullable().optional(),
  username: z.string().nullable().optional(),
  name: z.string().nullable().optional(),
  full_name: z.string().nullable().optional(),
  display_name: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  role: z.string().nullable().optional(),
  roles: z.array(z.string()).optional(),
  status: z.string().nullable().optional(),
  is_active: z.boolean().optional(),
  is_superuser: z.boolean().optional(),
  is_verified: z.boolean().optional(),
  created_at: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
  last_login_at: z.string().nullable().optional(),
});
export type StudioAppUserItem = z.infer<typeof studioAppUserItemSchema>;

export const studioAppUsersPageSchema = z.object({
  items: z.array(studioAppUserItemSchema).default([]),
  total: z.number().nullable().default(null),
  limit: z.number().int().positive().default(20),
  offset: z.number().int().nonnegative().default(0),
  has_more: z.boolean().optional(),
  source_path: z.string().default(''),
});
export type StudioAppUsersPage = z.infer<typeof studioAppUsersPageSchema>;

const rawUsersEnvelopeSchema = z.union([
  z.array(studioAppUserItemSchema),
  z.object({
    items: z.array(studioAppUserItemSchema).optional(),
    users: z.array(studioAppUserItemSchema).optional(),
    data: z.array(studioAppUserItemSchema).optional(),
    results: z.array(studioAppUserItemSchema).optional(),
    total: z.number().nullable().optional(),
    count: z.number().nullable().optional(),
    total_count: z.number().nullable().optional(),
    limit: z.number().int().positive().optional(),
    offset: z.number().int().nonnegative().optional(),
    skip: z.number().int().nonnegative().optional(),
    has_more: z.boolean().optional(),
  }),
]);

export function parseStudioAppUsersBody(
  bodyText: string,
  limit: number,
  offset: number,
  sourcePath: string,
): StudioAppUsersPage | null {
  let decoded: unknown;
  try {
    decoded = JSON.parse(bodyText);
  } catch {
    return null;
  }
  const parsed = rawUsersEnvelopeSchema.safeParse(decoded);
  if (!parsed.success) {
    return null;
  }
  if (Array.isArray(parsed.data)) {
    return studioAppUsersPageSchema.parse({
      items: parsed.data,
      total: null,
      limit,
      offset,
      source_path: sourcePath,
    });
  }
  const items =
    parsed.data.items ??
    parsed.data.users ??
    parsed.data.results ??
    parsed.data.data;
  if (!items) {
    return null;
  }
  const total = parsed.data.total ?? parsed.data.count ?? parsed.data.total_count ?? null;
  return studioAppUsersPageSchema.parse({
    items,
    total,
    limit: parsed.data.limit ?? limit,
    offset: parsed.data.offset ?? parsed.data.skip ?? offset,
    has_more: parsed.data.has_more,
    source_path: sourcePath,
  });
}

export const httpRequestBridgePayloadSchema = z.object({
  method: z.string().default('GET'),
  url: z.string().default(''),
  pathname: z.string().default('/'),
  sameOrigin: z.boolean().default(true),
  status: z.number().default(0),
  ok: z.boolean().default(false),
  durationMs: z.number().default(0),
  timestamp: z.number().default(0),
  route: z.string().default('/'),
  error: z.string().optional(),
});
export type HttpRequestBridgePayload = z.infer<typeof httpRequestBridgePayloadSchema>;
