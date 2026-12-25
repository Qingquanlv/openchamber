import { z } from 'zod';
import type { JsonValue } from '@/lib/app-studio/apiSchemas';

const jsonScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([jsonScalarSchema, z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)]),
);
const jsonRecordSchema = z.record(z.string(), jsonValueSchema);

const schemaNodeSchema: z.ZodType<OpenApiSchemaNode> = z.lazy(() =>
  z.object({
    $ref: z.string().optional(),
    type: z.union([z.string(), z.array(z.string())]).optional(),
    format: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    required: z.array(z.string()).optional(),
    enum: z.array(jsonValueSchema).optional(),
    default: jsonValueSchema.optional(),
    example: jsonValueSchema.optional(),
    'x-python-type': z.string().optional(),
    properties: z.record(z.string(), schemaNodeSchema).optional(),
    items: schemaNodeSchema.optional(),
    anyOf: z.array(schemaNodeSchema).optional(),
    oneOf: z.array(schemaNodeSchema).optional(),
    allOf: z.array(schemaNodeSchema).optional(),
  }),
);

export interface OpenApiSchemaNode {
  $ref?: string;
  type?: string | string[];
  format?: string;
  title?: string;
  description?: string;
  required?: string[];
  enum?: JsonValue[];
  default?: JsonValue;
  example?: JsonValue;
  'x-python-type'?: string;
  properties?: { [key: string]: OpenApiSchemaNode };
  items?: OpenApiSchemaNode;
  anyOf?: OpenApiSchemaNode[];
  oneOf?: OpenApiSchemaNode[];
  allOf?: OpenApiSchemaNode[];
}

const parameterSchema = z.object({
  name: z.string(),
  in: z.enum(['path', 'query', 'header', 'cookie']).default('query'),
  required: z.boolean().optional(),
  description: z.string().optional(),
  schema: schemaNodeSchema.optional(),
});

const mediaContentSchema = z.object({
  schema: schemaNodeSchema.optional(),
});

const requestBodySchema = z.object({
  required: z.boolean().optional(),
  description: z.string().optional(),
  content: z.record(z.string(), mediaContentSchema).optional(),
});

const responseEntrySchema = z.object({
  description: z.string().optional(),
  content: z.record(z.string(), mediaContentSchema).optional(),
});

const operationSchema = z.object({
  operationId: z.string().optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  parameters: z.array(parameterSchema).optional(),
  requestBody: requestBodySchema.optional(),
  responses: z.record(z.string(), responseEntrySchema).optional(),
});

const openApiDocSchema = z.object({
  openapi: z.string().optional(),
  info: z
    .object({
      title: z.string().optional(),
      version: z.string().optional(),
      description: z.string().optional(),
    })
    .optional(),
  paths: z.record(z.string(), z.record(z.string(), operationSchema)).optional(),
  components: z
    .object({
      schemas: z.record(z.string(), schemaNodeSchema).optional(),
    })
    .optional(),
});

export type OpenApiParameter = z.infer<typeof parameterSchema>;

export interface ParsedOpenApiEndpoint {
  id: string;
  signature: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS' | 'HEAD';
  path: string;
  tag: string;
  summary: string;
  description: string;
  operationId: string;
  changed: boolean;
  parameters: OpenApiParameter[];
  requestBodySchema: OpenApiSchemaNode | null;
  requestBodyRequired: boolean;
  responses: Array<{ status: string; description: string; schema: OpenApiSchemaNode | null }>;
}

export interface ParsedOpenApiDocument {
  title: string;
  version: string;
  description: string;
  schemas: { [name: string]: OpenApiSchemaNode };
  endpoints: ParsedOpenApiEndpoint[];
}

const HTTP_METHOD_MAP = new Map<string, ParsedOpenApiEndpoint['method']>([
  ['get', 'GET'],
  ['post', 'POST'],
  ['put', 'PUT'],
  ['patch', 'PATCH'],
  ['delete', 'DELETE'],
  ['options', 'OPTIONS'],
  ['head', 'HEAD'],
]);

export function normalizePathAliases(method: string, routePath: string): string[] {
  const upper = method.toUpperCase();
  const stripped = routePath.replace(/\/+$/, '') || '/';
  const withSlash = routePath === '/' ? '/' : `${stripped}/`;
  return [`${upper} ${routePath}`, `${upper} ${stripped}`, `${upper} ${withSlash}`];
}

export function resolveSchemaRef(
  node: OpenApiSchemaNode | null | undefined,
  schemas: { [name: string]: OpenApiSchemaNode },
  visited: ReadonlySet<string> = new Set(),
): OpenApiSchemaNode | null {
  if (!node) return null;
  const ref = node.$ref;
  if (!ref) return node;
  const prefix = '#/components/schemas/';
  if (!ref.startsWith(prefix)) return node;
  const name = ref.slice(prefix.length);
  if (!name || visited.has(name)) return node;
  const resolved = schemas[name];
  if (!resolved) return node;
  const nextVisited = new Set(visited);
  nextVisited.add(name);
  return resolveSchemaRef(resolved, schemas, nextVisited);
}

