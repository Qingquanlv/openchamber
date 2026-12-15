import { z } from 'zod';

export type GlobalChatGuardMode = 'global-chat' | 'requirement' | 'slice';

export interface GlobalChatGuardInput {
  paths: readonly string[];
  mode?: GlobalChatGuardMode | undefined;
  prompt?: string | undefined;
}

export interface GlobalChatGuardDecision {
  allowed: boolean;
  reason?: 'schema_or_route_change';
  blockedPaths: string[];
  suggestedSliceTitle?: string;
}

export const globalChatGuardRequestSchema = z.object({
  paths: z.array(z.string()).optional(),
  candidatePaths: z.array(z.string()).optional(),
  files: z.array(z.string()).optional(),
  mode: z.enum(['global-chat', 'requirement', 'slice']).optional(),
  prompt: z.string().optional(),
  message: z.string().optional(),
}).superRefine((value, ctx) => {
  if (!value.paths && !value.candidatePaths && !value.files) {
    ctx.addIssue({
      code: 'custom',
      message: 'paths array is required',
      path: ['paths'],
    });
  }
});

const FRONTEND_EXTENSIONS = /\.(?:tsx|jsx|css|scss|sass|less|html|svg|md)$/i;
const PYTHON_FILE = /\.py$/i;
const SQL_FILE = /\.sql$/i;
const ALEMBIC_OR_MIGRATION_PATH = /(?:^|\/)(?:alembic\.ini|alembic\/.+|migrations\/.+\.(?:py|sql))$/i;
const PRISMA_SCHEMA = /(?:^|\/)prisma\/schema\.prisma$/i;
const API_SCHEMA_FILE = /(?:^|\/)(?:openapi|swagger|[^/]*api[-_.]?schema[^/]*)\.(?:json|ya?ml)$/i;
const BACKEND_SCRIPT_ROUTE_OR_MODEL = /(?:^|\/)(?:backend|server|api)\/.*(?:route|router|controller|model|schema|migration|endpoint|handler).*\.[cm]?[jt]s$/i;

const normalizeCandidatePath = (rawPath: string): string =>
  rawPath.trim().replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');

export const isBackendOrContractMutationPath = (rawPath: string): boolean => {
  const normalized = normalizeCandidatePath(rawPath);
  if (!normalized) return false;
  if (ALEMBIC_OR_MIGRATION_PATH.test(normalized)) return true;
  if (PRISMA_SCHEMA.test(normalized)) return true;
  if (SQL_FILE.test(normalized)) return true;
  if (API_SCHEMA_FILE.test(normalized)) return true;
  if (PYTHON_FILE.test(normalized)) return true;
  if (FRONTEND_EXTENSIONS.test(normalized)) return false;
  return BACKEND_SCRIPT_ROUTE_OR_MODEL.test(normalized);
};

const deriveSuggestedSliceTitle = (blockedPaths: readonly string[], prompt?: string): string => {
  const cleanedPrompt = prompt?.replace(/\s+/g, ' ').trim() ?? '';
  if (cleanedPrompt) {
    return cleanedPrompt.length > 60 ? `${cleanedPrompt.slice(0, 57)}...` : cleanedPrompt;
  }
  const hasSchemaOrMigration = blockedPaths.some((entry) =>
    /(?:alembic|migrations|models?|schemas?|prisma|\.sql$)/i.test(entry),
  );
  const hasRoutesOrApi = blockedPaths.some((entry) =>
    /(?:routers?|routes?|endpoints?|openapi|swagger|api)/i.test(entry),
  );
  if (hasSchemaOrMigration && hasRoutesOrApi) return 'Update data model and API routes';
  if (hasSchemaOrMigration) return 'Update database schema and models';
  if (hasRoutesOrApi) return 'Update backend API endpoints';
  return 'Update backend implementation';
};

export function evaluateGlobalChatEditGuard(input: GlobalChatGuardInput): GlobalChatGuardDecision {
  const mode = input.mode ?? 'global-chat';
  if (mode !== 'global-chat') {
    return { allowed: true, blockedPaths: [] };
  }

  const seen = new Set<string>();
  const blockedPaths: string[] = [];
  for (const rawPath of input.paths) {
    const normalized = normalizeCandidatePath(rawPath);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    if (isBackendOrContractMutationPath(normalized)) {
      blockedPaths.push(normalized);
    }
  }

  if (blockedPaths.length === 0) {
    return { allowed: true, blockedPaths: [] };
  }

  return {
    allowed: false,
    reason: 'schema_or_route_change',
    blockedPaths,
    suggestedSliceTitle: deriveSuggestedSliceTitle(blockedPaths, input.prompt),
  };
}