export function describeSchemaType(
  node: OpenApiSchemaNode | null | undefined,
  schemas: { [name: string]: OpenApiSchemaNode },
): string {
  if (!node) return 'any';
  if (node.$ref) {
    const refName = node.$ref.replace('#/components/schemas/', '');
    return refName || 'object';
  }
  if (node['x-python-type']) {
    return node['x-python-type'];
  }
  const unionParts = node.anyOf ?? node.oneOf;
  if (unionParts && unionParts.length > 0) {
    return unionParts.map((part) => describeSchemaType(part, schemas)).join(' | ');
  }
  if (node.allOf && node.allOf.length > 0) {
    return node.allOf.map((part) => describeSchemaType(part, schemas)).join(' & ');
  }
  const baseType = Array.isArray(node.type) ? node.type.join(' | ') : node.type;
  if (baseType === 'array') {
    const itemType = describeSchemaType(node.items, schemas);
    return `${itemType}[]`;
  }
  if (node.format && baseType) {
    return `${baseType} (${node.format})`;
  }
  return baseType ?? 'object';
}

export function buildSampleValue(
  node: OpenApiSchemaNode | null | undefined,
  schemas: { [name: string]: OpenApiSchemaNode },
  depth = 0,
  visited: ReadonlySet<string> = new Set(),
): JsonValue {
  if (!node || depth > 4) return {};
  if (node.example !== undefined) return node.example;
  if (node.default !== undefined) return node.default;
  if (node.enum && node.enum.length > 0) return node.enum[0] ?? '';

  if (node.$ref) {
    const prefix = '#/components/schemas/';
    const name = node.$ref.startsWith(prefix) ? node.$ref.slice(prefix.length) : '';
    if (!name || visited.has(name) || !schemas[name]) return {};
    const nextVisited = new Set(visited);
    nextVisited.add(name);
    return buildSampleValue(schemas[name], schemas, depth + 1, nextVisited);
  }

  if (node.allOf && node.allOf.length > 0) {
    const merged: { [key: string]: JsonValue } = {};
    for (const part of node.allOf) {
      const sample = jsonRecordSchema.safeParse(buildSampleValue(part, schemas, depth + 1, visited));
      if (sample.success) {
        Object.assign(merged, sample.data);
      }
    }
    return merged;
  }

  const branch = (node.anyOf ?? node.oneOf)?.find(
    (entry) => entry.type !== 'null',
  );
  if (branch) {
    return buildSampleValue(branch, schemas, depth + 1, visited);
  }

  const primaryType = Array.isArray(node.type)
    ? node.type.find((entry) => entry !== 'null') ?? node.type[0]
    : node.type;

  if (primaryType === 'integer' || primaryType === 'number') return 0;
  if (primaryType === 'boolean') return false;
  if (primaryType === 'string') {
    if (node.format === 'email') return 'user@example.com';
    if (node.format === 'uuid') return '00000000-0000-0000-0000-000000000000';
    if (node.format === 'date-time') return '2026-01-01T00:00:00Z';
    return '';
  }
  if (primaryType === 'array') {
    return node.items ? [buildSampleValue(node.items, schemas, depth + 1, visited)] : [];
  }

  const out: { [key: string]: JsonValue } = {};
  if (node.properties) {
    for (const [propName, propSchema] of Object.entries(node.properties)) {
      out[propName] = buildSampleValue(propSchema, schemas, depth + 1, visited);
    }
  }
  return out;
}

export function parseOpenApiDocument(
  rawOpenApi: { [key: string]: JsonValue },
  changedSignatures: readonly string[],
): ParsedOpenApiDocument {
  const parsed = openApiDocSchema.safeParse(rawOpenApi);
  if (!parsed.success) {
    return {
      title: 'FastAPI App',
      version: '1.0.0',
      description: '',
      schemas: {},
      endpoints: [],
    };
  }
  const doc = parsed.data;
  const schemas = doc.components?.schemas ?? {};
  const changedSet = new Set(changedSignatures.map((sig) => sig.trim().toUpperCase()));
  const endpoints: ParsedOpenApiEndpoint[] = [];

  for (const [routePath, methodsMap] of Object.entries(doc.paths ?? {})) {
    for (const [rawMethod, op] of Object.entries(methodsMap)) {
      const method = HTTP_METHOD_MAP.get(rawMethod.toLowerCase());
      if (!method) continue;
      const signature = `${method} ${routePath}`;
      const changed = normalizePathAliases(method, routePath).some((alias) =>
        changedSet.has(alias.toUpperCase()),
      );
      const jsonBody = op.requestBody?.content?.['application/json']?.schema ?? null;
      const responses = Object.entries(op.responses ?? {}).map(([status, resp]) => ({
        status,
        description: resp.description ?? '',
        schema: resp.content?.['application/json']?.schema ?? null,
      }));
      endpoints.push({
        id: signature,
        signature,
        method,
        path: routePath,
        tag: op.tags?.[0] ?? 'default',
        summary: op.summary || op.operationId || routePath,
        description: op.description ?? '',
        operationId: op.operationId ?? '',
        changed,
        parameters: op.parameters ?? [],
        requestBodySchema: jsonBody,
        requestBodyRequired: Boolean(op.requestBody?.required),
        responses,
      });
    }
  }

  endpoints.sort((left, right) => {
    if (left.path !== right.path) return left.path.localeCompare(right.path);
    return left.method.localeCompare(right.method);
  });

  return {
    title: doc.info?.title || 'FastAPI App',
    version: doc.info?.version || '1.0.0',
    description: doc.info?.description || '',
    schemas,
    endpoints,
  };
}
