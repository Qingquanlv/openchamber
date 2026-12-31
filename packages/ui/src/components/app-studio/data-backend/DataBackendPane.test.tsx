import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { z } from 'zod';

const cartPreviewKey = () => resolvePreviewWorkspaceKey('cart-coupon', '/workspace/.worktrees/shop-app/cart-coupon');

const dom = new Window({ url: 'https://local.test/' });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  history: dom.history,
  localStorage: dom.localStorage,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  HTMLSelectElement: dom.HTMLSelectElement,
  HTMLButtonElement: dom.HTMLButtonElement,
  SVGElement: dom.SVGElement,
  Node: dom.Node,
  DOMParser: dom.DOMParser,
  XMLSerializer: dom.XMLSerializer,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  PointerEvent: dom.PointerEvent,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
};

const previous = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries(globals)) {
  previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

for (const prop of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth'] as const) {
  Object.defineProperty(dom.HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  });
}

const cellUpdateReqSchema = z.object({
  target_dir: z.string(),
  table: z.string(),
  pk_values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  column: z.string(),
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
});

const baselineResetReqSchema = z.object({
  target_dir: z.string(),
  baseline_id: z.string(),
  version: z.string().optional(),
});

const settingsScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
type TestJsonValue =
  | string
  | number
  | boolean
  | null
  | TestJsonValue[]
  | { [key: string]: TestJsonValue };
const testJsonValueSchema: z.ZodType<TestJsonValue> = z.lazy(() =>
  z.union([
    settingsScalarSchema,
    z.array(testJsonValueSchema),
    z.record(z.string(), testJsonValueSchema),
  ]),
);

const settingsPostReqSchema = z.object({
  target_dir: z.string(),
  env_updates: z.record(z.string(), z.string()).optional(),
  mock_sandbox: z.record(z.string(), testJsonValueSchema).optional(),
  webhook_trigger: z
    .object({
      target_url: z.string(),
      payload: z.record(z.string(), settingsScalarSchema).optional(),
      count: z.number().optional(),
      concurrent: z.boolean().optional(),
    })
    .optional(),
});

const previewTargetBodySchema = z.object({
  workspaceKey: z.string(),
  port: z.number(),
});

const couponApplyBodySchema = z.object({
  code: z.string(),
});

interface MockDataBackendState {
  unavailable: boolean;
  healthReadOnly: boolean | null;
  baselinesStatusOverride: (() => Response) | null;
  baselinesOverride: {
    schema_version: '1';
    catalog_path: string;
    database_configured: boolean;
    baselines: Array<{
      module: string;
      baseline_id: string;
      version: string;
      profile_path: string;
      profile_sha256: string;
      dump_path: string;
      dump_sha256: string;
      dump_size_bytes: number;
      integrity_ok: boolean;
      integrity_error: string | null;
      application_id: string;
      schema_id: string;
      table_names: string[];
      guarantees: Array<{
        name: string;
        description: string;
        auth_login_path: string | null;
        checks: Array<{ table: string; column: string; value: string; expect: 'present' | 'absent' }>;
      }>;
      forbidden_checks: Array<{ table: string; column: string; value: string; expect: 'present' | 'absent' }>;
    }>;
  } | null;
  openApiRoute?: { source: string; path: string };
  openApiCalls: Array<{ targetDir: string | null; onlyChanged: boolean; sliceId: string | null }>;
  componentsCalls: Array<{ targetDir: string | null; sliceId: string | null }>;
  componentsPayloadByDir: { [dir: string]: { [key: string]: TestJsonValue } };
  diagramCalls: Array<{ targetDir: string | null; sliceId: string | null; featureId: string | null }>;
  rowCalls: Array<{ targetDir: string | null; table: string; limit: number; offset: number }>;
  cellUpdates: Array<z.infer<typeof cellUpdateReqSchema>>;
  resetBaselineCalls: Array<z.infer<typeof baselineResetReqSchema>>;
  settingsUpdates: Array<z.infer<typeof settingsPostReqSchema>>;
  tryItCalls: Array<{ path: string; method: string; body: string | null }>;
  rawTryItOrRootApiCalls: string[];
  registeredTargets: Array<{ workspaceKey: string; port: number }>;
  orderRows: Array<{ id: number; status: string; total_cents: number; discount_amount?: string; coupon_id: number | null }>;
  totalOrderCount: number | null;
  emptyPreviewTargets: boolean;
  stallCouponsDiagram: boolean;
  enableMultiRoleC4: boolean;
  releaseCouponsDiagram: (() => void) | null;
  envVars: { [key: string]: string };
  missingEnvKeys: string[];
  protectedEnvKeys: string[];
  settingsGetOverride: (() => Response) | null;
  settingsPostOverride:
    | ((body: {
        target_dir: string;
        env_updates?: { [key: string]: string };
      }) => Response | null)
    | null;
  testsOverride: (() => Response) | null;
  databaseStatusOverride: (() => Response) | null;
  mockSandbox: { [key: string]: TestJsonValue };
  externalRequests: string[];
  authorizationCalls: number;
  authorizationOverride: (() => Response) | null;
  previewAuthCalls: Array<{ target_dir: string; actor_id?: string }>;
  previewAuthOverride:
    | ((body: { target_dir: string; actor_id?: string }) => Response | Promise<Response>)
    | null;
  proxyReadCalls: Array<{
    workspaceKey: string;
    method: string;
    path: string;
    appAuthorization?: string;
    appHeaders?: { [key: string]: string };
  }>;
  proxyReadOverride:
    | ((
        body: {
          workspaceKey: string;
          method: string;
          path: string;
          appAuthorization?: string;
          appHeaders?: { [key: string]: string };
        },
        signal?: AbortSignal | null,
      ) => Response | Promise<Response>)
    | null;
  previewOriginOverride: string | null;
  backendLogsCalls: Array<{
    limit: string | null;
    level: string | null;
    search: string | null;
  }>;
  backendLogsOverride:
    | ((query: {
        limit: string | null;
        level: string | null;
        search: string | null;
      }) => Response)
    | null;
}

const mockState: MockDataBackendState = {
  unavailable: false,
  healthReadOnly: null,
  baselinesStatusOverride: null,
  baselinesOverride: null,
  openApiCalls: [],
  componentsCalls: [],
  componentsPayloadByDir: {},
  diagramCalls: [],
  rowCalls: [],
  cellUpdates: [],
  resetBaselineCalls: [],
  settingsUpdates: [],
  tryItCalls: [],
  rawTryItOrRootApiCalls: [],
  registeredTargets: [],
  orderRows: [
    { id: 1, status: 'pending', total_cents: 4200, coupon_id: 10 },
    { id: 2, status: 'paid', total_cents: 8900, coupon_id: null },
  ],
  totalOrderCount: null,
  emptyPreviewTargets: false,
  stallCouponsDiagram: false,
  enableMultiRoleC4: false,
  releaseCouponsDiagram: null,
  envVars: {
    DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/shop',
    OPENAI_API_KEY: 'sk-test-secret-1234',
  },
  missingEnvKeys: ['STRIPE_WEBHOOK_SECRET'],
  protectedEnvKeys: [],
  settingsGetOverride: null,
  settingsPostOverride: null,
  testsOverride: null,
  databaseStatusOverride: null,
  mockSandbox: { enabled: true, default_status: 200 },
  externalRequests: [],
  authorizationCalls: 0,
  authorizationOverride: null,
  previewAuthCalls: [],
  previewAuthOverride: null,
  proxyReadCalls: [],
  proxyReadOverride: null,
  previewOriginOverride: null,
  backendLogsCalls: [],
  backendLogsOverride: null,
};

function resetMockState(): void {
  mockState.unavailable = false;
  mockState.healthReadOnly = null;
  mockState.baselinesStatusOverride = null;
  mockState.baselinesOverride = null;
  delete mockState.openApiRoute;
  mockState.openApiCalls = [];
  mockState.componentsCalls = [];
  mockState.componentsPayloadByDir = {};
  mockState.diagramCalls = [];
  mockState.rowCalls = [];
  mockState.cellUpdates = [];
  mockState.resetBaselineCalls = [];
  mockState.settingsUpdates = [];
  mockState.tryItCalls = [];
  mockState.rawTryItOrRootApiCalls = [];
  mockState.registeredTargets = [];
  mockState.orderRows = [
    { id: 1, status: 'pending', total_cents: 4200, coupon_id: 10 },
    { id: 2, status: 'paid', total_cents: 8900, coupon_id: null },
  ];
  mockState.totalOrderCount = null;
  mockState.emptyPreviewTargets = false;
  mockState.stallCouponsDiagram = false;
  mockState.enableMultiRoleC4 = false;
  mockState.releaseCouponsDiagram = null;
  mockState.envVars = {
    DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/shop',
    OPENAI_API_KEY: 'sk-test-secret-1234',
  };
  mockState.missingEnvKeys = ['STRIPE_WEBHOOK_SECRET'];
  mockState.protectedEnvKeys = [];
  mockState.settingsGetOverride = null;
  mockState.settingsPostOverride = null;
  mockState.testsOverride = null;
  mockState.databaseStatusOverride = null;
  mockState.mockSandbox = { enabled: true, default_status: 200 };
  mockState.externalRequests = [];
  mockState.authorizationCalls = 0;
  mockState.authorizationOverride = null;
  mockState.previewAuthCalls = [];
  mockState.previewAuthOverride = null;
  mockState.proxyReadCalls = [];
  mockState.proxyReadOverride = null;
  mockState.previewOriginOverride = null;
  mockState.backendLogsCalls = [];
  mockState.backendLogsOverride = null;
}

const COMPONENT_DSL_ORDERS = `specification {
  element actor { style { shape person } }
  element system
  element container
  element datastore { style { shape storage } }
  element component
  tag existing { color slate }
  tag added { color green }
  tag modified { color amber }
  tag deprecated { color red }
}
model {
  end_user = actor "User" { #existing }
  app = system "shop-app" { #existing
    web = container "React Web" { #existing
      ui_orders = component "/orders" { #modified
        metadata {
          fda_id "ui-route:/orders"
          source "frontend/src/pages/OrdersPage.tsx"
        }
      }
    }
    api = container "FastAPI" { #existing
      orders = component "Orders" { #modified
        metadata {
          fda_id "domain:orders"
          source "backend/app/routes/orders.py"
        }
      }
    }
    db = datastore "PostgreSQL" { #existing }
  }
  stripe_pay = system "http:stripe" { #added
    metadata {
      fda_id "outbound:http:stripe"
      source "backend/app/outbounds.py:24"
    }
  }
  app.web.ui_orders -> app.api.orders "Calls HTTP API" { #modified }
  app.api.orders -> app.db "Accesses data"
  app.api.orders -> stripe_pay "Calls external" { #added }
}
views {
  view component {
    title "shop-app · Components"
    include app.web.ui_orders
    include app.api.orders
    include app.db
    include stripe_pay
  }
}`;

const COMPONENT_DSL_COUPONS = `specification {
  element container
  element component
  tag added { color green }
}
model {
  app = system "shop-app" { #existing
    api = container "FastAPI" { #existing
      coupons = component "Coupons" { #added
        metadata {
          fda_id "domain:coupons"
        }
      }
    }
  }
}
views {
  view component {
    title "shop-app · Components"
    include app.api.coupons
  }
}`;

const ORDERS_CASES = [
  {
    case_id: 'apply_coupon_happy',
    auth_actor: 'user',
    ui_route: '/orders',
    title: '满减券核销成功路径',
    feature_id: 'orders',
    capability_id: 'orders.apply_coupon',
    source_path: 'qa/slices/cart-coupon/orders.case.yaml',
    verdict: 'passed',
    passed: true,
    vertical_svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" data-test-svg="case-1"><text x="20" y="30">apply_coupon_happy</text></svg>',
    steps: [
      {
        step_id: 's1',
        kind: 'ui_action',
        def_ref: 'ui-route:/orders',
        phase: 'act',
        status: 'PASS',
        summary: '输入优惠券 SAVE20 并提交',
        detail: '',
        first_divergence: false,
      },
      {
        step_id: 's2',
        kind: 'api',
        def_ref: 'POST /api/v1/coupons/apply',
        phase: 'act',
        status: 'PASS',
        summary: 'expect HTTP 200',
        detail: '',
        first_divergence: false,
      },
      {
        step_id: 's3',
        kind: 'db',
        def_ref: 'table:orders',
        phase: 'assert',
        status: 'PASS',
        operation: 'UPDATE',
        conn_ref: 'default',
        headline: '更新订单折扣',
        summary: 'orders.discount_amount = 10.50',
        detail: '',
        first_divergence: false,
      },
    ],
    first_divergence_step_id: null,
    first_divergence_detail: '',
  },
  {
    case_id: 'reject_expired_coupon',
    auth_actor: 'auditor',
    ui_route: '/audit',
    title: '过期优惠券拒绝扣减',
    feature_id: 'orders',
    capability_id: 'orders.reject_expired',
    source_path: 'qa/slices/cart-coupon/expired-coupon.case.yaml',
    verdict: 'failed',
    passed: false,
    vertical_svg:
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200" data-test-svg="case-2"><text x="20" y="30">reject_expired_coupon</text></svg>',
    steps: [
      {
        step_id: 's1',
        kind: 'api',
        def_ref: 'POST /api/v1/coupons/apply',
        phase: 'act',
        status: 'FAIL',
        summary: 'expect HTTP 422',
        detail: '实际返回 HTTP 200',
        first_divergence: true,
      },
    ],
    first_divergence_step_id: 's1',
    first_divergence_detail: '预期 422 校验错误，实际返回 200',
  },
];

const stateWaiters = new Set<() => void>();
function notifyWaiters(): void {
  for (const waiter of stateWaiters) waiter();
}

let testProjectId = 'proj-shop';

async function handleMockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl = input instanceof Request ? input.url : String(input);
  const url = new URL(rawUrl, 'https://local.test/');
  const method = (init?.method ?? 'GET').toUpperCase();

  if (url.origin !== 'https://local.test' && !url.hostname.includes('127.0.0.1')) {
    mockState.externalRequests.push(rawUrl);
  }

  if (mockState.unavailable && url.pathname.startsWith('/api/fda/studio/')) {
    return Response.json({ error: 'Studio unavailable' }, { status: 503 });
  }
  if (url.pathname === '/api/session-warming') {
    return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
  }
  if (url.pathname === '/api/config/settings') {
    return Response.json({
      projects: [{ id: testProjectId, path: '/workspace/shop-app', label: 'shop-app' }],
      activeProjectId: testProjectId,
      homeDirectory: '/workspace',
      lastDirectory: '/workspace/shop-app',
    });
  }
  if (url.pathname.endsWith('/location') || url.pathname === '/api/opencode/path') {
    return Response.json({ directory: '/workspace/shop-app', project: { directory: '/workspace/shop-app' } });
  }
  if (url.pathname.endsWith('/home')) {
    return Response.json({ home: '/workspace', chatsRoot: '/workspace/chats' });
  }
  if (url.pathname === '/api/opencode/session' || url.pathname.endsWith('/session')) {
    return Response.json({ data: [] });
  }
  if (url.pathname === '/api/fs/list') {
    return Response.json({ entries: [{ name: 'package.json', isFile: true }] });
  }
  if (url.pathname === '/api/fda/projects/requirements') {
    return Response.json({
      schema_version: '1',
      project_dir: '/workspace/shop-app',
      project_name: 'shop-app',
      worktrees_bucket: '/workspace/.worktrees/shop-app',
      active: [],
      archived: [],
    });
  }

  if (url.pathname === '/api/v1/orders' || url.pathname === '/api/v1/coupons/apply' || url.pathname === '/api/v1/billing/invoices') {
    mockState.rawTryItOrRootApiCalls.push(url.pathname);
  }

  if (url.pathname === '/api/fda/studio/openapi') {
    const targetDir = url.searchParams.get('targetDir');
    const onlyChanged = url.searchParams.get('onlyChanged') === 'true';
    const sliceId = url.searchParams.get('sliceId');
    mockState.openApiCalls.push({ targetDir, onlyChanged, sliceId });
    if (targetDir?.includes('billing-ws')) {
      return Response.json({
        schema_version: '1',
        slice_id: sliceId,
        only_changed: onlyChanged,
        changed_route_signatures: ['GET /api/v1/billing/invoices'],
        source: 'asgi',
        openapi: {
          openapi: '3.1.0',
          info: { title: 'Billing FastAPI', version: '2.0.0' },
          paths: {
            '/api/v1/billing/invoices': {
              get: {
                operationId: 'list_invoices',
                summary: '查询账单发票',
                tags: ['billing'],
                responses: { '200': { description: 'OK' } },
              },
            },
          },
          components: { schemas: {} },
        },
      });
    }
    const allPaths = {
      '/api/v1/orders': {
        get: {
          operationId: 'list_orders',
          summary: '获取订单列表',
          tags: ['orders'],
          parameters: [{ name: 'status', in: 'query', required: false, schema: { type: 'string' } }],
          responses: { '200': { description: 'OK' } },
        },
      },
      '/api/v1/coupons/apply': {
        post: {
          operationId: 'apply_coupon',
          summary: '核销优惠券',
          tags: ['coupons'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CouponApplyIn' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Applied',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CouponApplyOut' },
                },
              },
            },
          },
        },
      },
    };
    const paths = onlyChanged
      ? { '/api/v1/coupons/apply': allPaths['/api/v1/coupons/apply'] }
      : allPaths;
    return Response.json({
      schema_version: '1',
      slice_id: sliceId,
      only_changed: onlyChanged,
      changed_route_signatures: ['POST /api/v1/coupons/apply'],
      source: mockState.openApiRoute?.source ?? 'asgi',
      openapi: {
        openapi: '3.1.0',
        info: { title: 'Shop FastAPI', version: '1.2.0' },
        paths: mockState.openApiRoute ? { [mockState.openApiRoute.path]: { get: { responses: {} } } } : paths,
        components: {
          schemas: {
            CouponApplyIn: {
              type: 'object',
              required: ['code'],
              properties: {
                code: { type: 'string' },
                order_id: { type: 'integer' },
              },
            },
            CouponApplyOut: {
              type: 'object',
              properties: {
                discount_cents: { type: 'integer' },
              },
            },
          },
        },
      },
    });
  }

  if (url.pathname.startsWith('/__app_preview/')) {
    const bodyText = init?.body ? String(init.body) : null;
    mockState.tryItCalls.push({ path: url.pathname, method, body: bodyText });
    if (url.pathname.endsWith('/api/v1/coupons/apply')) {
      const parsed = couponApplyBodySchema.parse(JSON.parse(bodyText ?? '{}'));
      return Response.json({ ok: true, code: parsed.code, discount_cents: 500 });
    }
    return Response.json({ items: mockState.orderRows });
  }

  if (url.pathname === '/api/fda/studio/data/status') {
    if (mockState.databaseStatusOverride) {
      return mockState.databaseStatusOverride();
    }
    return Response.json({
      schema_version: '1',
      configured: true,
      reachable: true,
      engine: 'postgresql',
      read_only_override: false,
      code: null,
      error: null,
    });
  }

  if (url.pathname === '/api/fda/studio/data/tables') {
    const targetDir = url.searchParams.get('targetDir');
    if (targetDir?.includes('billing-ws')) {
      return Response.json({
        schema_version: '1',
        tables: [
          {
            table_name: 'invoices',
            model_name: 'Invoice',
            source_kind: 'orm_ast',
            source_file: 'backend/app/billing.py',
            primary_keys: ['id'],
            columns: [
              { name: 'id', type: 'INTEGER', nullable: false, primary_key: true, unique: true, foreign_key: null },
              { name: 'amount_cents', type: 'INTEGER', nullable: false, primary_key: false, unique: false, foreign_key: null },
            ],
          },
        ],
      });
    }
    return Response.json({
      schema_version: '1',
      tables: [
        {
          table_name: 'orders',
          model_name: 'Order',
          source_kind: 'orm_ast',
          source_file: 'backend/app/models.py',
          primary_keys: ['id'],
          columns: [
            { name: 'id', type: 'INTEGER', nullable: false, primary_key: true, unique: true, foreign_key: null },
            { name: 'status', type: 'VARCHAR(32)', nullable: false, primary_key: false, unique: false, foreign_key: null },
            { name: 'total_cents', type: 'INTEGER', nullable: false, primary_key: false, unique: false, foreign_key: null },
            { name: 'discount_amount', type: 'NUMERIC(10,2)', nullable: false, primary_key: false, unique: false, foreign_key: null },
            { name: 'coupon_id', type: 'INTEGER', nullable: true, primary_key: false, unique: false, foreign_key: 'coupons.id' },
          ],
        },
        {
          table_name: 'coupons',
          model_name: 'Coupon',
          source_kind: 'orm_ast',
          source_file: 'backend/app/models.py',
          primary_keys: ['id'],
          columns: [
            { name: 'id', type: 'INTEGER', nullable: false, primary_key: true, unique: true, foreign_key: null },
            { name: 'code', type: 'VARCHAR(32)', nullable: false, primary_key: false, unique: true, foreign_key: null },
          ],
        },
      ],
    });
  }

  if (url.pathname === '/api/fda/studio/data/rows') {
    const targetDir = url.searchParams.get('targetDir');
    const table = url.searchParams.get('table') ?? 'orders';
    const limit = Number(url.searchParams.get('limit') ?? '25');
    const offset = Number(url.searchParams.get('offset') ?? '0');
    mockState.rowCalls.push({ targetDir, table, limit, offset });
    if (targetDir?.includes('billing-ws') || table === 'invoices') {
      return Response.json({
        schema_version: '1',
        table_name: 'invoices',
        primary_keys: ['id'],
        columns: [
          { name: 'id', type: 'INTEGER', nullable: false, primary_key: true, unique: true, foreign_key: null },
          { name: 'amount_cents', type: 'INTEGER', nullable: false, primary_key: false, unique: false, foreign_key: null },
        ],
        rows: [{ id: 901, amount_cents: 12900 }],
        total_count: 1,
        limit,
        offset,
      });
    }
    if (table === 'coupons') {
      return Response.json({
        schema_version: '1',
        table_name: 'coupons',
        primary_keys: ['id'],
        columns: [
          { name: 'id', type: 'INTEGER', nullable: false, primary_key: true, unique: true, foreign_key: null },
          { name: 'code', type: 'VARCHAR(32)', nullable: false, primary_key: false, unique: true, foreign_key: null },
        ],
        rows: [{ id: 10, code: 'SAVE20' }],
        total_count: 1,
        limit,
        offset,
      });
    }
    return Response.json({
      schema_version: '1',
      table_name: 'orders',
      primary_keys: ['id'],
      columns: [
        { name: 'id', type: 'INTEGER', nullable: false, primary_key: true, unique: true, foreign_key: null },
        { name: 'status', type: 'VARCHAR(32)', nullable: false, primary_key: false, unique: false },
        { name: 'total_cents', type: 'INTEGER', nullable: false, primary_key: false, unique: false, foreign_key: null },
        { name: 'discount_amount', type: 'NUMERIC(10,2)', nullable: false, primary_key: false, unique: false, foreign_key: null },
        { name: 'coupon_id', type: 'INTEGER', nullable: true, primary_key: false, unique: false, foreign_key: 'coupons.id' },
      ],
      rows: mockState.orderRows.map((row) => ({ discount_amount: '10.50', ...row })),
      total_count: mockState.totalOrderCount ?? mockState.orderRows.length,
      limit,
      offset,
    });
  }

  if (url.pathname === '/api/fda/studio/data/cell') {
    const parsed = cellUpdateReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
    mockState.cellUpdates.push(parsed);
    if (parsed.value === 'INVALID_STATUS') {
      return Response.json(
        {
          ok: false,
          code: 'db_constraint_error',
          error: 'Database constraint rejected update on orders.status: invalid check constraint',
        },
        { status: 422 },
      );
    }
    const targetId = Number(parsed.pk_values.id);
    const updated = mockState.orderRows.map((row) => {
      if (row.id !== targetId) return row;
      if (parsed.column === 'status') return { ...row, status: String(parsed.value ?? '') };
      if (parsed.column === 'discount_amount') return { ...row, discount_amount: String(parsed.value ?? '0.00') };
      return row;
    });
    mockState.orderRows = updated;
    const matched = updated.find((row) => row.id === targetId) ?? updated[0];
    return Response.json({
      ok: true,
      table_name: parsed.table,
      column_name: parsed.column,
      pk_values: parsed.pk_values,
      row: matched,
    });
  }

  if (url.pathname === '/api/fda/studio/data/reset-baseline') {
    const parsed = baselineResetReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
    mockState.resetBaselineCalls.push(parsed);
    mockState.orderRows = [
      { id: 1, status: 'pending', total_cents: 4200, coupon_id: 10 },
      { id: 2, status: 'paid', total_cents: 8900, coupon_id: null },
    ];
    return Response.json({
      schema_version: '1',
      ok: true,
      mode: 'fixed_baseline',
      baseline_id: parsed.baseline_id,
      version: parsed.version ?? '1',
      module: 'base',
      checks_passed: 3,
      errors: [],
    });
  }

  if (url.pathname === '/api/fda/studio/data/erd') {
    return Response.json({
      schema_version: '1',
      slice_id: 'cart-coupon',
      tables: [
        {
          name: 'orders',
          model_name: 'Order',
          change: 'modified',
          columns: [
            { name: 'id', type: 'INTEGER', nullable: false, primary_key: true, unique: true, foreign_keys: [] },
            { name: 'status', type: 'VARCHAR(32)', nullable: false, primary_key: false, unique: false, foreign_keys: [] },
            { name: 'coupon_id', type: 'INTEGER', nullable: true, primary_key: false, unique: false, foreign_keys: ['coupons.id'] },
          ],
        },
        {
          name: 'coupons',
          model_name: 'Coupon',
          change: 'added',
          columns: [
            { name: 'id', type: 'INTEGER', nullable: false, primary_key: true, unique: true, foreign_keys: [] },
            { name: 'code', type: 'VARCHAR(32)', nullable: false, primary_key: false, unique: true, foreign_keys: [] },
          ],
        },
      ],
      edges: [
        {
          source: 'orders.coupon_id',
          target: 'coupons.id',
          source_table: 'orders',
          target_table: 'coupons',
        },
      ],
    });
  }

  if (url.pathname === '/api/fda/health') {
    if (mockState.healthReadOnly === null) {
      return Response.json({ ok: true, status: 'ok' });
    }
    return Response.json({ ok: true, status: 'ok', read_only: mockState.healthReadOnly });
  }
  if (url.pathname === '/api/fda/studio/baselines') {
    if (mockState.baselinesStatusOverride) {
      return mockState.baselinesStatusOverride();
    }
    if (mockState.baselinesOverride) {
      return Response.json(mockState.baselinesOverride);
    }
    return Response.json({
      schema_version: '1',
      catalog_path: '.fda/baselines/catalog.json',
      database_configured: true,
      baselines: [
        {
          module: 'base',
          baseline_id: 'seed0',
          version: '1',
          profile_path: '.fda/baselines/base/seed0/1/profile.json',
          profile_sha256: 'a'.repeat(64),
          dump_path: '.fda/baselines/base/seed0/1/dump.sql',
          dump_sha256: 'b'.repeat(64),
          dump_size_bytes: 256,
          integrity_ok: true,
          integrity_error: null,
          application_id: 'api',
          schema_id: 'alembic_head',
          table_names: ['users'],
          guarantees: [
            {
              name: 'superuser_account',
              description: 'Seeded superuser',
              auth_login_path: '/api/v1/login/access-token',
              checks: [],
            },
          ],
          forbidden_checks: [],
        },
        {
          module: 'orders',
          baseline_id: 'coupon_ready',
          version: '2',
          profile_path: '.fda/baselines/orders/coupon_ready/2/profile.json',
          profile_sha256: 'c'.repeat(64),
          dump_path: '.fda/baselines/orders/coupon_ready/2/dump.sql',
          dump_sha256: 'd'.repeat(64),
          dump_size_bytes: 512,
          integrity_ok: true,
          integrity_error: null,
          application_id: 'api',
          schema_id: 'alembic_head',
          table_names: ['orders', 'coupons'],
          guarantees: [],
          forbidden_checks: [],
        },
      ],
    });
  }

  if (url.pathname === '/api/fda/studio/baselines/init') {
    const body = JSON.parse(String(init?.body ?? '{}'));
    const mod = String(body.module ?? 'base');
    const bid = String(body.baseline_id ?? 'seed0');
    const ver = String(body.version ?? '1');
    return Response.json({
      ok: true,
      module: mod,
      baseline_id: bid,
      version: ver,
      profile_path: `.fda/baselines/${mod}/${bid}/${ver}/profile.json`,
      dump_path: `.fda/baselines/${mod}/${bid}/${ver}/dump.sql`,
      exported_live_db: Boolean(body.export_live_db),
      catalog: {
        schema_version: '1',
        catalog_path: '.fda/baselines/catalog.json',
        database_configured: true,
        baselines: [
          {
            module: mod,
            baseline_id: bid,
            version: ver,
            profile_path: `.fda/baselines/${mod}/${bid}/${ver}/profile.json`,
            profile_sha256: 'e'.repeat(64),
            dump_path: `.fda/baselines/${mod}/${bid}/${ver}/dump.sql`,
            dump_sha256: 'f'.repeat(64),
            dump_size_bytes: 128,
            integrity_ok: true,
            integrity_error: null,
            application_id: 'api',
            schema_id: 'alembic_head',
            table_names: [],
            guarantees: [],
            forbidden_checks: [],
          },
        ],
      },
    });
  }

  if (url.pathname === '/api/fda/studio/kb') {
    return Response.json({
      schema_version: '1',
      initialized: true,
      kb_rel: 'knowledge',
      index_path: 'knowledge/INDEX.yaml',
      project: 'Shop App',
      updated_at: '2026-12-15T09:00:00Z',
      architecture_summary: 'FastAPI + React 电商后台。',
      shared_capabilities: ['auth-jwt'],
      global_invariants: [
        { id: 'INV-001', statement: '所有优惠券金额必须为非负整数分。', severity: 'critical' },
      ],
      domains: [
        {
          id: 'orders',
          summary: '订单与优惠券核销领域',
          code_paths: ['backend/app/api/routes/orders.py'],
          dependencies: [],
          spec_path: 'knowledge/domains/orders/spec.yaml',
          responsibilities: ['维护订单状态机'],
          shared_capabilities: [],
          invariants: [
            { id: 'ORD-001', statement: '订单取消后不可再次核销。', severity: 'high' },
          ],
          decisions: ['使用幂等键防止重复扣减'],
        },
      ],
      lint: { valid: true, errors: [], warnings: [] },
      generated_defs_digest: 'abc1234567890def',
      files: [
        { path: 'knowledge/INDEX.yaml', category: 'index', size_bytes: 420 },
        { path: 'knowledge/domains/orders/spec.yaml', category: 'domain', size_bytes: 680 },
      ],
    });
  }

  if (url.pathname === '/api/fda/studio/kb/sync') {
    return Response.json({
      ok: true,
      sync: {
        status: 'updated',
        source_digest: 'def9876543210abc',
        routes_count: 12,
        schemas_count: 8,
        tables_count: 4,
        migrations_count: 2,
        output_path: 'knowledge/generated/project-defs.json',
        ui_map_drift: [],
      },
      kb: {
        schema_version: '1',
        initialized: true,
        kb_rel: 'knowledge',
        index_path: 'knowledge/INDEX.yaml',
        project: 'Shop App',
        updated_at: '2026-12-15T09:05:00Z',
        architecture_summary: 'FastAPI + React 电商后台。',
        shared_capabilities: ['auth-jwt'],
        global_invariants: [
          { id: 'INV-001', statement: '所有优惠券金额必须为非负整数分。', severity: 'critical' },
        ],
        domains: [],
        lint: { valid: true, errors: [], warnings: [] },
        generated_defs_digest: 'def9876543210abc',
        files: [{ path: 'knowledge/INDEX.yaml', category: 'index', size_bytes: 420 }],
      },
    });
  }

  if (url.pathname === '/api/fda/studio/diagrams') {
    const targetDir = url.searchParams.get('targetDir');
    const sliceId = url.searchParams.get('sliceId');
    const featureId = url.searchParams.get('featureId');
    const featureIds = url.searchParams.get('featureIds');
    mockState.diagramCalls.push({ targetDir, sliceId, featureId: featureId ?? featureIds });
    if (targetDir?.includes('billing-ws')) {
      return Response.json({
        schema_version: '1',
        slice_id: sliceId,
        database_label: 'PostgreSQL',
        actors: [],
        role_module_edges: [],
        features: [
          {
            feature_id: 'invoices',
            title: '账单开票',
            change: 'added',
            route_ids: ['GET /api/v1/billing/invoices'],
            table_ids: ['table:invoices'],
            ui_routes: ['ui-route:/invoices'],
            case_count: 0,
          },
        ],
        selected_feature_id: 'invoices',
        component_c4_dsl: '',
        cases: [],
      });
    }
    if (featureId === 'coupons' && mockState.stallCouponsDiagram) {
      await new Promise<void>((resolve) => {
        mockState.releaseCouponsDiagram = resolve;
      });
    }
    const selectedFeature = featureId ?? 'orders';
    const includeMultiRole = Boolean(mockState.enableMultiRoleC4);
    return Response.json({
      schema_version: '1',
      slice_id: sliceId,
      database_label: 'PostgreSQL',
      actors: includeMultiRole
        ? [
            { actor_id: 'user', label: '普通用户', role: 'user', preview_actor_id: 'demo_user', preview_available: true },
            { actor_id: 'auditor', label: '审计员', role: 'auditor', preview_actor_id: null, preview_available: false },
            { actor_id: 'seller', label: '卖家', role: 'seller', preview_actor_id: 'demo_shop', preview_available: true },
            { actor_id: 'guest', label: '游客', role: 'anonymous' },
          ]
        : [],
      role_module_edges: includeMultiRole
        ? [
            {
              actor_id: 'auditor', feature_id: 'orders', ui_route: '/audit', access: 'block', label: '403',
              origin: 'case', declared_routes: [{ route_id: 'GET /api/v1/audit' }],
            },
            { actor_id: 'seller', feature_id: 'coupons', ui_route: null, origin: 'source', declared_routes: [{ route_id: 'GET /api/v1/coupons' }] },
            { actor_id: 'user', feature_id: 'orders', ui_route: '/orders', access: 'allow', label: '', changed: true },
            { actor_id: 'guest', feature_id: 'orders', ui_route: '/orders', access: 'block', label: '401', changed: false },
          ]
        : [],
      features: [
        {
          feature_id: 'orders',
          title: '订单与核销',
          change: 'modified',
          route_ids: ['POST /api/v1/coupons/apply', 'GET /api/v1/audit'],
          table_ids: ['table:orders'],
          ui_routes: ['ui-route:/orders', 'ui-route:/audit'],
          case_count: 2,
        },
        {
          feature_id: 'coupons',
          title: '优惠券管理',
          change: 'added',
          route_ids: ['GET /api/v1/coupons', 'POST /api/v1/coupons'],
          table_ids: ['table:coupons'],
          ui_routes: ['ui-route:/coupons'],
          case_count: 0,
        },
      ],
      selected_feature_id: selectedFeature,
      component_c4_dsl: selectedFeature === 'coupons' ? COMPONENT_DSL_COUPONS : COMPONENT_DSL_ORDERS,
      cases: selectedFeature === 'coupons' ? [] : ORDERS_CASES,
    });
  }

  if (url.pathname === '/api/fda/studio/settings') {
    const queryTargetDir = url.searchParams.get('targetDir');
    if (method === 'GET' && mockState.settingsGetOverride) {
      return mockState.settingsGetOverride();
    }
    let deliveries: Array<{ attempt: number; target_url: string; status_code: number; body: string }> = [];
    if (method === 'POST') {
      const parsed = settingsPostReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
      mockState.settingsUpdates.push(parsed);
      if (mockState.settingsPostOverride) {
        const overridden = mockState.settingsPostOverride(parsed);
        if (overridden) return overridden;
      }
      if (parsed.env_updates) {
        mockState.envVars = { ...mockState.envVars, ...parsed.env_updates };
        mockState.missingEnvKeys = mockState.missingEnvKeys.filter(
          (key) => !(mockState.envVars[key] ?? '').trim(),
        );
      }
      if (parsed.mock_sandbox) {
        mockState.mockSandbox = { ...mockState.mockSandbox, ...parsed.mock_sandbox };
      }
      if (parsed.webhook_trigger) {
        deliveries = [
          {
            attempt: 1,
            target_url: parsed.webhook_trigger.target_url,
            status_code: 200,
            body: '{"received":true}',
          },
        ];
      }
    }
    const isBilling = queryTargetDir?.includes('billing-ws');
    return Response.json({
      schema_version: '1',
      env_path: isBilling ? '.env.billing' : '.env',
      env_vars: isBilling ? { BILLING_KEY: 'bill-live' } : mockState.envVars,
      env_entries: Object.entries(isBilling ? { BILLING_KEY: 'bill-live' } : mockState.envVars).map(([key, value]) => ({
        key,
        value,
        is_secret: key.includes('KEY') || key.includes('SECRET'),
      })),
      missing_env_keys: isBilling ? ['BILLING_WEBHOOK_SECRET'] : mockState.missingEnvKeys,
      protected_env_keys: mockState.protectedEnvKeys,
      design_md_path: 'knowledge/ui/DESIGN.md',
      tokens_css_path: 'knowledge/ui/tokens.css',
      theme_preset: 'editorial',
      theme_tokens: {},
      design_md: '',
      tokens_css: '',
      available_presets: [],
      outbounds: [
        {
          id: 'outbound:http:stripe_checkout',
          kind: 'http',
          operation: 'create_session',
          target: 'https://api.stripe.com/v1/checkout/sessions',
          source_file: 'backend/app/outbounds.py',
          line: 24,
          explicit: true,
        },
        {
          id: 'outbound:http:stripe_checkout',
          kind: 'http',
          operation: 'create_session',
          target: 'https://api.stripe.com/v1/checkout/sessions',
          source_file: 'backend/app/routes/orders.py',
          line: 52,
          explicit: false,
        },
      ],
      mock_sandbox: mockState.mockSandbox,
      webhook_deliveries: deliveries,
    });
  }

  if (url.pathname === '/api/dev-servers') {
    return Response.json({
      servers: [
        {
          port: 5173,
          url: 'http://127.0.0.1:5173',
          command: 'bun run dev',
          directory: '/workspace/.worktrees/shop-app/cart-coupon',
          page: { title: 'Shop Preview', icon: null },
        },
      ],
    });
  }

  if (url.pathname === '/api/app-studio/preview/targets') {
    if (method === 'POST') {
      const parsed = previewTargetBodySchema.parse(JSON.parse(String(init?.body ?? '{}')));
      mockState.registeredTargets.push(parsed);
      return Response.json({
        ok: true,
        target: { workspaceKey: parsed.workspaceKey, port: parsed.port, host: '127.0.0.1', protocol: 'http' },
      });
    }
    return Response.json({
      targets: mockState.emptyPreviewTargets
        ? []
        : [{ workspaceKey: cartPreviewKey(), port: 5173, host: '127.0.0.1', protocol: 'http' }],
      previewOrigin: mockState.previewOriginOverride,
    });
  }

  if (url.pathname === '/api/fda/studio/authorization') {
    mockState.authorizationCalls += 1;
    if (mockState.authorizationOverride) {
      return mockState.authorizationOverride();
    }
    return Response.json({
      schema_version: '1',
      slice_id: url.searchParams.get('sliceId'),
      source_digest: 'auth-digest-1',
      roles: [
        { code: 'superuser', name: 'Superuser', source_file: 'backend/app/auth.py', line: 10 },
        { code: 'user', name: 'Member', source_file: 'backend/app/auth.py', line: 15 },
        { code: 'auditor', name: 'Auditor', source_file: 'backend/app/auth.py', line: 20 },
      ],
      routes: [
        {
          route_id: 'GET /api/v1/orders',
          method: 'GET',
          path: '/api/v1/orders',
          module: 'orders',
          source_file: 'backend/app/routes/orders.py',
          line: 42,
          mode: 'permission',
          permission: 'orders.read',
          all_records: false,
          source_dependency: 'get_current_user',
          cells: { superuser: 'all', user: 'own', auditor: 'deny' },
        },
        {
          route_id: 'GET /api/v1/audit',
          method: 'GET',
          path: '/api/v1/audit',
          module: 'audit',
          source_file: 'backend/app/routes/audit.py',
          line: 18,
          mode: 'superuser',
          permission: null,
          all_records: true,
          source_dependency: 'require_superuser',
          cells: { superuser: 'all', user: 'deny', auditor: 'unknown' },
        },
      ],
    });
  }

  if (url.pathname === '/api/app-studio/backend-logs') {
    const query = {
      limit: url.searchParams.get('limit'),
      level: url.searchParams.get('level'),
      search: url.searchParams.get('search'),
    };
    mockState.backendLogsCalls.push(query);
    if (mockState.backendLogsOverride) {
      return mockState.backendLogsOverride(query);
    }
    return Response.json({
      exists: true,
      truncated: false,
      totalLines: 2,
      entries: [
        { id: 1, raw: '2026-12-26 10:00:00 INFO Server ready', level: 'info', timestamp: '2026-12-26 10:00:00' },
        { id: 2, raw: '2026-12-26 10:00:05 ERROR Upstream timeout on /orders', level: 'error', timestamp: '2026-12-26 10:00:05' },
      ],
    });
  }

  if (url.pathname === '/api/app-studio/preview/proxy-read') {
    const bodySchema = z.object({
      workspaceKey: z.string(),
      method: z.string(),
      path: z.string(),
      appAuthorization: z.string().optional(),
      appHeaders: z.record(z.string(), z.string()).optional(),
    });
    const body = bodySchema.parse(JSON.parse(String(init?.body ?? '{}')));
    mockState.proxyReadCalls.push(body);
    if (mockState.proxyReadOverride) {
      return mockState.proxyReadOverride(body, init?.signal);
    }
    return Response.json({
      status: 200,
      ok: true,
      durationMs: 5,
      contentType: 'application/json',
      bodyText: JSON.stringify({ items: [], total: 0, limit: 20, offset: 0 }),
      redirected: false,
      redirectLocation: null,
    });
  }

  if (url.pathname === '/api/fda/studio/preview-auth') {
    const authReqSchema = z.object({
      target_dir: z.string(),
      actor_id: z.string().optional(),
    });
    const parsedReq = authReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
    mockState.previewAuthCalls.push(parsedReq);
    if (mockState.previewAuthOverride) {
      return mockState.previewAuthOverride(parsedReq);
    }
    return Response.json({
      schema_version: '1',
      actors: [
        { actor_id: 'superuser', label: '管理员 (Superuser)', role: 'superuser', available: true, authenticated: true },
      ],
      selected_actor_id: 'superuser',
      authenticated: true,
      access_token: 'tok-preview-abc',
      token_type: 'bearer',
      headers: { Authorization: 'Bearer tok-preview-abc' },
      storage_state: { localStorage: [{ name: 'access_token', value: 'tok-preview-abc' }] },
    });
  }

  if (url.pathname === '/api/fda/studio/tests') {
    if (mockState.testsOverride) {
      return mockState.testsOverride();
    }
    return Response.json({
      schema_version: '1',
      slice_id: url.searchParams.get('sliceId'),
      counts_by_family: { api: 2, e2e: 1, fuzz: 0, exploratory: 0 },
      counts_by_outcome: { passed: 2, failed: 1, unrecorded: 0 },
      total_count: 3,
      items: [],
    });
  }

  if (url.pathname === '/api/fda/studio/components') {
    const targetDir = url.searchParams.get('targetDir');
    const sliceId = url.searchParams.get('sliceId');
    mockState.componentsCalls.push({ targetDir, sliceId });
    if (targetDir && mockState.componentsPayloadByDir[targetDir]) {
      return Response.json(mockState.componentsPayloadByDir[targetDir]);
    }
    return Response.json({
      schema_version: '1',
      source_digest: 'empty-digest',
      egress_guard: 'block_unmocked',
      sandbox_enabled: true,
      counts: { http: 0, email: 0, mq: 0, redis: 0, storage: 0 },
      items: [],
    });
  }

  return Response.json({ ok: true });
}

const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  try {
    return await handleMockFetch(input, init);
  } finally {
    queueMicrotask(notifyWaiters);
  }
});

const { resolvePreviewWorkspaceKey } = await import('@/stores/appStudioStageHelpers');
const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { HostedDesktop } = await import('../host/HostedDesktop');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const { useAppStudioStageStore } = await import('@/stores/useAppStudioStageStore');
const { useAppStudioDiagnosticsStore } = await import('@/stores/useAppStudioDiagnosticsStore');
const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
const { useInputStore } = await import('@/sync/input-store');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { createProjectIdFromPath } = await import('@/lib/projectId');
const { ProjectActionsRunnerContext } = await import('@/components/layout/projectActionsRunnerContext');
testProjectId = createProjectIdFromPath('/workspace/shop-app') ?? 'proj-shop';
const { DataBackendPane } = await import('./DataBackendPane');
const { DatabaseGridAndErdView } = await import('./DatabaseGridAndErdView');
const { AppOverviewView } = await import('./AppOverviewView');
const { DataBaselinesView } = await import('./DataBaselinesView');
const { PermissionsMatrixView } = await import('./PermissionsMatrixView');
const { AppUsersView } = await import('./AppUsersView');
const { TestIdentitiesView } = await import('./TestIdentitiesView');
const { FrontendErrorsView } = await import('./FrontendErrorsView');
const { BackendLogsView } = await import('./BackendLogsView');
const { RequestHistoryReplayView } = await import('./RequestHistoryReplayView');
const { OpenApiDocView } = await import('./OpenApiDocView');
const { AppStudioStage } = await import('../AppStudioStage');

let mountedRoot: Root | null = null;
let container: HTMLDivElement | null = null;

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 40; i += 1) {
      await Promise.resolve();
    }
  });
}

async function waitForCondition(predicate: () => boolean): Promise<void> {
  for (let pass = 0; pass < 40; pass += 1) {
    if (predicate()) return;
    await act(async () => {
      await Promise.resolve();
    });
  }
  while (!predicate()) {
    await new Promise<void>((resolve) => {
      let settled = false;
      let observer: MutationObserver | null = null;
      let unsubStage: (() => void) | null = null;
      let unsubApp: (() => void) | null = null;
      const cleanup = () => {
        stateWaiters.delete(wake);
        unsubStage?.();
        unsubApp?.();
        observer?.disconnect();
      };
      const wake = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };
      unsubStage = useAppStudioStageStore.subscribe(wake);
      unsubApp = useAppStudioStore.subscribe(wake);
      if (container) {
        const mo = new MutationObserver(wake);
        observer = mo;
        mo.observe(container, { childList: true, subtree: true, attributes: true });
      }
      stateWaiters.add(wake);
    });
    await act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
  }
}

function mount(element: React.ReactElement): void {
  act(() => {
    mountedRoot?.render(
      <I18nProvider>
        <TooltipProvider>{element}</TooltipProvider>
      </I18nProvider>,
    );
  });
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? dom.HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? dom.HTMLSelectElement.prototype
        : dom.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  act(() => {
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function setupStudioContext(): void {
  useProjectsStore.setState({
    projects: [{ id: testProjectId, path: '/workspace/shop-app', label: 'shop-app' }],
    activeProjectId: testProjectId,
  });
  useAppStudioStore.setState({
    activeStageTab: 'data-backend',
    activeProjectId: testProjectId,
    activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
    activeSliceId: 'cart-coupon',
    activeRequirementTitle: '购物车优惠券',
    activeRequirementStatus: 'preview_ready',
    activeChatScopeKind: 'requirement',
    requirementsByProject: {
      '/workspace/shop-app': {
        schema_version: '1',
        project_dir: '/workspace/shop-app',
        project_name: 'shop-app',
        worktrees_bucket: '/workspace/.worktrees/shop-app',
        active: [
          {
            slice_id: 'cart-coupon',
            title: '购物车优惠券',
            requirement: '增加优惠券满减与状态同步',
            track: 'feature',
            scope: 'fullstack',
            status: 'preview_ready',
            lifecycle: 'verified',
            worktree_dir: '/workspace/.worktrees/shop-app/cart-coupon',
            branch: 'slice/cart-coupon',
            main_session_id: 'ses-cart-main',
            prototype_ready: false,
            preview_ready: true,
            preview_dirty: false,
            fast_verify_passed: true,
            deep_acceptance_passed: false,
            archived: false,
          },
        ],
        archived: [],
      },
    },
  });
}

describe('DataBackendPane (Tab 2 数据与后台)', () => {
  beforeEach(() => {
    resetMockState();
    useAppStudioStore.getState().resetStudioStateForTests();
    useAppStudioStageStore.getState().resetStageStateForTests();
    useAppStudioDiagnosticsStore.getState().resetDiagnosticsForTests();
    useInputStore.getState().setComposerAddress(null);
    useInputStore.getState().setPendingInputText(null);
    useInlineCommentDraftStore.getState().clearDrafts({
      directory: '/workspace/.worktrees/shop-app/cart-coupon',
      sessionKey: 'draft',
    });
    setupStudioContext();
    const div = document.createElement('div');
    document.body.appendChild(div);
    container = div;
    mountedRoot = createRoot(div);
  });

  afterEach(() => {
    if (mountedRoot) {
      act(() => mountedRoot?.unmount());
      mountedRoot = null;
    }
    container?.remove();
    container = null;
  });

  afterAll(() => {
    fetchSpy.mockRestore();
    for (const [key, descriptor] of previous.entries()) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    void dom.happyDOM.close();
  });

  test('failed API queries keep refresh available without presenting an empty contract', async () => {
    mockState.unavailable = true;
    mount(<DataBackendPane initialSection="openapi" />);
    const api = () => container?.querySelector('[data-openapi-doc-view]');
    await waitForCondition(() => Boolean(api()?.querySelector('[role="alert"]')));
    expect(api()?.textContent).not.toContain('0 个接口');
    expect(api()?.textContent).not.toContain('未发现可展示的 OpenAPI 路由');
    expect(api()?.querySelector('aside')).toBeNull();

    mockState.unavailable = false;
    await act(async () => api()?.querySelector<HTMLButtonElement>('[aria-label="Refresh OpenAPI"]')?.click());
    await waitForCondition(() => Boolean(api()?.querySelector('[data-openapi-endpoint]')));
    expect(api()?.querySelector('[role="alert"]')).toBeNull();
  });

  test('architecture load errors do not claim there are no components or cases', async () => {
    mockState.unavailable = true;
    useAppStudioStore.setState({ activeStageTab: 'spec' });
    mount(<AppStudioStage />);
    const hub = () => container?.querySelector('[data-feature-diagram-hub]');
    await waitForCondition(() => Boolean(hub()?.querySelector('[role="alert"]')));
    expect(hub()?.textContent).not.toContain('暂无结构化组件拓扑');
    await act(async () => hub()?.querySelector<HTMLButtonElement>('[data-diagram-mode="flowchart"]')?.click());
    expect(hub()?.querySelector('[data-case-tree]')).toBeNull();
    expect(hub()?.querySelector('[data-case-origin-filter-bar]')).toBeNull();
    expect(hub()?.querySelector('[role="alert"]')).not.toBeNull();
  });

  test('failed database and settings loads stay distinct from empty workspaces', async () => {
    mockState.unavailable = true;
    mount(<DataBackendPane initialSection="database" />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-database-grid-erd-view] [role="alert"]')));
    expect(container?.textContent).not.toContain('暂无数据表');
    expect(container?.textContent).not.toContain('暂未检测到');
    await act(async () => container?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="env"]')?.click());
    await waitForCondition(() => Boolean(container?.querySelector('[data-settings-env-section] [role="alert"]')));
    expect(container?.textContent).not.toContain('暂无配置项');
    await act(async () => container?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="settings"]')?.click());
    await waitForCondition(() => Boolean(container?.querySelector('[data-settings-devserver-section]')));
    expect(container?.querySelector('[data-settings-devserver-section]')).not.toBeNull();
  });

  test('sandbox cannot save defaults after a failed read and can retry without leaving the tab', async () => {
    mockState.unavailable = true;
    mount(<DataBackendPane initialSection="mock" />);
    const section = () => container?.querySelector('[data-settings-mock-section]');
    await waitForCondition(() => Boolean(section()?.querySelector('[role="alert"]')));
    expect(section()?.querySelector('[data-settings-save-mock]')).toBeNull();
    expect(container?.querySelector('[data-settings-webhook-form]')).not.toBeNull();

    mockState.unavailable = false;
    await act(async () => section()?.querySelector<HTMLButtonElement>('[role="alert"] button')?.click());
    await waitForCondition(() => Boolean(section()?.querySelector('[data-settings-save-mock]')));
    expect(section()?.querySelector('[role="alert"]')?.textContent).toBeUndefined();
    expect(mockState.settingsUpdates).toHaveLength(0);

    mockState.unavailable = true;
    await act(async () => container?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="env"]')?.click());
    await waitForCondition(() => Boolean(container?.querySelector('[data-settings-env-section] [role="alert"]')));
    expect(container?.querySelector('[data-env-missing-key]')).not.toBeNull();
    expect(container?.querySelector<HTMLButtonElement>('[data-settings-save-env]')?.disabled).toBe(true);
  });

  test('a fresh settings snapshot from webhook replay clears an earlier read failure', async () => {
    mockState.unavailable = true;
    mount(<DataBackendPane initialSection="mock" />);
    const section = () => container?.querySelector('[data-settings-mock-section]');
    await waitForCondition(() => Boolean(section()?.querySelector('[role="alert"]')));
    mockState.unavailable = false;
    await act(async () => container?.querySelector<HTMLButtonElement>('[data-settings-send-webhook]')?.click());
    await waitForCondition(() => Boolean(container?.querySelector('[data-settings-webhook-deliveries]')));
    expect(section()?.querySelector('[role="alert"]')?.textContent).toBeUndefined();
    expect(section()?.querySelector<HTMLButtonElement>('[data-settings-save-mock]')?.disabled).toBe(false);
  });

  test('keeps configuration sections in order when opened from App Studio', async () => {
    useAppStudioStore.setState({ activeStageTab: 'preview' });
    mount(<AppStudioStage />);
    await flushMicrotasks();

    const tabBtn = container?.querySelector('[data-stage-tab="data-backend"]');
    expect(tabBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      tabBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-data-backend-pane="true"]')));

    const navButtons = Array.from(container?.querySelectorAll('[data-data-backend-nav-item]') ?? []);
    expect(navButtons.map((el) => el.getAttribute('data-data-backend-nav-item'))).toEqual([
      'overview',
      'users',
      'permissions',
      'database',
      'openapi',
      'identities',
      'baselines',
      'mock',
      'errors',
      'logs',
      'requests',
      'kb',
      'env',
      'settings',
    ]);
    expect(navButtons.map((el) => el.querySelector('span')?.textContent?.trim())).toEqual([
      'Overview',
      'App users',
      'Permissions',
      'Tables',
      'OpenAPI docs',
      'Test identities',
      'Baselines',
      'Mock sandbox',
      'Runtime errors',
      'Backend logs',
      'HTTP requests',
      'Knowledge base',
      'Environment variables',
      'App settings',
    ]);
  });

  test('search accepts an HTTP signature and recovers the selected endpoint after no matches', async () => {
    mount(<DataBackendPane initialSection="openapi" />);
    const selected = () => container?.querySelector('[data-openapi-endpoint][aria-current="true"]');
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-endpoint]')));
    const search = container?.querySelector<HTMLInputElement>('[aria-label="Filter endpoints"]');
    if (!search) throw new Error('Missing endpoint filter');
    act(() => container?.querySelector<HTMLButtonElement>('[data-openapi-endpoint="GET /api/v1/orders"]')?.click());
    setInputValue(search, 'post /api/v1/coupons/apply');
    expect(selected()?.getAttribute('data-openapi-endpoint')).toBe('POST /api/v1/coupons/apply');
    setInputValue(search, 'apply_coupon');
    expect(selected()?.textContent).toContain('核销优惠券');
    setInputValue(search, 'no-match');
    expect(selected()).toBeNull();
    expect(container?.querySelector('[data-openapi-try-toggle]')).toBeNull();
    const reset = container?.querySelector<HTMLButtonElement>('[data-openapi-doc-view] [role="status"] button');
    act(() => reset?.click());
    expect(search.value).toBe('');
    expect(selected()?.getAttribute('data-openapi-endpoint')).toBe('GET /api/v1/orders');
    expect(document.activeElement).toBe(search);
  });

  test('filtering to another endpoint hides the previous response and keeps the request draft', async () => {
    mount(<DataBackendPane initialSection="openapi" />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-endpoint]')));
    act(() => container?.querySelector<HTMLButtonElement>('[data-openapi-try-toggle]')?.click());
    const body = () => container?.querySelector<HTMLTextAreaElement>('[data-openapi-try-body]');
    const search = container?.querySelector<HTMLInputElement>('[aria-label="Filter endpoints"]');
    const input = body();
    if (!input || !search) throw new Error('Missing request body or endpoint filter');
    setInputValue(input, '{"code":"SAVE20"}');
    await act(async () => container?.querySelector<HTMLButtonElement>('[data-openapi-try-send]')?.click());
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-response]')));
    setInputValue(search, 'orders');
    expect(container?.querySelector('[data-openapi-try-response]')).toBeNull();
    expect(body()).toBeNull();
    setInputValue(search, '');
    expect(body()?.value).toBe('{"code":"SAVE20"}');
  });

  test('an invalid Bearer token stays masked and leaves the request ready to retry', async () => {
    mount(<DataBackendPane initialSection="openapi" />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-endpoint]')));
    act(() => container?.querySelector<HTMLButtonElement>('[data-openapi-try-toggle]')?.click());
    const token = container?.querySelector<HTMLInputElement>('[data-openapi-try-token]');
    const send = container?.querySelector<HTMLButtonElement>('[data-openapi-try-send]');
    if (!token || !send) throw new Error('Missing request controls');
    expect(token.type).toBe('password');
    setInputValue(token, '无效');
    await act(async () => send.click());
    expect(container?.querySelector('[data-openapi-try-error]')?.textContent).toContain('Bearer');
    expect(mockState.tryItCalls).toHaveLength(0);
    expect(send.disabled).toBe(false);
  });

  for (const [host, source, path, prefix] of [
    ['aba1-studio.localhost', 'ast', '/health', '/api/v1'],
    ['aba1-studio.localhost', 'ast', '/api/v1/health', ''],
    ['aba1-studio.localhost', 'ast', '/api/v2/items', ''],
    ['aba1-studio.localhost', 'ast', '/v2/orders', ''],
    ['aba1-studio.localhost', 'runtime', '/health', ''],
    ['local.test', 'ast', '/health', ''],
  ] as const) {
    test(`OpenAPI sends ${host} ${source} ${path} through the correct preview base`, async () => {
      const originalUrl = dom.location.href;
      try {
        dom.happyDOM.setURL(`https://${host}/`);
        mockState.openApiRoute = { source, path };
        mount(<DataBackendPane initialSection="openapi" />);
        await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-endpoint]')));
        act(() => container?.querySelector<HTMLButtonElement>('[data-openapi-try-toggle]')?.click());
        const base = container?.querySelector<HTMLInputElement>('[data-openapi-try-base]');
        const send = container?.querySelector<HTMLButtonElement>('[data-openapi-try-send]');
        if (!base || !send) throw new Error('Missing request controls');
        const proxy = `/__app_preview/${cartPreviewKey()}`;
        expect(base.value).toBe(proxy + prefix);
        await act(async () => send.click());
        expect(mockState.tryItCalls[0]?.path).toBe(proxy + prefix + path);
        setInputValue(base, proxy + '/custom/');
        await act(async () => send.click());
        expect(mockState.tryItCalls[1]?.path).toBe(proxy + '/custom' + path);
      } finally {
        dom.happyDOM.setURL(originalUrl);
      }
    });
  }

  test('Row 1 OpenApiDocView renders offline spec, toggles changed filter, and executes Try-It request', async () => {
    mount(<DataBackendPane initialSection="openapi" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-endpoint]')));
    expect(mockState.externalRequests).toEqual([]);

    const allEndpoints = Array.from(container?.querySelectorAll('[data-openapi-endpoint]') ?? []);
    expect(allEndpoints.length).toBe(2);

    const onlyChangedBtn = container?.querySelector('[data-openapi-filter="only-changed"]');
    expect(onlyChangedBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      onlyChangedBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(
      () =>
        mockState.openApiCalls.some((call) => call.onlyChanged) &&
        (container?.querySelectorAll('[data-openapi-endpoint]').length ?? 0) === 1,
    );

    const changedEndpoint = container?.querySelector('[data-openapi-endpoint="POST /api/v1/coupons/apply"]');
    expect(changedEndpoint).not.toBeNull();
    await act(async () => {
      changedEndpoint?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const tryBtn = container?.querySelector('[data-openapi-try-toggle="true"]');
    expect(tryBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      tryBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-form="true"]')));
    const bodyInput = container?.querySelector('[data-openapi-try-body="true"]');
    expect(bodyInput instanceof HTMLTextAreaElement).toBe(true);
    if (bodyInput instanceof HTMLTextAreaElement) {
      setInputValue(bodyInput, '{"code":"SAVE20"}');
    }

    const sendBtn = container?.querySelector('[data-openapi-try-send="true"]');
    await act(async () => {
      sendBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-response="true"]')));
    expect(mockState.tryItCalls.length).toBe(1);
    expect(mockState.tryItCalls[0].path).toBe(`/__app_preview/${cartPreviewKey()}/api/v1/coupons/apply`);
    expect(container?.querySelector('[data-openapi-try-response="true"]')?.textContent).toContain('200');
    expect(container?.querySelector('[data-openapi-try-response="true"]')?.textContent).toContain('discount_cents');
  });

  test('Row 2 DatabaseGridAndErdView supports inline edit with rollback on error, seed0 reset, and field ERD toggle', async () => {
    mockState.healthReadOnly = false;
    await act(async () => {
      await useAppStudioDiagnosticsStore.getState().loadStudioHealth({ force: true });
    });
    mount(<DataBackendPane initialSection="database" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-db-cell="1:status"]')));

    const pkCell = container?.querySelector('[data-db-cell="1:id"]');
    await act(async () => {
      pkCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(container?.querySelector('[data-db-cell-input="1:id"]')).toBeNull();

    const decimalCell = container?.querySelector('[data-db-cell="1:discount_amount"]');
    await act(async () => {
      decimalCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const badDecimalInput = container?.querySelector('[data-db-cell-input="1:discount_amount"]');
    expect(badDecimalInput instanceof HTMLInputElement).toBe(true);
    if (badDecimalInput instanceof HTMLInputElement) {
      setInputValue(badDecimalInput, 'not-a-number');
      await act(async () => {
        badDecimalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
    }
    await waitForCondition(() => Boolean(container?.querySelector('[data-db-cell-error="true"]')));
    expect(container?.querySelector('[data-db-cell-error="true"]')?.textContent).toContain('Invalid numeric value');

    await act(async () => {
      container
        ?.querySelector('[data-db-cell="1:discount_amount"]')
        ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const validDecimalInput = container?.querySelector('[data-db-cell-input="1:discount_amount"]');
    if (validDecimalInput instanceof HTMLInputElement) {
      setInputValue(validDecimalInput, '19.90');
      await act(async () => {
        validDecimalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
    }
    await waitForCondition(() => mockState.cellUpdates.some((entry) => entry.column === 'discount_amount'));
    expect(mockState.cellUpdates.at(-1)?.value).toBe('19.90');

    const statusCell = container?.querySelector('[data-db-cell="1:status"]');
    expect(statusCell?.textContent).toContain('pending');

    await act(async () => {
      statusCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const invalidInput = container?.querySelector('[data-db-cell-input="1:status"]');
    expect(invalidInput instanceof HTMLInputElement).toBe(true);
    if (invalidInput instanceof HTMLInputElement) {
      setInputValue(invalidInput, 'INVALID_STATUS');
      await act(async () => {
        invalidInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
    }

    await waitForCondition(() => Boolean(container?.querySelector('[data-db-cell-error="true"]')));
    expect(container?.querySelector('[data-db-cell-error="true"]')?.textContent).toContain(
      'Database constraint rejected update',
    );
    expect(container?.querySelector('[data-db-cell="1:status"]')?.textContent).toContain('pending');

    await act(async () => {
      container
        ?.querySelector('[data-db-cell="1:status"]')
        ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const validInput = container?.querySelector('[data-db-cell-input="1:status"]');
    if (validInput instanceof HTMLInputElement) {
      setInputValue(validInput, 'shipped');
      await act(async () => {
        validInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
    }

    await waitForCondition(
      () => (container?.querySelector('[data-db-cell="1:status"]')?.textContent ?? '').includes('shipped'),
    );
    expect(mockState.cellUpdates.at(-1)?.pk_values).toEqual({ id: 1 });

    const resetBtn = container?.querySelector('[data-db-reset-seed0="true"]');
    await act(async () => {
      resetBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(
      () =>
        mockState.resetBaselineCalls.length === 1 &&
        (container?.querySelector('[data-db-cell="1:status"]')?.textContent ?? '').includes('pending'),
    );
    expect(mockState.resetBaselineCalls[0].baseline_id).toBe('seed0');

    const erdToggle = container?.querySelector('[data-db-view-mode="erd"]');
    await act(async () => {
      erdToggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(() => Boolean(container?.querySelector('[data-erd-svg="true"]')));
    expect(container?.querySelector('[data-erd-table="orders"]')).not.toBeNull();
    expect(container?.querySelector('[data-erd-table="coupons"]')).not.toBeNull();
    expect(container?.querySelector('[data-erd-edge="orders.coupon_id->coupons.id"]')).not.toBeNull();
  });

  test('lists System architecture first, selects it by default and updates both labels on locale change', async () => {
    const { useI18nStore } = await import('@/lib/i18n');
    const { locale, setLocale } = useI18nStore.getState();
    mockState.enableMultiRoleC4 = true;
    useAppStudioStore.setState({ activeStageTab: 'spec' });
    try {
      await setLocale('zh-CN');
      mount(<AppStudioStage />);
      await flushMicrotasks();
      const [architectureTab, casesTab] = Array.from(container?.querySelectorAll('[data-diagram-mode]') ?? []);
      expect(architectureTab?.getAttribute('aria-selected')).toBe('true');
      expect(architectureTab?.textContent?.trim()).toBe('系统架构');
      expect(casesTab?.textContent?.trim()).toBe('时序用例');
      await waitForCondition(() => Boolean(container?.querySelector('[data-c4-multirole="true"]')));
      const diagram = container?.querySelector('[data-component-c4-diagram="true"]');
      expect(diagram?.getAttribute('aria-label')).toBe('系统架构');
      expect(container?.querySelector('[data-case-tree]')).toBeNull();
      await act(async () => { await setLocale('en'); });
      expect(architectureTab?.textContent?.trim()).toBe('System architecture');
      expect(casesTab?.textContent?.trim()).toBe('Sequence cases');
      expect(diagram?.getAttribute('aria-label')).toBe('System architecture');
    } finally {
      await act(async () => { await setLocale(locale); });
    }
  });

  test('browsing a fallback requirement from the project root never queues its preview account', async () => {
    mockState.enableMultiRoleC4 = true;
    useAppStudioStore.setState({
      activeStageTab: 'spec', activeTargetDirectory: '/workspace/shop-app',
      activeSliceId: null, activeChatScopeKind: 'global-chat',
    });
    mount(<AppStudioStage />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-diagram-role-trigger]')));
    await act(async () => container?.querySelector<HTMLButtonElement>('[data-diagram-role-trigger]')?.click());
    await act(async () => document.querySelector<HTMLElement>('[data-diagram-role-option="seller"]')?.click());
    expect(container?.querySelector('[data-diagram-role-trigger]')?.textContent).toContain('卖家');
    expect(Object.values(useAppStudioStageStore.getState().diagramRoleByWorkspace).some((c) => c?.pendingPreviewActorId)).toBe(false);
    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
        activeSliceId: 'cart-coupon', activeChatScopeKind: 'requirement',
      });
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-diagram-role-trigger]')));
    expect(container?.querySelector('[data-c4-feature-card="orders"]')).not.toBeNull();
  });

  test('links the preview account to its role and lets a role without an account inspect blocked cases', async () => {
    mockState.enableMultiRoleC4 = true;
    const dir = '/workspace/.worktrees/shop-app/cart-coupon';
    useAppStudioStore.setState({ activeStageTab: 'spec' });
    useAppStudioStageStore.setState({ selectedActorIdByDir: { [dir]: 'demo_shop' } });
    mount(<AppStudioStage />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-c4-feature-card="coupons"]')));
    const trigger = container?.querySelector<HTMLButtonElement>('[data-diagram-role-trigger]');
    if (!trigger) throw new Error('Missing architecture role menu');
    expect(trigger.textContent).toContain('卖家');
    expect(container?.querySelector('[data-c4-feature-card="coupons"]')?.textContent).toContain('1 API');
    expect(container?.querySelector('[data-c4-feature-card="orders"]')).toBeNull();
    expect(container?.querySelector('[data-c4-component-node="ui:/coupons"]')).toBeNull();
    expect(container?.querySelector('[data-c4-edge="actor:seller->mod:coupons"]')).not.toBeNull();

    await act(async () => trigger.click());
    const auditor = document.querySelector<HTMLElement>('[data-diagram-role-option="auditor"]');
    if (!auditor) throw new Error('Missing role without a demo account');
    await act(async () => auditor.click());
    expect(trigger.textContent).toContain('审计员');
    expect(container?.querySelector('[data-c4-feature-card="orders"]')?.textContent).toContain('1 API');
    expect(container?.querySelector('[data-c4-feature-card="coupons"]')).toBeNull();
    expect(container?.querySelector('[data-c4-component-node="ui:/orders"]')).toBeNull();
    expect(container?.querySelector('[data-c4-edge="actor:auditor->ui:/audit"]')?.textContent).toContain('403');
    await act(async () => container?.querySelector<HTMLButtonElement>('[data-diagram-mode="flowchart"]')?.click());
    expect(container?.querySelector('[data-case-item="reject_expired_coupon"]')).not.toBeNull();
    expect(container?.querySelector('[data-case-item="apply_coupon_happy"]')).toBeNull();
    expect(useAppStudioStageStore.getState().selectedActorIdByDir[dir]).toBe('demo_shop');
    expect(Object.values(useAppStudioStageStore.getState().diagramRoleByWorkspace)).toEqual([{ roleId: 'auditor' }]);

    await act(async () => trigger.click());
    await act(async () => document.querySelector<HTMLElement>('[data-diagram-role-option="user"]')?.click());
    expect(container?.querySelector('[data-case-item="apply_coupon_happy"]')).not.toBeNull();
    expect(container?.querySelector('[data-case-item="reject_expired_coupon"]')).toBeNull();
    expect(Object.values(useAppStudioStageStore.getState().diagramRoleByWorkspace)).toEqual([
      { roleId: 'user', pendingPreviewActorId: 'demo_user' },
    ]);
    await act(async () => trigger.click());
    await act(async () => document.querySelector<HTMLElement>('[data-diagram-role-select-all]')?.click());
    expect(container?.querySelectorAll('[data-case-item]')).toHaveLength(2);
    expect(useAppStudioStageStore.getState().selectedActorIdByDir[dir]).toBe('demo_shop');
  });

  test('Row 3 FeatureDiagramHubView renders shared Role/Module dropdowns, verdict-free Case tree, DB-level Sequence Diagram, AA Text toggle, and Multi-Role C4 view', async () => {
    mockState.enableMultiRoleC4 = true;
    useAppStudioStore.setState({ activeStageTab: 'spec' });
    mount(<AppStudioStage />);
    await flushMicrotasks();

    await act(async () => {
      container?.querySelector('[data-diagram-mode="flowchart"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-case-item="apply_coupon_happy"]')));

    // Shared top Role & Module dropdowns replace the old left Feature tree sidebar
    expect(container?.querySelector('[data-feature-tree="true"]')).toBeNull();
    expect(container?.querySelector('[data-diagram-role-trigger="true"]')).not.toBeNull();
    expect(container?.querySelector('[data-diagram-module-trigger="true"]')).not.toBeNull();
    expect(container?.querySelector('[data-case-origin-filter-bar="true"]')).not.toBeNull();

    // Open Module dropdown and verify both modules are listed
    await act(async () => {
      container
        ?.querySelector('[data-diagram-module-trigger="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelector('[data-diagram-module-option="orders"]')).not.toBeNull();
    expect(container?.querySelector('[data-diagram-module-option="coupons"]')).not.toBeNull();
    // Close dropdown
    await act(async () => {
      container
        ?.querySelector('[data-diagram-module-trigger="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // Verdict-free Case tree
    const caseTree = container?.querySelector('[data-case-tree="true"]');
    const caseItems = Array.from(caseTree?.querySelectorAll('[data-case-item]') ?? []);
    expect(caseItems.map((el) => el.getAttribute('data-case-item'))).toEqual([
      'apply_coupon_happy',
      'reject_expired_coupon',
    ]);
    expect(caseTree?.textContent ?? '').not.toContain('未运行');
    expect(caseTree?.textContent ?? '').not.toContain('通过');
    expect(caseTree?.textContent ?? '').not.toContain('失败');

    const seqSvg = container?.querySelector('[data-case-sequence-diagram="true"]');
    expect(seqSvg).not.toBeNull();
    expect(seqSvg?.textContent ?? '').toContain('PostgreSQL');
    const lifelines = seqSvg?.querySelectorAll<HTMLElement>('[data-sequence-lifeline]') ?? [];
    expect(lifelines).toHaveLength(seqSvg?.querySelectorAll('[data-sequence-participant]').length ?? 0);
    for (const line of lifelines) {
      expect(line.style.borderLeftStyle).toBe('solid');
    }

    // Click a sequence step arrow to pin into Left Chat composer
    const firstSeqStep = container?.querySelector('[data-sequence-step]');
    await act(async () => {
      firstSeqStep?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelector('[data-spec-pinned-hint="true"]')?.textContent).toContain('已引用到左侧对话');

    // Toggle to AA Text Steps view
    const aaToggle = container?.querySelector('[data-case-render-mode="aa-text"]');
    expect(aaToggle instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      aaToggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const aaView = container?.querySelector('[data-case-aa-text="true"]');
    expect(aaView).not.toBeNull();
    expect(aaView?.textContent ?? '').toContain('目标');
    expect(aaView?.textContent ?? '').toContain('前置条件');
    expect(aaView?.textContent ?? '').toContain('步骤');

    const componentToggle = container?.querySelector('[data-diagram-mode="component"]');
    expect(componentToggle instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      componentToggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-component-c4-diagram="true"]')));
    expect(container?.querySelector('[data-c4-multirole="true"]')).not.toBeNull();
    expect(container?.querySelector('[data-case-tree="true"]')).toBeNull();
    const dslBtn = Array.from(container?.querySelectorAll('button') ?? []).find(
      (btn) => btn.textContent?.trim() === 'DSL' || btn.textContent?.trim() === '隐藏 DSL',
    );
    expect(dslBtn).toBeUndefined();

    // Clicking a module card in C4 opens the sequence cases for that module
    const ordersC4Card = container?.querySelector('[data-c4-feature-card="orders"]');
    expect(ordersC4Card).not.toBeNull();
    await act(async () => {
      ordersC4Card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-case-tree="true"]')));

    // Select the second case and verify the divergence alert.
    const secondCaseBtn = container?.querySelector('[data-case-item="reject_expired_coupon"]');
    await act(async () => {
      secondCaseBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-case-divergence="true"]')));
    expect(container?.querySelector('[data-case-divergence="true"]')?.textContent).toContain('预期 422 校验错误');

    expect(container?.querySelector('[data-case-derive-branch]')).toBeNull();
    expect(container?.querySelector('[data-case-jump-preview]')).not.toBeNull();

    // Filter to coupons module (0 cases) via Module dropdown: add coupons first, then uncheck orders
    await act(async () => {
      container
        ?.querySelector('[data-diagram-module-trigger="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(async () => {
      const cb = container?.querySelector('[data-diagram-module-option="coupons"] input');
      if (cb instanceof HTMLInputElement) cb.click();
    });
    await act(async () => {
      const cb = container?.querySelector('[data-diagram-module-option="orders"] input');
      if (cb instanceof HTMLInputElement) cb.click();
    });
    // Wait until only coupons is selected (0 cases)
    await waitForCondition(() => (container?.querySelectorAll('[data-case-item]').length ?? 0) === 0);
    expect(container?.textContent).toContain('当前筛选条件下暂无关联用例');
  });

  const openSequenceCase = async (onReturnToChat: (() => void) | null) => {
    useAppStudioStore.setState({ activeStageTab: 'spec' });
    const { MobileStudioChatContext } = await import('../host/mobileStudio');
    mount(
      <MobileStudioChatContext.Provider value={onReturnToChat}>
        <AppStudioStage />
      </MobileStudioChatContext.Provider>,
    );
    await flushMicrotasks();
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-diagram-mode="flowchart"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-case-item="reject_expired_coupon"]')));
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-case-item="reject_expired_coupon"]')?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-case-open-source]')?.click();
    });
  };

  test('opens the selected sequence case as one file without leaving the mobile architecture panel', async () => {
    await openSequenceCase(() => {});
    expect(useAppStudioStore.getState().activeStageTab).toBe('spec');
    expect(container?.querySelector('[data-code-workspace-pane]')).toBeNull();
    const stage = useAppStudioStageStore.getState();
    expect(stage.codeDrawerOpen).toBe(true);
    expect(stage.codeDrawerMode).toBe('file');
    expect(stage.codeDrawerFilePath).toBe('qa/slices/cart-coupon/expired-coupon.case.yaml');
    expect(stage.codeDrawerTargetDirectory).toBe('/workspace/.worktrees/shop-app/cart-coupon');
  });

  test('opens the selected sequence case in Code project files without replacing other tabs', async () => {
    const { useFilesViewTabsStore } = await import('@/stores/useFilesViewTabsStore');
    const { byRoot, setSelectedPath } = useFilesViewTabsStore.getState();
    const root = '/workspace/.worktrees/shop-app/cart-coupon';
    const previous = `${root}/package.json`;
    const source = `${root}/qa/slices/cart-coupon/expired-coupon.case.yaml`;
    try {
      setSelectedPath(root, previous);
      await openSequenceCase(null);

      expect(container?.querySelector('[data-code-workspace-pane="true"]')).not.toBeNull();
      expect(container?.querySelector('[data-preview-more-trigger]')?.getAttribute('data-stage-more-active')).toBe('true');
      expect(container?.querySelector('[data-code-subview="files"]')?.getAttribute('aria-selected')).toBe('true');
      expect(container?.querySelector(`[data-code-open-tabs] button[title="${source}"]`)?.textContent).toContain('expired-coupon.case.yaml');
      expect(useFilesViewTabsStore.getState().byRoot[root]?.selectedPath).toBe(source);
      expect(useFilesViewTabsStore.getState().byRoot[root]?.openPaths).toEqual([previous, source]);
      expect(useAppStudioStageStore.getState().codeDrawerOpen).toBe(false);
    } finally {
      act(() => useFilesViewTabsStore.setState({ byRoot }));
    }
  });

  test('Row 3 DataBaselinesView lists multiple baselines, opens profile drawer, restores baseline, and prepares a new baseline', async () => {
    mockState.healthReadOnly = false;
    await act(async () => {
      await useAppStudioDiagnosticsStore.getState().loadStudioHealth({ force: true });
    });
    mount(<DataBackendPane initialSection="baselines" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-baseline-entry="orders/coupon_ready@2"]')));
    expect(container?.querySelectorAll('[data-baseline-entry]').length).toBe(2);

    const openProfileBtn = container?.querySelector('[data-baseline-open-profile="base/seed0@1"]');
    await act(async () => {
      openProfileBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(useAppStudioStageStore.getState().codeDrawerOpen).toBe(true);
    expect(useAppStudioStageStore.getState().codeDrawerFilePath).toBe(
      '.fda/baselines/base/seed0/1/profile.json',
    );

    const restoreBtn = container?.querySelector('[data-baseline-restore="orders/coupon_ready@2"]');
    await act(async () => {
      restoreBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-baselines-restore-notice="true"]')));
    expect(mockState.resetBaselineCalls.some((c) => c.baseline_id === 'coupon_ready')).toBe(true);

    const sqlModeBtn = container?.querySelector('[data-baseline-source-mode="sql"]');
    await act(async () => {
      sqlModeBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const sqlInput = container?.querySelector('[data-baseline-init-sql="true"]');
    expect(sqlInput instanceof HTMLTextAreaElement).toBe(true);
    if (sqlInput instanceof HTMLTextAreaElement) {
      setInputValue(sqlInput, 'SELECT 1;');
    }
    const submitBtn = container?.querySelector('[data-baseline-init-submit="true"]');
    await act(async () => {
      submitBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-baselines-init-notice="true"]')));
    expect(container?.querySelector('[data-baselines-init-notice="true"]')?.textContent).toContain('Sealed baseline');
  });

  test('Row 4 KnowledgeBaseView renders KB summary, domains, file drawer links, and sync action', async () => {
    mount(<DataBackendPane initialSection="kb" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-kb-domain="orders"]')));
    expect(container?.querySelector('[data-kb-lint-badge="valid"]')?.textContent).toContain('Lint 通过');
    expect(container?.textContent).toContain('Shop App');
    expect(container?.textContent).toContain('INV-001');

    const fileBtn = container?.querySelector('[data-kb-file="knowledge/domains/orders/spec.yaml"]');
    await act(async () => {
      fileBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(useAppStudioStageStore.getState().codeDrawerOpen).toBe(true);
    expect(useAppStudioStageStore.getState().codeDrawerFilePath).toBe(
      'knowledge/domains/orders/spec.yaml',
    );

    const syncBtn = container?.querySelector('[data-kb-sync-button="true"]');
    await act(async () => {
      syncBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-kb-sync-notice="true"]')));
    expect(container?.querySelector('[data-kb-sync-notice="true"]')?.textContent).toContain('同步完成');
  });

  test('Row 5 & 6 MockSandboxView and AppSettingsView configure mock_sandbox, webhook trigger, .env, and dev server', async () => {
    mockState.healthReadOnly = false;
    const devAction = {
      id: 'dev',
      name: 'Dev Server',
      command: 'bun run dev',
      source: 'personal' as const,
    };
    const runnerCalls: string[] = [];
    let isRunning = false;
    const mockRunner = {
      available: true,
      actions: [devAction],
      shown: devAction,
      isLoading: false,
      observe: () => () => undefined,
      runOf: () =>
        isRunning
          ? {
              directory: '/workspace/.worktrees/shop-app/cart-coupon',
              actionId: 'dev',
              tabId: 'tab-dev',
              sessionId: 'ses-dev',
              executionId: 'exec-1',
              status: 'running' as const,
            }
          : null,
      select: () => undefined,
      run: () => {
        isRunning = true;
        runnerCalls.push('run');
      },
      stop: () => {
        isRunning = false;
        runnerCalls.push('stop');
      },
      toggle: () => undefined,
      openSettings: () => undefined,
    };

    const consoleErrorSpy = spyOn(console, 'error');
    try {
      mount(
        <ProjectActionsRunnerContext.Provider value={mockRunner}>
          <DataBackendPane initialSection="mock" />
        </ProjectActionsRunnerContext.Provider>,
      );
      await flushMicrotasks();

      await waitForCondition(
        () =>
          (container?.querySelectorAll('[data-settings-outbound="outbound:http:stripe_checkout"]')
            .length ?? 0) === 2,
      );
      const duplicateKeyWarnings = consoleErrorSpy.mock.calls.filter((args) =>
        args.some((arg) => typeof arg === 'string' && arg.includes('same key')),
      );
      expect(duplicateKeyWarnings.length).toBe(0);
    } finally {
      consoleErrorSpy.mockRestore();
    }

    const saveMockBtn = container?.querySelector('[data-settings-save-mock="true"]');
    await act(async () => {
      saveMockBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => mockState.settingsUpdates.some((entry) => Boolean(entry.mock_sandbox)));

    const sendWebhookBtn = container?.querySelector('[data-settings-send-webhook="true"]');
    await act(async () => {
      sendWebhookBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(() => Boolean(container?.querySelector('[data-settings-webhook-deliveries="true"]')));
    expect(container?.querySelector('[data-settings-webhook-deliveries="true"]')?.textContent).toContain('200');

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="env"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-env-missing-key="STRIPE_WEBHOOK_SECRET"]')));

    const missingInput = container?.querySelector('[data-env-input="STRIPE_WEBHOOK_SECRET"]');
    expect(missingInput instanceof HTMLInputElement).toBe(true);
    if (missingInput instanceof HTMLInputElement) {
      setInputValue(missingInput, 'whsec_test_999');
    }

    const saveEnvBtn = container?.querySelector('[data-settings-save-env="true"]');
    await act(async () => {
      saveEnvBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(() => mockState.settingsUpdates.some((entry) => Boolean(entry.env_updates)));
    const envUpdate = mockState.settingsUpdates.find((entry) => Boolean(entry.env_updates));
    expect(envUpdate?.env_updates?.STRIPE_WEBHOOK_SECRET).toBe('whsec_test_999');

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="settings"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-devserver-start="true"]')));
    const startBtn = container?.querySelector('[data-devserver-start="true"]');
    await act(async () => {
      startBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(runnerCalls).toContain('run');
  });

  test('OpenAPI Try-It blocks empty effectiveBaseUrl with inline error and structured C4 diagram renders and drills into flow', async () => {
    mockState.emptyPreviewTargets = true;
    mount(<DataBackendPane initialSection="openapi" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-toggle="true"]')));
    await act(async () => {
      container?.querySelector('[data-openapi-try-toggle="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-form="true"]')));

    const baseInput = container?.querySelector('[data-openapi-try-base="true"]');
    expect(baseInput instanceof HTMLInputElement && baseInput.value).toBe('');

    await act(async () => {
      container?.querySelector('[data-openapi-try-send="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-error="true"]')));
    expect(mockState.tryItCalls.length).toBe(0);
    expect(mockState.rawTryItOrRootApiCalls.length).toBe(0);

    useAppStudioStore.setState({ activeStageTab: 'spec' });
    mount(<AppStudioStage />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-c4-component-node="mod:orders"]')));

    await act(async () => {
      container?.querySelector('[data-c4-component-node="mod:orders"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-case-tree="true"]')));
    expect(container?.querySelector('[data-case-tree="true"]')).not.toBeNull();
  });

  test('seed0 reset resets pagination offset to 0, stale component diagrams do not flash, and workspace switch resets local state', async () => {
    mockState.healthReadOnly = false;
    await act(async () => {
      await useAppStudioDiagnosticsStore.getState().loadStudioHealth({ force: true });
    });
    mockState.totalOrderCount = 60;
    mount(<DataBackendPane initialSection="database" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-db-cell="1:status"]')));
    const nextPageBtn = Array.from(container?.querySelectorAll('button') ?? []).find((btn) =>
      btn.textContent?.includes('Next'),
    );
    expect(nextPageBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      nextPageBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => mockState.rowCalls.some((call) => call.offset === 50));

    await act(async () => {
      container?.querySelector('[data-db-reset-seed0="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(
      () =>
        mockState.resetBaselineCalls.length === 1 &&
        mockState.rowCalls.at(-1)?.offset === 0 &&
        (container?.textContent ?? '').includes('1-2 / 60'),
    );

    const pkCell = container?.querySelector('[data-db-cell="1:id"]');
    await act(async () => {
      pkCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(container?.querySelector('[data-db-cell-input="1:id"]')).toBeNull();

    const decimalCell = container?.querySelector('[data-db-cell="1:discount_amount"]');
    await act(async () => {
      decimalCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const badDecimalInput = container?.querySelector('[data-db-cell-input="1:discount_amount"]');
    expect(badDecimalInput instanceof HTMLInputElement).toBe(true);
    if (badDecimalInput instanceof HTMLInputElement) {
      setInputValue(badDecimalInput, 'not-a-number');
      await act(async () => {
        badDecimalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
    }
    await waitForCondition(() => Boolean(container?.querySelector('[data-db-cell-error="true"]')));
    expect(container?.querySelector('[data-db-cell-error="true"]')?.textContent).toContain('Invalid numeric value');

    await act(async () => {
      container
        ?.querySelector('[data-db-cell="1:discount_amount"]')
        ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const validDecimalInput = container?.querySelector('[data-db-cell-input="1:discount_amount"]');
    if (validDecimalInput instanceof HTMLInputElement) {
      setInputValue(validDecimalInput, '19.90');
      await act(async () => {
        validDecimalInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
    }
    await waitForCondition(() => mockState.cellUpdates.some((entry) => entry.column === 'discount_amount'));
    expect(mockState.cellUpdates.at(-1)?.value).toBe('19.90');

    const statusCell = container?.querySelector('[data-db-cell="1:status"]');
    await act(async () => {
      statusCell?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(container?.querySelector('[data-db-cell-input="1:status"]')).not.toBeNull();

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/billing-ws',
        activeSliceId: 'billing-ws',
      });
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-db-cell="901:amount_cents"]')));
    expect(container?.querySelector('[data-db-cell-input="1:status"]')).toBeNull();
    expect(container?.querySelector('[role="status"]')).toBeNull();

    useAppStudioStore.setState({
      activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
      activeSliceId: 'cart-coupon',
      activeStageTab: 'spec',
    });
    mount(<AppStudioStage />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-c4-component-node="mod:orders"]')));

    // Switching workspace resets diagram hub state cleanly without flashing stale nodes
    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/billing-ws',
        activeSliceId: 'billing-ws',
      });
    });
    await flushMicrotasks();
    expect(container?.querySelector('[data-c4-component-node="mod:orders"]')).toBeNull();

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
        activeSliceId: 'cart-coupon',
      });
    });
    await flushMicrotasks();

    await act(async () => {
      container?.querySelector('[data-stage-tab="data-backend"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-data-backend-nav-item="openapi"]')));
    await act(async () => {
      container?.querySelector('[data-data-backend-nav-item="openapi"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-toggle="true"]')));
    await act(async () => {
      container?.querySelector('[data-openapi-try-toggle="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const baseInput = container?.querySelector('[data-openapi-try-base="true"]');
    if (baseInput instanceof HTMLInputElement) {
      setInputValue(baseInput, 'http://127.0.0.1:9999');
    }

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/billing-ws',
        activeSliceId: 'billing-ws',
      });
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-endpoint="GET /api/v1/billing/invoices"]')));
    expect(container?.querySelector('[data-openapi-try-form="true"]')).toBeNull();

    await act(async () => {
      container?.querySelector('[data-data-backend-nav-item="mock"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-settings-send-webhook="true"]')));
    await act(async () => {
      container?.querySelector('[data-settings-send-webhook="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-settings-webhook-deliveries="true"]')));

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon',
        activeSliceId: 'cart-coupon',
      });
    });
    await waitForCondition(() => container?.querySelector('[data-settings-webhook-deliveries="true"]') === null);

    await act(async () => {
      container?.querySelector('[data-data-backend-nav-item="env"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-env-input="STRIPE_WEBHOOK_SECRET"]')));
    const stripeInput = container?.querySelector('[data-env-input="STRIPE_WEBHOOK_SECRET"]');
    expect(stripeInput instanceof HTMLInputElement && stripeInput.value).toBe('');
  });

  test('normalizes trailing-slash targetDirectory keys across AppSettingsView and OpenApiDocView store lookups', async () => {
    useAppStudioStore.setState({
      activeTargetDirectory: '/workspace/.worktrees/shop-app/cart-coupon/',
      activeSliceId: 'cart-coupon',
    });

    mount(<DataBackendPane initialSection="env" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-env-missing-key="STRIPE_WEBHOOK_SECRET"]')));
    const stageAfterSettings = useAppStudioStageStore.getState();
    expect(stageAfterSettings.settingsByDir['/workspace/.worktrees/shop-app/cart-coupon']).toBeDefined();
    expect(stageAfterSettings.settingsByDir['/workspace/.worktrees/shop-app/cart-coupon/']).toBeUndefined();

    await act(async () => {
      container?.querySelector('[data-data-backend-nav-item="mock"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-settings-save-mock="true"]')));
    await act(async () => {
      container?.querySelector('[data-settings-save-mock="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => mockState.settingsUpdates.some((entry) => Boolean(entry.mock_sandbox)));
    expect(useAppStudioStageStore.getState().settingsByDir['/workspace/.worktrees/shop-app/cart-coupon/']).toBeUndefined();

    await act(async () => {
      container?.querySelector('[data-data-backend-nav-item="openapi"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-toggle="true"]')));
    await act(async () => {
      container?.querySelector('[data-openapi-try-toggle="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-form="true"]')));
    expect(container?.textContent).toContain('填入预览 Token');
  });

  test('MockSandboxView edits egress_guard, allowlist, HTTP/SMTP bindings and saves to deployment.yaml via studio settings', async () => {
    mount(<DataBackendPane initialSection="mock" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-mock-sandbox-view="true"]')));
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-settings-outbound="outbound:http:stripe_checkout"]')),
    );

    expect(container?.textContent).toContain('.fda/deployment.yaml');
    expect(container?.querySelector('[data-mock-runtime-mode]')).toBeNull();

    const egressGuardSelect = container?.querySelector('[data-mock-egress-guard]');
    expect(egressGuardSelect instanceof HTMLSelectElement).toBe(true);
    if (egressGuardSelect instanceof HTMLSelectElement) {
      setInputValue(egressGuardSelect, 'block_unmocked');
    }

    const allowlistInput = container?.querySelector('[data-mock-egress-allowlist]');
    expect(allowlistInput instanceof HTMLInputElement).toBe(true);
    if (allowlistInput instanceof HTMLInputElement) {
      setInputValue(allowlistInput, 'hooks.slack.com, api.github.com');
    }

    const expandHttpBtn = container?.querySelector(
      '[data-mock-binding-toggle="outbound:http:stripe_checkout"]',
    );
    expect(expandHttpBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      expandHttpBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const httpEditor = container?.querySelector(
      '[data-mock-binding-editor="outbound:http:stripe_checkout"]',
    );
    expect(httpEditor).not.toBeNull();

    const methodSelect = httpEditor?.querySelector('[data-mock-binding-method]');
    expect(methodSelect instanceof HTMLSelectElement).toBe(true);
    if (methodSelect instanceof HTMLSelectElement) {
      setInputValue(methodSelect, 'POST');
    }

    const urlPatternInput = httpEditor?.querySelector('[data-mock-binding-url-pattern]');
    expect(urlPatternInput instanceof HTMLInputElement).toBe(true);
    if (urlPatternInput instanceof HTMLInputElement) {
      setInputValue(urlPatternInput, 'https://api.stripe.com/v1/checkout/sessions');
    }

    const baseUrlEnvInput = httpEditor?.querySelector('[data-mock-binding-base-url-env]');
    expect(baseUrlEnvInput instanceof HTMLInputElement).toBe(true);
    if (baseUrlEnvInput instanceof HTMLInputElement) {
      setInputValue(baseUrlEnvInput, 'STRIPE_BASE_URL');
    }

    const defaultResponseInput = httpEditor?.querySelector('[data-mock-binding-response]');
    expect(defaultResponseInput instanceof HTMLTextAreaElement).toBe(true);
    if (defaultResponseInput instanceof HTMLTextAreaElement) {
      setInputValue(defaultResponseInput, '{"id":"cs_test_1"}');
    }

    const addBindingBtn = container?.querySelector('[data-mock-add-binding]');
    expect(addBindingBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      addBindingBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const customEditors = Array.from(container?.querySelectorAll('[data-mock-custom-binding]') ?? []);
    expect(customEditors.length).toBe(1);
    const customCard = customEditors[0];

    const customIdInput = customCard?.querySelector('[data-mock-binding-id]');
    expect(customIdInput instanceof HTMLInputElement).toBe(true);
    if (customIdInput instanceof HTMLInputElement) {
      setInputValue(customIdInput, 'outbound:email:welcome');
    }

    const customKindSelect = customCard?.querySelector('[data-mock-binding-kind]');
    expect(customKindSelect instanceof HTMLSelectElement).toBe(true);
    if (customKindSelect instanceof HTMLSelectElement) {
      setInputValue(customKindSelect, 'email');
    }

    const smtpHostInput = customCard?.querySelector('[data-mock-binding-smtp-host-env]');
    expect(smtpHostInput instanceof HTMLInputElement).toBe(true);
    if (smtpHostInput instanceof HTMLInputElement) {
      setInputValue(smtpHostInput, 'SMTP_HOST');
    }

    const smtpPortInput = customCard?.querySelector('[data-mock-binding-smtp-port-env]');
    expect(smtpPortInput instanceof HTMLInputElement).toBe(true);
    if (smtpPortInput instanceof HTMLInputElement) {
      setInputValue(smtpPortInput, 'SMTP_PORT');
    }

    const smtpBehaviorSelect = customCard?.querySelector('[data-mock-binding-behavior]');
    expect(smtpBehaviorSelect instanceof HTMLSelectElement).toBe(true);
    if (smtpBehaviorSelect instanceof HTMLSelectElement) {
      setInputValue(smtpBehaviorSelect, 'accept');
    }

    const saveBtn = container?.querySelector('[data-settings-save-mock="true"]');
    expect(saveBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      saveBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    await waitForCondition(() => mockState.settingsUpdates.length === 1);
    const saved = mockState.settingsUpdates[0]?.mock_sandbox;
    expect(saved).toEqual({
      schema_version: '1',
      enabled: true,
      egress_guard: 'block_unmocked',
      egress_allowlist: ['hooks.slack.com', 'api.github.com'],
      default_status: 200,
      latency_ms: 0,
      disabled_ids: [],
      bindings: {
        'outbound:http:stripe_checkout': {
          def_ref: 'outbound:http:stripe_checkout',
          kind: 'http',
          method: 'POST',
          url_pattern: 'https://api.stripe.com/v1/checkout/sessions',
          base_url_env: 'STRIPE_BASE_URL',
          path: '',
          smtp_host_env: 'SMTP_HOST',
          smtp_port_env: 'SMTP_PORT',
          enabled: true,
          default_status: 200,
          latency_ms: 0,
          default_behavior: 'status_200',
          default_response: { id: 'cs_test_1' },
        },
        'outbound:email:welcome': {
          def_ref: 'outbound:email:welcome',
          kind: 'email',
          method: '*',
          url_pattern: '',
          base_url_env: '',
          path: '',
          smtp_host_env: 'SMTP_HOST',
          smtp_port_env: 'SMTP_PORT',
          enabled: true,
          default_status: 200,
          latency_ms: 0,
          default_behavior: 'accept',
          default_response: {},
        },
      },
    });
  });

  test('MockSandboxView blocks save on invalid outbound default_response JSON', async () => {
    mount(<DataBackendPane initialSection="mock" />);
    await flushMicrotasks();

    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-mock-binding-toggle="outbound:http:stripe_checkout"]')),
    );

    const expandHttpBtn = container?.querySelector(
      '[data-mock-binding-toggle="outbound:http:stripe_checkout"]',
    );
    await act(async () => {
      expandHttpBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const defaultResponseInput = container?.querySelector(
      '[data-mock-binding-editor="outbound:http:stripe_checkout"] [data-mock-binding-response]',
    );
    expect(defaultResponseInput instanceof HTMLTextAreaElement).toBe(true);
    if (defaultResponseInput instanceof HTMLTextAreaElement) {
      setInputValue(defaultResponseInput, '{not valid json');
    }

    const saveBtn = container?.querySelector('[data-settings-save-mock="true"]');
    await act(async () => {
      saveBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flushMicrotasks();

    const alertEl = container?.querySelector('[data-settings-mock-section="true"] [role="alert"]');
    expect(alertEl).not.toBeNull();
    expect(mockState.settingsUpdates.length).toBe(0);
  });

  test('MockSandboxView resets binding default_status to 200 when switching default_behavior from status_500 back to status_200', async () => {
    mount(<DataBackendPane initialSection="mock" />);
    await flushMicrotasks();

    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-mock-binding-toggle="outbound:http:stripe_checkout"]')),
    );

    const expandHttpBtn = container?.querySelector(
      '[data-mock-binding-toggle="outbound:http:stripe_checkout"]',
    );
    await act(async () => {
      expandHttpBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const getBehaviorSelect = () =>
      container?.querySelector(
        '[data-mock-binding-editor="outbound:http:stripe_checkout"] [data-mock-binding-behavior]',
      );
    const saveBtn = container?.querySelector('[data-settings-save-mock="true"]');

    const behaviorSelect500 = getBehaviorSelect();
    expect(behaviorSelect500 instanceof HTMLSelectElement).toBe(true);
    if (behaviorSelect500 instanceof HTMLSelectElement) {
      setInputValue(behaviorSelect500, 'status_500');
    }

    await act(async () => {
      saveBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => mockState.settingsUpdates.length === 1);
    const firstSavedBindings = mockState.settingsUpdates[0]?.mock_sandbox?.bindings;
    expect(
      firstSavedBindings &&
        typeof firstSavedBindings === 'object' &&
        !Array.isArray(firstSavedBindings)
        ? firstSavedBindings['outbound:http:stripe_checkout']
        : null,
    ).toMatchObject({
      default_behavior: 'status_500',
      default_status: 500,
    });

    const behaviorSelect200 = getBehaviorSelect();
    expect(behaviorSelect200 instanceof HTMLSelectElement).toBe(true);
    if (behaviorSelect200 instanceof HTMLSelectElement) {
      setInputValue(behaviorSelect200, 'status_200');
    }

    await act(async () => {
      saveBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => mockState.settingsUpdates.length === 2);
    const secondSavedBindings = mockState.settingsUpdates[1]?.mock_sandbox?.bindings;
    expect(
      secondSavedBindings &&
        typeof secondSavedBindings === 'object' &&
        !Array.isArray(secondSavedBindings)
        ? secondSavedBindings['outbound:http:stripe_checkout']
        : null,
    ).toMatchObject({
      default_behavior: 'status_200',
      default_status: 200,
    });
  });

  test('keeps strictly base 6-group sidebar rows when /studio/components returns empty counts', async () => {
    mount(<DataBackendPane />);
    await waitForCondition(() => mockState.componentsCalls.length >= 1);
    await flushMicrotasks();

    const navButtons = Array.from(container?.querySelectorAll('[data-data-backend-nav-item]') ?? []);
    expect(navButtons.map((el) => el.getAttribute('data-data-backend-nav-item'))).toEqual([
      'overview',
      'users',
      'permissions',
      'database',
      'openapi',
      'identities',
      'baselines',
      'mock',
      'errors',
      'logs',
      'requests',
      'kb',
      'env',
      'settings',
    ]);
  });

  test('dynamically inserts detected component kinds right after database with count badges and hides undetected kinds', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.componentsPayloadByDir[cartDir] = {
      schema_version: '1',
      source_digest: 'digest-mixed',
      egress_guard: 'block_unmocked',
      sandbox_enabled: true,
      counts: { http: 1, email: 0, mq: 1, redis: 1, storage: 0 },
      items: [
        {
          id: 'outbound:http:stripe_charge',
          kind: 'http',
          operation: 'post',
          direction: 'outbound',
          target: 'https://api.stripe.com/v1/charges',
          source_file: 'backend/app/services/payment.py',
          line: 42,
          explicit: true,
          business_name: '支付扣款',
          description: '调用 Stripe 创建扣款',
          role: 'payment_gateway',
          key_template: '',
          effective_key_template: '',
          topic: '',
          effective_topic: '',
          payload_model: '',
          payload_fields: [],
          url_pattern: 'https://api.stripe.com/v1/charges',
          effective_url_pattern: 'https://api.stripe.com/v1/charges',
          base_url_env: 'STRIPE_BASE_URL',
          enclosing_symbol: 'charge_order',
          code_snippet: 'async def charge_order():\n    return await client.post("/v1/charges")',
          snippet_start_line: 41,
          mock_binding: {
            binding_key: 'stripe_charge',
            def_ref: 'outbound:http:stripe_charge',
            enabled: true,
            method: 'POST',
            url_pattern: 'https://api.stripe.com/v1/charges',
            base_url_env: 'STRIPE_BASE_URL',
            smtp_host_env: 'SMTP_HOST',
            smtp_port_env: 'SMTP_PORT',
            default_status: 200,
            default_behavior: 'status_200',
            latency_ms: 10,
            default_response: { charge_id: 'ch_001', paid: true },
            response_fields: [
              { name: 'charge_id', type: 'string', sample: 'ch_001' },
              { name: 'paid', type: 'boolean', sample: 'true' },
            ],
          },
        },
        {
          id: 'outbound:mq:order_created',
          kind: 'mq',
          operation: 'publish',
          direction: 'publish',
          target: 'rabbitmq',
          source_file: 'backend/app/events.py',
          line: 25,
          explicit: true,
          business_name: '订单创建事件',
          description: '广播订单创建事件',
          role: 'event_bus',
          key_template: '',
          effective_key_template: '',
          topic: 'order.created',
          effective_topic: 'order.created',
          payload_model: 'OrderCreatedEvent',
          payload_fields: [
            { name: 'order_id', type: 'str', required: true, default: null, constraints: [] },
            { name: 'amount', type: 'int', required: true, default: null, constraints: ['gt=0'] },
          ],
          url_pattern: '',
          effective_url_pattern: '',
          base_url_env: '',
          enclosing_symbol: 'emit_order_created',
          code_snippet:
            'async def emit_order_created(event: OrderCreatedEvent):\n    await producer.publish("order.created", event)',
          snippet_start_line: 24,
          mock_binding: null,
        },
        {
          id: 'outbound:redis:order_lock',
          kind: 'redis',
          operation: 'set',
          direction: 'write',
          target: 'lock:order:{order_id}',
          source_file: 'backend/app/cache.py',
          line: 12,
          explicit: false,
          business_name: '订单幂等锁',
          description: '防止并发重复支付',
          role: 'distributed_lock',
          key_template: 'lock:order:{order_id}',
          effective_key_template: 'lock:order:{order_id}',
          topic: '',
          effective_topic: '',
          payload_model: '',
          payload_fields: [],
          url_pattern: '',
          effective_url_pattern: '',
          base_url_env: '',
          enclosing_symbol: 'acquire_order_lock',
          code_snippet: 'await redis.set(f"lock:order:{order_id}", "1", ex=30)',
          snippet_start_line: 11,
          mock_binding: null,
        },
      ],
    };

    mount(<DataBackendPane />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-nav-item="component:mq"]')),
    );

    const navButtons = Array.from(container?.querySelectorAll('[data-data-backend-nav-item]') ?? []);
    expect(navButtons.map((el) => el.getAttribute('data-data-backend-nav-item'))).toEqual([
      'overview',
      'users',
      'permissions',
      'database',
      'openapi',
      'component:http',
      'component:mq',
      'component:redis',
      'identities',
      'baselines',
      'mock',
      'errors',
      'logs',
      'requests',
      'kb',
      'env',
      'settings',
    ]);
    expect(container?.querySelector('[data-data-backend-nav-item="component:email"]')).toBeNull();
    expect(container?.querySelector('[data-data-backend-nav-item="component:storage"]')).toBeNull();
    expect(container?.querySelector('[data-data-backend-nav-count="component:http"]')?.textContent).toBe('1');
    expect(container?.querySelector('[data-data-backend-nav-count="component:mq"]')?.textContent).toBe('1');
    expect(container?.querySelector('[data-data-backend-nav-count="component:redis"]')?.textContent).toBe('1');
  });

  test('MQ explorer renders topic, payload_fields, source snippet, attaches field draft without mutating pendingInputText, and opens source without :line', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.componentsPayloadByDir[cartDir] = {
      schema_version: '1',
      source_digest: 'digest-mq',
      egress_guard: 'block_unmocked',
      sandbox_enabled: true,
      counts: { http: 0, email: 0, mq: 1, redis: 0, storage: 0 },
      items: [
        {
          id: 'outbound:mq:order_created',
          kind: 'mq',
          operation: 'publish',
          direction: 'publish',
          target: 'rabbitmq',
          source_file: 'backend/app/events.py:25',
          line: 25,
          explicit: true,
          business_name: '订单创建事件',
          description: '广播订单创建事件',
          role: 'event_bus',
          key_template: '',
          effective_key_template: '',
          topic: 'order.created',
          effective_topic: 'order.created',
          payload_model: 'OrderCreatedEvent',
          payload_fields: [
            { name: 'order_id', type: 'str', required: true, default: null, constraints: [] },
            { name: 'amount', type: 'int', required: true, default: null, constraints: ['gt=0'] },
          ],
          url_pattern: '',
          effective_url_pattern: '',
          base_url_env: '',
          enclosing_symbol: 'emit_order_created',
          code_snippet:
            'async def emit_order_created(event: OrderCreatedEvent):\n    await producer.publish("order.created", event)',
          snippet_start_line: 24,
          mock_binding: null,
        },
      ],
    };

    useInputStore.getState().setPendingInputText('keep-existing-input');
    mount(<DataBackendPane />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-nav-item="component:mq"]')),
    );

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="component:mq"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-component-explorer-view="mq"]')),
    );

    expect(container?.textContent).toContain('order.created');
    expect(container?.querySelector('[data-component-field-row="order_id"]')).not.toBeNull();
    expect(container?.querySelector('[data-component-field-row="amount"]')?.textContent).toContain(
      'gt=0',
    );
    expect(container?.querySelector('[data-component-open-source="true"]')?.textContent).toBe(
      'backend/app/events.py:25',
    );
    expect(container?.textContent).not.toContain('backend/app/events.py:25:25');
    expect(container?.querySelector('[data-component-source-snippet="true"]')?.textContent).toContain(
      'producer.publish("order.created", event)',
    );
    expect(
      container?.querySelector('[data-snippet-line="25"][data-snippet-active="true"]'),
    ).not.toBeNull();

    await act(async () => {
      container
        ?.querySelector('[data-component-field-row="amount"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(useInputStore.getState().pendingInputText).toBe('keep-existing-input');
    const drafts = useInlineCommentDraftStore
      .getState()
      .getDrafts({ directory: cartDir, sessionKey: 'draft' });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.fileLabel).toContain('order.created');
    expect(drafts[0]?.fileLabel).toContain('amount');
    expect(container?.querySelector('[data-component-pinned-hint="true"]')?.textContent).toContain(
      '已引用到左侧对话',
    );

    await act(async () => {
      container
        ?.querySelector('[data-component-open-source="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const stageState = useAppStudioStageStore.getState();
    expect(stageState.codeDrawerOpen).toBe(true);
    expect(stageState.codeDrawerMode).toBe('file');
    expect(stageState.codeDrawerFilePath).toBe('backend/app/events.py');
    expect(stageState.codeDrawerTargetDirectory).toBe(cartDir);
  });

  test('HTTP explorer renders mock_binding response_fields with click-to-chat and Redis explorer highlights {order_id} placeholder', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.componentsPayloadByDir[cartDir] = {
      schema_version: '1',
      source_digest: 'digest-http-redis',
      egress_guard: 'block_unmocked',
      sandbox_enabled: true,
      counts: { http: 1, email: 0, mq: 0, redis: 1, storage: 0 },
      items: [
        {
          id: 'outbound:http:stripe_charge',
          kind: 'http',
          operation: 'post',
          direction: 'outbound',
          target: 'https://api.stripe.com/v1/charges',
          source_file: 'backend/app/services/payment.py',
          line: 42,
          explicit: true,
          business_name: '支付扣款',
          description: '调用 Stripe 创建扣款',
          role: 'payment_gateway',
          key_template: '',
          effective_key_template: '',
          topic: '',
          effective_topic: '',
          payload_model: '',
          payload_fields: [],
          url_pattern: 'https://api.stripe.com/v1/charges',
          effective_url_pattern: 'https://api.stripe.com/v1/charges',
          base_url_env: 'STRIPE_BASE_URL',
          enclosing_symbol: 'charge_order',
          code_snippet: 'return await client.post("/v1/charges")',
          snippet_start_line: 42,
          mock_binding: {
            binding_key: 'stripe_charge',
            def_ref: 'outbound:http:stripe_charge',
            enabled: true,
            method: 'POST',
            url_pattern: 'https://api.stripe.com/v1/charges',
            base_url_env: 'STRIPE_BASE_URL',
            smtp_host_env: 'SMTP_HOST',
            smtp_port_env: 'SMTP_PORT',
            default_status: 200,
            default_behavior: 'status_200',
            latency_ms: 15,
            default_response: { charge_id: 'ch_123' },
            response_fields: [{ name: 'charge_id', type: 'string', sample: 'ch_123' }],
          },
        },
        {
          id: 'outbound:redis:order_lock',
          kind: 'redis',
          operation: 'set',
          direction: 'write',
          target: 'lock:order:{order_id}',
          source_file: 'backend/app/cache.py',
          line: 12,
          explicit: false,
          business_name: '订单幂等锁',
          description: '',
          role: 'distributed_lock',
          key_template: 'lock:order:{order_id}',
          effective_key_template: 'lock:order:{order_id}',
          topic: '',
          effective_topic: '',
          payload_model: '',
          payload_fields: [],
          url_pattern: '',
          effective_url_pattern: '',
          base_url_env: '',
          enclosing_symbol: 'acquire_order_lock',
          code_snippet: 'await redis.set(f"lock:order:{order_id}", "1", ex=30)',
          snippet_start_line: 12,
          mock_binding: null,
        },
      ],
    };

    mount(<DataBackendPane />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-nav-item="component:http"]')),
    );

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="component:http"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-component-response-field-row="charge_id"]')),
    );

    expect(container?.querySelector('[data-component-egress-badge="true"]')?.textContent).toContain(
      'Egress: 拦截未 Mock',
    );

    await act(async () => {
      container
        ?.querySelector('[data-component-response-field-row="charge_id"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const drafts = useInlineCommentDraftStore
      .getState()
      .getDrafts({ directory: cartDir, sessionKey: 'draft' });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.fileLabel).toContain('charge_id');
    expect(drafts[0]?.code).toContain('field_sample: ch_123');

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="component:redis"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-component-explorer-view="redis"]')),
    );

    const paramPill = container?.querySelector('[data-template-param="{order_id}"]');
    expect(paramPill).not.toBeNull();
    expect(paramPill?.textContent).toBe('{order_id}');
    expect(container?.textContent).toContain(
      '当前展示离线代码契约；运行态实时键值浏览将在后续版本接入',
    );
  });

  test('falls back automatically to openapi when switching workspace removes the active component kind', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const billingDir = '/workspace/.worktrees/shop-app/billing-ws';
    mockState.componentsPayloadByDir[cartDir] = {
      schema_version: '1',
      source_digest: 'digest-mq-only',
      egress_guard: 'block_unmocked',
      sandbox_enabled: true,
      counts: { http: 0, email: 0, mq: 1, redis: 0, storage: 0 },
      items: [
        {
          id: 'outbound:mq:order_created',
          kind: 'mq',
          operation: 'publish',
          direction: 'publish',
          target: 'rabbitmq',
          source_file: 'backend/app/events.py',
          line: 25,
          explicit: true,
          business_name: '订单创建事件',
          description: '',
          role: 'event_bus',
          key_template: '',
          effective_key_template: '',
          topic: 'order.created',
          effective_topic: 'order.created',
          payload_model: '',
          payload_fields: [],
          url_pattern: '',
          effective_url_pattern: '',
          base_url_env: '',
          enclosing_symbol: 'emit_order_created',
          code_snippet: '',
          snippet_start_line: 1,
          mock_binding: null,
        },
      ],
    };
    mockState.componentsPayloadByDir[billingDir] = {
      schema_version: '1',
      source_digest: 'digest-billing-empty',
      egress_guard: 'block_unmocked',
      sandbox_enabled: true,
      counts: { http: 0, email: 0, mq: 0, redis: 0, storage: 0 },
      items: [],
    };

    mount(<DataBackendPane />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-nav-item="component:mq"]')),
    );

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="component:mq"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-component-explorer-view="mq"]')),
    );

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: billingDir,
        activeSliceId: 'billing-ws',
      });
    });

    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-openapi-doc-view="true"]')),
    );
    expect(container?.querySelector('[data-data-backend-nav-item="component:mq"]')).toBeNull();
    expect(
      container
        ?.querySelector('[data-data-backend-nav-item="openapi"]')
        ?.getAttribute('aria-selected'),
    ).toBe('true');
  });

  test('Email and Storage explorers render SMTP/placeholder details and header 引用到对话 attaches whole-item draft without mutating pendingInputText', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.componentsPayloadByDir[cartDir] = {
      schema_version: '1',
      source_digest: 'digest-email-storage',
      egress_guard: 'warn',
      sandbox_enabled: true,
      counts: { http: 0, email: 1, mq: 0, redis: 0, storage: 1 },
      items: [
        {
          id: 'outbound:email:order_receipt',
          kind: 'email',
          operation: 'send',
          direction: 'outbound',
          target: 'receipt_template',
          source_file: 'backend/app/services/mailer.py',
          line: 18,
          explicit: true,
          business_name: '订单回执邮件',
          description: '发送支付成功回执',
          role: 'transactional_mail',
          key_template: '',
          effective_key_template: '',
          topic: '',
          effective_topic: '',
          payload_model: '',
          payload_fields: [],
          url_pattern: '',
          effective_url_pattern: '',
          base_url_env: '',
          enclosing_symbol: 'send_receipt',
          code_snippet: 'await smtp.send_message(msg)',
          snippet_start_line: 18,
          mock_binding: {
            binding_key: 'order_receipt',
            def_ref: 'outbound:email:order_receipt',
            enabled: true,
            method: '*',
            url_pattern: '',
            base_url_env: '',
            smtp_host_env: 'MAIL_SMTP_HOST',
            smtp_port_env: 'MAIL_SMTP_PORT',
            default_status: 250,
            default_behavior: 'accept_250',
            latency_ms: 5,
            default_response: {},
            response_fields: [],
          },
        },
        {
          id: 'outbound:storage:invoice_pdf',
          kind: 'storage',
          operation: 'put_object',
          direction: 'write',
          target: 's3://invoices/{year}/{order_id}.pdf',
          source_file: 'backend/app/storage.py',
          line: 33,
          explicit: true,
          business_name: '发票归档',
          description: '上传 PDF 发票',
          role: 'invoice_archive',
          key_template: '',
          effective_key_template: '',
          topic: '',
          effective_topic: '',
          payload_model: '',
          payload_fields: [],
          url_pattern: '',
          effective_url_pattern: '',
          base_url_env: '',
          enclosing_symbol: 'upload_invoice',
          code_snippet: 'await s3.put_object(Bucket="invoices", Key=key, Body=pdf_bytes)',
          snippet_start_line: 33,
          mock_binding: null,
        },
      ],
    };

    useInputStore.getState().setPendingInputText('existing-composer-text');
    mount(<DataBackendPane />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-nav-item="component:email"]')),
    );

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="component:email"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-component-explorer-view="email"]')),
    );

    expect(container?.querySelector('[data-component-egress-badge="true"]')?.textContent).toContain(
      'Egress: 警告',
    );
    expect(container?.textContent).toContain('MAIL_SMTP_HOST');
    expect(container?.textContent).toContain('MAIL_SMTP_PORT');
    expect(container?.textContent).toContain('accept_250');

    await act(async () => {
      container
        ?.querySelector('[data-component-attach-chat="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(useInputStore.getState().pendingInputText).toBe('existing-composer-text');
    const emailDrafts = useInlineCommentDraftStore
      .getState()
      .getDrafts({ directory: cartDir, sessionKey: 'draft' });
    expect(emailDrafts).toHaveLength(1);
    expect(emailDrafts[0]?.fileLabel).toContain('邮件 (SMTP)');
    expect(emailDrafts[0]?.code).toContain('smtp_host_env: MAIL_SMTP_HOST');

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="component:storage"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-component-explorer-view="storage"]')),
    );

    expect(container?.querySelector('[data-template-param="{year}"]')?.textContent).toBe('{year}');
    expect(container?.querySelector('[data-template-param="{order_id}"]')?.textContent).toBe(
      '{order_id}',
    );
    expect(container?.querySelector('[data-component-egress-badge="true"]')).toBeNull();
  });

  test('OpenApiDocView and DatabaseGridAndErdView attach endpoint/field and table/column InlineCommentDrafts without mutating pendingInputText', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    useInputStore.getState().setPendingInputText('keep-my-draft-text');

    mount(<DataBackendPane initialSection="openapi" />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-openapi-endpoint="POST /api/v1/coupons/apply"]')),
    );

    // Select POST /api/v1/coupons/apply which has requestBody (code, order_id) and response (discount_cents)
    await act(async () => {
      container
        ?.querySelector('[data-openapi-endpoint="POST /api/v1/coupons/apply"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-openapi-field-row="code"]')),
    );

    // 1. Endpoint-level citation in OpenApiDocView
    await act(async () => {
      container
        ?.querySelector('[data-openapi-attach-chat="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(useInputStore.getState().pendingInputText).toBe('keep-my-draft-text');
    expect(container?.querySelector('[data-openapi-pinned-hint="true"]')?.textContent).toContain(
      'POST /api/v1/coupons/apply',
    );

    // 2. Request schema field-level citation via click
    await act(async () => {
      container
        ?.querySelector('[data-openapi-field-row="code"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // 3. Response schema field-level citation via Enter key
    await act(async () => {
      container
        ?.querySelector('[data-openapi-field-row="discount_cents"]')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    const openApiDrafts = useInlineCommentDraftStore
      .getState()
      .getDrafts({ directory: cartDir, sessionKey: 'draft' });
    expect(openApiDrafts).toHaveLength(3);
    expect(openApiDrafts[0]?.fileLabel).toBe('API · POST /api/v1/coupons/apply');
    expect(openApiDrafts[0]?.code).toContain('method: POST');
    expect(openApiDrafts[0]?.code).toContain('path: /api/v1/coupons/apply');
    expect(openApiDrafts[1]?.fileLabel).toBe('API · POST /api/v1/coupons/apply · 字段 code');
    expect(openApiDrafts[1]?.code).toContain('selected_field: code');
    expect(openApiDrafts[1]?.code).toContain('field_required: true');
    expect(openApiDrafts[2]?.fileLabel).toBe(
      'API · POST /api/v1/coupons/apply · 字段 discount_cents',
    );
    expect(openApiDrafts[2]?.code).toContain('selected_field: discount_cents');
    expect(useInputStore.getState().pendingInputText).toBe('keep-my-draft-text');

    // Switch to Database tab
    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="database"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-table-column-attach="coupon_id"]')),
    );

    // 4. Table-level citation in DatabaseGridAndErdView
    await act(async () => {
      container
        ?.querySelector('[data-table-attach-chat="true"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelector('[data-table-pinned-hint="true"]')?.textContent).toContain(
      '数据表 · orders',
    );

    // 5. Column-level citation in DatabaseGridAndErdView
    await act(async () => {
      container
        ?.querySelector('[data-table-column-attach="coupon_id"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const allDrafts = useInlineCommentDraftStore
      .getState()
      .getDrafts({ directory: cartDir, sessionKey: 'draft' });
    expect(allDrafts).toHaveLength(5);
    expect(allDrafts[3]?.fileLabel).toBe('数据表 · orders');
    expect(allDrafts[3]?.code).toContain('table: orders');
    expect(allDrafts[4]?.fileLabel).toBe('数据表 · orders.coupon_id');
    expect(allDrafts[4]?.code).toContain('column: coupon_id');
    expect(allDrafts[4]?.code).toContain('foreign_key: coupons.id');
    expect(useInputStore.getState().pendingInputText).toBe('keep-my-draft-text');

    await act(async () => {
      container?.querySelector('[data-table-column-attach="status"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const statusColumn = useInlineCommentDraftStore.getState()
      .getDrafts({ directory: cartDir, sessionKey: 'draft' }).at(-1);
    expect(statusColumn?.code).toContain('column: status');
    expect(statusColumn?.code).not.toContain('foreign_key:');

    // Switching table clears the pinned hint
    const tableSelect = container?.querySelector(
      '[data-db-table-select="true"]',
    ) as HTMLSelectElement | null;
    expect(tableSelect).not.toBeNull();
    await act(async () => {
      if (tableSelect) {
        tableSelect.value = 'coupons';
        tableSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(container?.querySelector('[data-table-pinned-hint="true"]')).toBeNull();
  });

  test('ComponentKindExplorerView shows sandbox-disabled badge and binding status when sandbox_enabled is false', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.componentsPayloadByDir[cartDir] = {
      schema_version: '1',
      source_digest: 'd'.repeat(64),
      egress_guard: 'off',
      sandbox_enabled: false,
      counts: { http: 1, email: 0, mq: 0, redis: 0, storage: 0 },
      items: [
        {
          id: 'outbound:http:payment_charge',
          kind: 'http',
          operation: 'post',
          direction: 'outbound',
          target: 'https://api.stripe.com/v1/charges',
          source_file: 'backend/app/services/payment.py',
          line: 42,
          explicit: true,
          business_name: '扣款接口',
          description: '调用支付网关扣款',
          role: 'payment_gateway',
          key_template: '',
          effective_key_template: '',
          topic: '',
          effective_topic: '',
          payload_model: '',
          payload_fields: [],
          url_pattern: 'https://api.stripe.com/v1/charges',
          effective_url_pattern: 'https://api.stripe.com/v1/charges',
          base_url_env: 'PAYMENT_BASE_URL',
          enclosing_symbol: 'charge_order',
          code_snippet: 'return await client.post("/v1/charges")',
          snippet_start_line: 42,
          mock_binding: {
            binding_key: 'payment_charge',
            def_ref: 'outbound:http:payment_charge',
            enabled: true,
            method: 'POST',
            url_pattern: 'https://api.stripe.com/v1/charges',
            base_url_env: 'PAYMENT_BASE_URL',
            smtp_host_env: '',
            smtp_port_env: '',
            default_status: 200,
            default_behavior: 'status_200',
            latency_ms: 10,
            default_response: {},
            response_fields: [],
          },
        },
      ],
    };

    mount(<DataBackendPane />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-nav-item="component:http"]')),
    );

    await act(async () => {
      container
        ?.querySelector('[data-data-backend-nav-item="component:http"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-component-explorer-view="http"]')),
    );

    expect(
      container?.querySelector('[data-component-sandbox-disabled-badge="true"]')?.textContent,
    ).toBe('沙盒已关闭');
    expect(container?.querySelector('[data-component-mock-status="true"]')?.textContent).toBe(
      '全局沙盒已关闭',
    );
    expect(container?.textContent).not.toContain('Mock 已启用');
  });

  test('keeps kb, env, and settings nav items visible in hosted studio mode', async () => {
    dom.happyDOM.setURL(
      'https://12345678-1234-1234-1234-1234567890ab-studio.demoso.example.com/',
    );
    mockState.emptyPreviewTargets = true;
    try {
      mount(<DataBackendPane initialSection="settings" />);
      await waitForCondition(() => Boolean(container?.querySelector('[data-app-settings-view="true"]')));

      const navIds = Array.from(container?.querySelectorAll('[data-data-backend-nav-item]') ?? []).map(
        (el) => el.getAttribute('data-data-backend-nav-item'),
      );
      expect(navIds).toEqual([
        'overview',
        'users',
        'permissions',
        'database',
        'openapi',
        'identities',
        'baselines',
        'mock',
        'errors',
        'logs',
        'requests',
        'kb',
        'env',
        'settings',
      ]);
      expect(container?.querySelector('[data-data-backend-nav-item="kb"]') !== null).toBe(true);
      expect(container?.querySelector('[data-data-backend-nav-item="env"]') !== null).toBe(true);
      expect(container?.querySelector('[data-data-backend-nav-item="settings"]') !== null).toBe(true);

      await act(async () => {
        container?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="openapi"]')?.click();
      });
      await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-endpoint]')));
      const tryToggle = container?.querySelector('[data-openapi-try-toggle="true"]');
      if (tryToggle instanceof HTMLButtonElement) {
        await act(async () => {
          tryToggle.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });
      }
      await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-base="true"]')));
      expect(
        container?.querySelector('[data-data-backend-nav-item="settings"]')?.textContent?.trim(),
      ).toBe('App settings');
    } finally {
      dom.happyDOM.setURL('https://local.test/');
    }
  });

  test('DatabaseGridAndErdView read-only mode hides mutations, uses shared Select for 50/100/200, resets offset on selectedTableOverride, and shows dbStatus engine', async () => {
    mockState.totalOrderCount = 120;
    const pressElement = async (target: Element | null | undefined) => {
      if (!target) throw new Error('Expected element to press');
      for (const type of [
        'pointerover',
        'pointerenter',
        'pointermove',
        'mousemove',
        'pointerdown',
        'mousedown',
        'pointerup',
        'mouseup',
        'click',
      ]) {
        const init = { bubbles: true, cancelable: true, button: 0 };
        await act(async () => {
          target.dispatchEvent(
            type.startsWith('pointer')
              ? new PointerEvent(type, { ...init, pointerType: 'mouse' })
              : new MouseEvent(type, init),
          );
        });
      }
    };

    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const selectedChanges: Array<string | null> = [];
    const renderGrid = (props: {
      readOnly?: boolean;
      selectedTableOverride?: string | null;
      dbStatus?: {
        schema_version: '1';
        configured: boolean;
        reachable: boolean;
        engine: 'postgresql' | 'mysql' | 'sqlite' | 'unconfigured' | 'unsupported';
        read_only_override: boolean;
        code: string | null;
        error: string | null;
      };
    }) =>
      mount(
        React.createElement(DatabaseGridAndErdView, {
          targetDirectory: cartDir,
          sliceId: 'cart-coupon',
          readOnly: props.readOnly,
          selectedTableOverride: props.selectedTableOverride,
          onSelectTableChange: (next: string | null) => selectedChanges.push(next),
          dbStatus: props.dbStatus,
        }),
      );

    renderGrid({
      selectedTableOverride: 'orders',
      dbStatus: {
        schema_version: '1',
        configured: true,
        reachable: true,
        engine: 'postgresql',
        read_only_override: false,
        code: null,
        error: null,
      },
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-db-cell="1:status"]')));

    expect(useAppStudioDiagnosticsStore.getState().studioHealthStatus).toBe('idle');
    expect(container?.querySelector('[data-db-reset-seed0="true"]') === null).toBe(true);
    expect(container?.querySelector('[data-db-baseline-select="true"]') === null).toBe(true);
    expect(container?.querySelector('[data-db-engine-badge="postgresql"]')?.textContent).toContain('PostgreSQL');
    expect(container?.textContent).not.toContain('Double-click a cell to edit');

    await act(async () => {
      container
        ?.querySelector('[data-db-cell="1:status"]')
        ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(container?.querySelector('[data-db-cell-input="1:status"]') === null).toBe(true);

    const pageSizeTrigger = container?.querySelector<HTMLButtonElement>(
      '[data-db-page-size-select="true"][data-slot="select-trigger"]',
    );
    expect(pageSizeTrigger !== null).toBe(true);
    expect(pageSizeTrigger?.textContent).toContain('50');
    expect(container?.querySelector('select[data-db-page-size-select="true"]') === null).toBe(true);

    await pressElement(pageSizeTrigger);
    await waitForCondition(() => Boolean(document.querySelector('[data-slot="select-item"]')));
    const optionValues = Array.from(document.querySelectorAll('[data-slot="select-item"]')).map(
      (item) => item.textContent?.trim() ?? '',
    );
    expect(optionValues.some((label) => label.includes('50'))).toBe(true);
    expect(optionValues.some((label) => label.includes('100'))).toBe(true);
    expect(optionValues.some((label) => label.includes('200'))).toBe(true);

    const opt100 = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find((item) =>
      item.textContent?.includes('100'),
    );
    await pressElement(opt100);
    await waitForCondition(() => mockState.rowCalls.some((call) => call.table === 'orders' && call.limit === 100));

    const opt200Trigger = container?.querySelector<HTMLButtonElement>(
      '[data-db-page-size-select="true"][data-slot="select-trigger"]',
    );
    await pressElement(opt200Trigger);
    await waitForCondition(() => Boolean(document.querySelector('[data-slot="select-item"]')));
    const opt200 = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find((item) =>
      item.textContent?.includes('200'),
    );
    await pressElement(opt200);
    await waitForCondition(() => mockState.rowCalls.some((call) => call.table === 'orders' && call.limit === 200));

    await pressElement(
      container?.querySelector<HTMLButtonElement>(
        '[data-db-page-size-select="true"][data-slot="select-trigger"]',
      ),
    );
    await waitForCondition(() => Boolean(document.querySelector('[data-slot="select-item"]')));
    const opt50 = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find((item) =>
      item.textContent?.includes('50'),
    );
    await pressElement(opt50);
    await waitForCondition(() => mockState.rowCalls.at(-1)?.limit === 50);

    const nextPageBtn = Array.from(container?.querySelectorAll('button') ?? []).find((btn) =>
      btn.textContent?.includes('Next'),
    );
    await act(async () => {
      nextPageBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => mockState.rowCalls.some((call) => call.table === 'orders' && call.offset === 50));

    renderGrid({
      selectedTableOverride: 'coupons',
      dbStatus: {
        schema_version: '1',
        configured: true,
        reachable: true,
        engine: 'unsupported',
        read_only_override: false,
        code: 'unsupported_engine',
        error: null,
      },
    });
    await waitForCondition(() => mockState.rowCalls.some((call) => call.table === 'coupons' && call.offset === 0));
    expect(container?.querySelector('[data-db-engine-badge="unsupported"]')?.textContent).toContain(
      'Unsupported database',
    );
    expect(container?.querySelector('[data-db-status-notice="true"]')?.textContent).toContain(
      'Unsupported database',
    );

    renderGrid({
      selectedTableOverride: 'orders',
      readOnly: false,
      dbStatus: {
        schema_version: '1',
        configured: true,
        reachable: true,
        engine: 'postgresql',
        read_only_override: true,
        code: null,
        error: null,
      },
    });
    await waitForCondition(() => mockState.rowCalls.at(-1)?.table === 'orders');
    expect(mockState.rowCalls.at(-1)?.offset).toBe(0);
    expect(container?.querySelector('[data-db-reset-seed0="true"]') === null).toBe(true);
    expect(container?.querySelector('[data-db-baseline-select="true"]') === null).toBe(true);
    expect(selectedChanges).toEqual([]);
  });

  test('DataBaselinesView renders table_names, guarantees checks, forbidden_checks, and enforces read-only mode and empty state', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.baselinesOverride = {
      schema_version: '1',
      catalog_path: '.fda/baselines/catalog.json',
      database_configured: true,
      baselines: [
        {
          module: 'orders',
          baseline_id: 'coupon_ready',
          version: '2',
          profile_path: '.fda/baselines/orders/coupon_ready/2/profile.json',
          profile_sha256: 'c'.repeat(64),
          dump_path: '.fda/baselines/orders/coupon_ready/2/dump.sql',
          dump_sha256: 'd'.repeat(64),
          dump_size_bytes: 512,
          integrity_ok: true,
          integrity_error: null,
          application_id: 'api',
          schema_id: 'alembic_head',
          table_names: ['orders', 'coupons'],
          guarantees: [
            {
              name: 'active_coupon',
              description: 'Active SAVE20 coupon exists',
              auth_login_path: '/api/v1/login',
              checks: [
                { table: 'coupons', column: 'code', value: 'SAVE20', expect: 'present' },
              ],
            },
          ],
          forbidden_checks: [
            { table: 'users', column: 'email', value: 'banned@example.com', expect: 'absent' },
          ],
        },
      ],
    };

    mount(
      React.createElement(DataBaselinesView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
        readOnly: true,
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-baseline-entry="orders/coupon_ready@2"]')));

    expect(container?.querySelector('[data-baselines-init-section="true"]') === null).toBe(true);
    expect(container?.querySelector('[data-baseline-restore="orders/coupon_ready@2"]') === null).toBe(true);
    expect(container?.querySelector('[data-baselines-catalog-note="true"]')?.textContent).toContain(
      'does not mean the current database has been reset',
    );
    expect(
      container?.querySelector('[data-baseline-stored-badge="orders/coupon_ready@2"]')?.textContent,
    ).toContain('Stored snapshot');

    const tablesEl = container?.querySelector('[data-baseline-tables="orders/coupon_ready@2"]');
    expect(tablesEl?.textContent).toContain('orders');
    expect(tablesEl?.textContent).toContain('coupons');

    const checksEl = container?.querySelector(
      '[data-baseline-guarantee-checks="orders/coupon_ready@2:active_coupon"]',
    );
    expect(checksEl?.textContent).toContain('coupons.code = SAVE20');
    expect(checksEl?.textContent).toContain('Must exist');

    const forbiddenEl = container?.querySelector('[data-baseline-forbidden-checks="orders/coupon_ready@2"]');
    expect(forbiddenEl?.textContent).toContain('users.email = banned@example.com');
    expect(forbiddenEl?.textContent).toContain('Must be absent');

    mockState.baselinesOverride = {
      schema_version: '1',
      catalog_path: '.fda/baselines/catalog.json',
      database_configured: true,
      baselines: [],
    };
    mount(
      React.createElement(DataBaselinesView, {
        targetDirectory: '/workspace/.worktrees/shop-app/billing-ws',
        sliceId: 'billing-ws',
        readOnly: true,
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-baselines-empty="true"]')));
    const emptyText = container?.querySelector('[data-baselines-empty="true"]')?.textContent ?? '';
    expect(emptyText).toContain('read-only');
    expect(emptyText).not.toContain('下方');
  });

  test('DataBaselinesView shows stale-data error banner with Retry when refresh fails after catalog loaded', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.baselinesOverride = {
      schema_version: '1',
      catalog_path: '.fda/baselines/catalog.json',
      database_configured: true,
      baselines: [
        {
          module: 'base',
          baseline_id: 'seed0',
          version: '1',
          profile_path: '.fda/baselines/base/seed0/profile.json',
          profile_sha256: 'aaa',
          dump_path: '.fda/baselines/base/seed0/dump.sql',
          dump_sha256: 'bbb',
          dump_size_bytes: 128,
          integrity_ok: true,
          integrity_error: null,
          application_id: 'shop',
          schema_id: 'v1',
          table_names: ['orders'],
          guarantees: [],
          forbidden_checks: [],
        },
      ],
    };

    mount(
      React.createElement(DataBaselinesView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
        readOnly: true,
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-baseline-entry="base/seed0@1"]')));
    expect(container?.querySelector('[data-baselines-refresh-error="true"]') === null).toBe(true);

    mockState.baselinesStatusOverride = () =>
      Response.json({ error: 'catalog refresh failed' }, { status: 500 });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Refresh baselines catalog"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-baselines-refresh-error="true"]')));
    expect(container?.querySelector('[data-baseline-entry="base/seed0@1"]') !== null).toBe(true);
    const alert = container?.querySelector('[data-baselines-refresh-error="true"]');
    expect(alert?.getAttribute('role')).toBe('alert');
    expect(alert?.textContent).toContain('catalog refresh failed');

    mockState.baselinesStatusOverride = null;
    await act(async () => {
      alert?.querySelector('button')?.click();
    });
    await waitForCondition(() => container?.querySelector('[data-baselines-refresh-error="true"]') === null);
    expect(container?.querySelector('[data-baseline-entry="base/seed0@1"]') !== null).toBe(true);
  });

  test('permissions matrix loads preview actors directly, queues pendingPreviewActorId to preview, opens code drawer without line suffix, and keeps single-row toolbar', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [
          {
            actor_id: 'demo_user',
            label: 'Demo Member',
            role: 'user',
            available: true,
            authenticated: true,
          },
          {
            actor_id: 'demo_admin',
            label: 'Demo Admin',
            role: 'superuser_account',
            available: true,
            authenticated: true,
          },
        ],
        selected_actor_id: 'demo_user',
        authenticated: true,
        access_token: 'tok-user',
        token_type: 'bearer',
        headers: { Authorization: 'Bearer tok-user' },
        storage_state: {},
      });

    mount(
      React.createElement(PermissionsMatrixView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-permission-route="GET /api/v1/orders"]')),
    );
    await waitForCondition(() =>
      Boolean(useAppStudioStageStore.getState().previewAuthByDir[cartDir]?.actors?.length),
    );

    expect(mockState.previewAuthCalls.length > 0).toBe(true);
    const toolbar = container?.querySelector('[data-permissions-toolbar="true"]');
    expect(toolbar !== null).toBe(true);
    expect(toolbar?.className.includes('flex-nowrap')).toBe(true);
    expect(toolbar?.className.includes('flex-wrap')).toBe(false);

    const searchInput = container?.querySelector<HTMLInputElement>('[data-permissions-search="true"]');
    expect(searchInput?.className.includes('h-7')).toBe(true);
    expect(searchInput?.className.includes('pe-2.5')).toBe(true);

    const auditorHeader = container?.querySelector('[data-permission-role-header="auditor"]');
    expect(auditorHeader instanceof HTMLButtonElement).toBe(false);
    expect(auditorHeader?.getAttribute('aria-disabled')).toBe('true');

    const sourceBtn = container?.querySelector<HTMLButtonElement>(
      '[data-permission-source="backend/app/routes/orders.py:42"]',
    );
    expect(sourceBtn !== null).toBe(true);
    await act(async () => {
      sourceBtn?.click();
    });
    expect(useAppStudioStageStore.getState().codeDrawerOpen).toBe(true);
    expect(useAppStudioStageStore.getState().codeDrawerMode).toBe('file');
    expect(useAppStudioStageStore.getState().codeDrawerFilePath).toBe('backend/app/routes/orders.py');
    expect(useAppStudioStageStore.getState().codeDrawerTargetDirectory).toBe(cartDir);

    const superuserHeader = container?.querySelector<HTMLButtonElement>(
      '[data-permission-role-header="superuser"]',
    );
    expect(superuserHeader instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      superuserHeader?.click();
    });
    const choice = useAppStudioStageStore.getState().diagramRoleByWorkspace[cartPreviewKey()];
    expect(choice?.roleId).toBe('superuser');
    expect(choice?.pendingPreviewActorId).toBe('demo_admin');
    expect(Boolean(choice?.pendingPreviewActorId?.trim())).toBe(true);
    expect(useAppStudioStore.getState().activeStageTab).toBe('preview');
  });

  test('permissions matrix keeps load failure distinct from empty routes', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.authorizationOverride = () =>
      Response.json({ error: 'auth matrix boom' }, { status: 500 });

    mount(
      React.createElement(PermissionsMatrixView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-permissions-matrix-view="true"] [role="alert"]')),
    );
    expect(container?.textContent).not.toContain('No authorization routes');
  });

  test('app users fetches via proxy-read with minted admin Authorization, paginates with aria-labels, handles 404 hide signal, and blocks without admin identity', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    useAppStudioStageStore.setState({ selectedActorIdByDir: { [cartDir]: 'demo_user' } });

    mockState.previewAuthOverride = (req) => {
      if (req.actor_id === 'demo_admin') {
        return Response.json({
          schema_version: '1',
          preview_port: 5173,
          actors: [
            { actor_id: 'demo_user', label: 'Member', role: 'user', available: true, authenticated: true },
            { actor_id: 'demo_admin', label: 'Site Admin', role: 'superuser', available: true, authenticated: true },
          ],
          selected_actor_id: 'demo_admin',
          authenticated: true,
          access_token: 'tok-admin-secret',
          token_type: 'bearer',
          headers: { Authorization: 'Bearer tok-admin-secret' },
          storage_state: {},
        });
      }
      return Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [
          { actor_id: 'demo_user', label: 'Member', role: 'user', available: true, authenticated: true },
          { actor_id: 'demo_admin', label: 'Site Admin', role: 'superuser', available: true, authenticated: true },
        ],
        selected_actor_id: 'demo_user',
        authenticated: true,
        access_token: 'tok-user-only',
        token_type: 'bearer',
        headers: { Authorization: 'Bearer tok-user-only' },
        storage_state: {},
      });
    };

    mockState.proxyReadOverride = (body) => {
      if (body.path.includes('skip=20')) {
        return Response.json({
          status: 200,
          ok: true,
          durationMs: 4,
          contentType: 'application/json',
          bodyText: JSON.stringify({
            items: [{ id: 21, email: 'page2@example.com', name: 'Page Two', role: 'user', is_active: true }],
            total: 21,
            limit: 20,
            offset: 20,
          }),
          redirected: false,
          redirectLocation: null,
        });
      }
      return Response.json({
        status: 200,
        ok: true,
        durationMs: 4,
        contentType: 'application/json',
        bodyText: JSON.stringify({
          items: [{ id: 1, email: 'alice@example.com', name: 'Alice', role: 'admin', is_active: true, is_superuser: true }],
          total: 21,
          limit: 20,
          offset: 0,
        }),
        redirected: false,
        redirectLocation: null,
      });
    };

    const notFoundCalls: number[] = [];
    const UsersNavHarness = (props: { dir: string; slice: string }) => {
      const [usersVisible, setUsersVisible] = React.useState(true);
      return React.createElement(
        'div',
        null,
        usersVisible
          ? React.createElement('button', { type: 'button', 'data-data-backend-nav-item': 'users' }, 'App users')
          : null,
        React.createElement(AppUsersView, {
          targetDirectory: props.dir,
          sliceId: props.slice,
          onNotFound: () => {
            notFoundCalls.push(1);
            setUsersVisible(false);
          },
        }),
      );
    };

    mount(React.createElement(UsersNavHarness, { dir: cartDir, slice: 'cart-coupon' }));
    await waitForCondition(() => Boolean(container?.textContent?.includes('alice@example.com')));

    expect(mockState.rowCalls).toHaveLength(0);
    expect(mockState.tryItCalls).toHaveLength(0);
    expect(mockState.proxyReadCalls[0]?.path).toContain('/api/v1/users/');
    expect(mockState.proxyReadCalls[0]?.path).toContain('skip=0');
    expect(mockState.proxyReadCalls[0]?.path).toContain('limit=20');
    expect(mockState.proxyReadCalls[0]?.path).not.toContain('offset=');
    expect(mockState.proxyReadCalls[0]?.appAuthorization).toBe('Bearer tok-admin-secret');
    expect(useAppStudioStageStore.getState().selectedActorIdByDir[cartDir]).toBe('demo_user');

    const banner = container?.querySelector('[data-app-users-admin-banner="true"]');
    expect(banner !== null).toBe(true);
    expect(banner?.textContent).toContain('Site Admin');

    const toolbar = container?.querySelector('[data-app-users-toolbar="true"]');
    expect(toolbar?.className.includes('flex-nowrap')).toBe(true);
    expect(toolbar?.className.includes('flex-wrap')).toBe(false);

    const prevBtn = container?.querySelector<HTMLButtonElement>('button[aria-label="Previous page of users"]');
    const nextBtn = container?.querySelector<HTMLButtonElement>('button[aria-label="Next page of users"]');
    expect(prevBtn !== null).toBe(true);
    expect(nextBtn !== null).toBe(true);
    expect(prevBtn?.className.includes('size-7')).toBe(false);
    expect(nextBtn?.className.includes('size-7')).toBe(false);
    expect(prevBtn?.disabled).toBe(true);
    expect(nextBtn?.disabled).toBe(false);

    await act(async () => {
      nextBtn?.click();
    });
    await waitForCondition(() => Boolean(container?.textContent?.includes('page2@example.com')));
    expect(mockState.proxyReadCalls.some((call) => call.path.includes('skip=20') && call.path.includes('limit=20'))).toBe(true);
    expect(mockState.proxyReadCalls.every((call) => !call.path.includes('offset='))).toBe(true);

    mockState.proxyReadOverride = () =>
      Response.json({
        status: 404,
        ok: false,
        durationMs: 2,
        contentType: 'application/json',
        bodyText: '{"detail":"Not Found"}',
        redirected: false,
        redirectLocation: null,
      });

    mount(React.createElement(UsersNavHarness, { dir: '/workspace/.worktrees/shop-app/missing-users', slice: 'missing-users' }));
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-users-not-found="true"]')));
    expect(notFoundCalls.length).toBe(1);
    expect(container?.querySelector('[data-data-backend-nav-item="users"]') === null).toBe(true);

    mockState.proxyReadCalls = [];
    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [
          { actor_id: 'demo_user', label: 'Member', role: 'user', available: true, authenticated: true },
        ],
        selected_actor_id: 'demo_user',
        authenticated: true,
        access_token: 'tok-user',
        token_type: 'bearer',
        headers: { Authorization: 'Bearer tok-user' },
        storage_state: {},
      });

    mount(
      React.createElement(AppUsersView, {
        targetDirectory: '/workspace/.worktrees/shop-app/no-admin',
        sliceId: 'no-admin',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-users-blocked="true"]')));
    expect(mockState.proxyReadCalls).toHaveLength(0);
  });

  test('test identities groups under Test environment, distinguishes load failure from empty config, and switches to preview', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [
          {
            actor_id: 'demo_user',
            label: 'Demo Member',
            role: 'user',
            email_env: 'DEMO_USER_EMAIL',
            password_env: 'DEMO_USER_PASSWORD',
            login_path: '/api/v1/login',
            available: true,
            authenticated: true,
          },
          {
            actor_id: 'guest',
            label: 'Guest',
            role: 'anonymous',
            available: true,
            authenticated: false,
          },
          {
            actor_id: 'disabled_admin',
            label: 'Unavailable Admin',
            role: 'superuser',
            available: false,
            authenticated: true,
          },
        ],
        selected_actor_id: 'guest',
        authenticated: false,
        access_token: null,
        token_type: 'bearer',
        headers: {},
        storage_state: {},
      });

    mount(
      <HostedDesktop.Provider value>
        <TestIdentitiesView targetDirectory={cartDir} sliceId="cart-coupon" />
      </HostedDesktop.Provider>,
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-identity-row="demo_user"]')));

    const toolbar = container?.querySelector('[data-identities-toolbar="true"]');
    expect(toolbar?.className.includes('flex-nowrap')).toBe(true);
    expect(toolbar?.className.includes('flex-wrap')).toBe(false);

    expect(container?.querySelector('.ds-identity-help')?.textContent).toContain('App users');
    const group = container?.querySelector('[data-identities-group="test-env"]');
    expect(group !== null).toBe(true);
    expect(group?.textContent).toContain('Test environment');
    expect(group?.textContent).toContain('Demo Member');
    expect(group?.textContent).toContain('Guest');
    expect(group?.textContent).toContain('Unavailable Admin');

    const userRow = container?.querySelector('[data-identity-row="demo_user"]');
    const envCodes = Array.from(userRow?.querySelectorAll('p code[dir="ltr"]') ?? []).map((el) =>
      el.textContent?.trim(),
    );
    expect(envCodes).toEqual(['DEMO_USER_EMAIL', 'DEMO_USER_PASSWORD']);
    const loginPathSpan = userRow?.querySelector('[data-identity-login-path="demo_user"]');
    expect(loginPathSpan?.textContent).toBe('Login path: /api/v1/login');
    expect(loginPathSpan?.getAttribute('dir') === null).toBe(true);
    expect(loginPathSpan?.className.includes('font-mono')).toBe(false);
    expect(loginPathSpan?.parentElement?.getAttribute('dir') === null).toBe(true);
    expect(loginPathSpan?.parentElement?.className.includes('font-mono')).toBe(false);

    const unavailableSwitch = container?.querySelector<HTMLButtonElement>(
      '[data-identity-switch="disabled_admin"]',
    );
    expect(unavailableSwitch?.disabled).toBe(true);

    const userSwitch = container?.querySelector<HTMLButtonElement>(
      '[data-identity-switch="demo_user"]',
    );
    await act(async () => {
      userSwitch?.click();
    });
    const choice = useAppStudioStageStore.getState().diagramRoleByWorkspace[cartPreviewKey()];
    expect(choice?.roleId).toBe('user');
    expect(choice?.pendingPreviewActorId).toBe('demo_user');
    expect(useAppStudioStore.getState().activeStageTab).toBe('preview');

    mockState.previewAuthOverride = () =>
      Response.json({ error: 'preview auth offline' }, { status: 500 });
    mount(
      React.createElement(TestIdentitiesView, {
        targetDirectory: '/workspace/.worktrees/shop-app/auth-err',
        sliceId: 'auth-err',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-identities-error="true"]')));
    expect(container?.querySelector('[data-identities-empty="true"]') === null).toBe(true);
    expect(container?.textContent).toContain('preview auth offline');

    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [],
        selected_actor_id: null,
        authenticated: false,
        access_token: null,
        token_type: 'bearer',
        headers: {},
        storage_state: {},
      });
    mount(
      React.createElement(TestIdentitiesView, {
        targetDirectory: '/workspace/.worktrees/shop-app/auth-empty',
        sliceId: 'auth-empty',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-identities-empty="true"]')));
    expect(container?.querySelector('[data-identities-error="true"]') === null).toBe(true);
  });

  test('runtime diagnostics FrontendErrorsView filters by time window, kind chips, and route keyword, and normalizes source path', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const scopeKey = `${cartDir}::cart-coupon`;
    const now = Date.now();
    const diag = useAppStudioDiagnosticsStore.getState();
    diag.recordRuntimeError(scopeKey, {
      kind: 'error',
      message: 'Cannot read orders',
      filename: 'http://127.0.0.1:5173/__app_preview/ws1/frontend/src/Orders.tsx?t=1',
      lineno: 42,
      colno: 7,
      route: '/orders',
      previewPath: '/orders',
      occurredAt: now - 2 * 60_000,
    });
    diag.recordRuntimeError(scopeKey, {
      kind: 'unhandledrejection',
      message: 'Cart promise rejected',
      route: '/cart',
      previewPath: '/cart',
      occurredAt: now - 10 * 60_000,
    });
    diag.recordRuntimeError(scopeKey, {
      kind: 'http-error',
      message: 'GET /api/v1/orders failed',
      status: 500,
      route: '/orders',
      previewPath: '/orders',
      occurredAt: now - 30 * 60_000,
    });
    diag.recordRuntimeError(scopeKey, {
      kind: 'compile-error',
      message: 'Checkout syntax error',
      route: '/checkout',
      previewPath: '/checkout',
      occurredAt: now - 2 * 60 * 60_000,
    });
    diag.recordRuntimeError('/workspace/.worktrees/shop-app/other::other', {
      kind: 'error',
      message: 'Unrelated workspace error',
      route: '/orders',
      previewPath: '/orders',
      occurredAt: now - 60_000,
    });

    const pressElement = async (target: Element | null | undefined) => {
      if (!target) throw new Error('Expected element to press');
      for (const type of [
        'pointerover',
        'pointerenter',
        'pointermove',
        'mousemove',
        'pointerdown',
        'mousedown',
        'pointerup',
        'mouseup',
        'click',
      ]) {
        const init = { bubbles: true, cancelable: true, button: 0 };
        await act(async () => {
          target.dispatchEvent(
            type.startsWith('pointer')
              ? new PointerEvent(type, { ...init, pointerType: 'mouse' })
              : new MouseEvent(type, init),
          );
        });
      }
    };

    mount(
      React.createElement(FrontendErrorsView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-frontend-errors-view="true"]')));

    const toolbar = container?.querySelector('[data-errors-toolbar="true"]');
    expect(toolbar?.className.includes('flex-nowrap')).toBe(true);
    expect(toolbar?.className.includes('flex-wrap')).toBe(false);

    const routeInput = container?.querySelector<HTMLInputElement>('[data-errors-route-search="true"]');
    expect(routeInput?.className.includes('h-7')).toBe(true);
    expect(routeInput?.className.includes('pe-2.5')).toBe(true);

    expect(container?.querySelectorAll('[data-error-row]').length).toBe(4);
    expect(container?.textContent).not.toContain('Unrelated workspace error');
    expect(container?.querySelector('[data-errors-kind-chip="error"]')?.textContent).toContain('JavaScript error');
    expect(container?.querySelector('[data-errors-kind-chip="unhandledrejection"]')?.textContent).toContain('Unhandled rejection');
    expect(container?.querySelector('[data-errors-kind-chip="http-error"]')?.textContent).toContain('HTTP server error');
    expect(container?.querySelector('[data-errors-kind-chip="compile-error"]')?.textContent).toContain('Build error');

    const pickTimeWindow = async (label: string) => {
      const trigger = container?.querySelector<HTMLButtonElement>('[data-errors-time-filter="true"]');
      await pressElement(trigger);
      await waitForCondition(() => Boolean(document.querySelector('[data-slot="select-item"]')));
      const opt = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find((el) =>
        el.textContent?.includes(label),
      );
      await pressElement(opt);
    };

    await pickTimeWindow('Last 5 minutes');
    expect(container?.querySelectorAll('[data-error-row]').length).toBe(1);
    expect(container?.textContent).toContain('Cannot read orders');

    await pickTimeWindow('Last 15 minutes');
    expect(container?.querySelectorAll('[data-error-row]').length).toBe(2);

    await pickTimeWindow('Last hour');
    expect(container?.querySelectorAll('[data-error-row]').length).toBe(3);

    await pickTimeWindow('All time');
    expect(container?.querySelectorAll('[data-error-row]').length).toBe(4);

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-errors-kind-chip="http-error"]')?.click();
    });
    expect(container?.querySelectorAll('[data-error-row]').length).toBe(1);
    expect(container?.textContent).toContain('GET /api/v1/orders failed');

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-errors-kind-chip="all"]')?.click();
    });
    expect(container?.querySelectorAll('[data-error-row]').length).toBe(4);

    if (!routeInput) throw new Error('Missing route search input');
    setInputValue(routeInput, 'orders');
    expect(container?.querySelectorAll('[data-error-row]').length).toBe(2);

    const sourceLink = container?.querySelector<HTMLButtonElement>('[data-error-source="frontend/src/Orders.tsx"]');
    expect(sourceLink !== null).toBe(true);
    await act(async () => {
      sourceLink?.click();
    });
    expect(useAppStudioStageStore.getState().codeDrawerOpen).toBe(true);
    expect(useAppStudioStageStore.getState().codeDrawerMode).toBe('file');
    expect(useAppStudioStageStore.getState().codeDrawerFilePath).toBe('frontend/src/Orders.tsx');
    expect(useAppStudioStageStore.getState().codeDrawerTargetDirectory).toBe(cartDir);
  });

  test('runtime diagnostics BackendLogsView scopes logs, clears on switch, filters level and keyword, pauses polling, and distinguishes exists: false from error', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const pressElement = async (target: Element | null | undefined) => {
      if (!target) throw new Error('Expected element to press');
      for (const type of [
        'pointerover',
        'pointerenter',
        'pointermove',
        'mousemove',
        'pointerdown',
        'mousedown',
        'pointerup',
        'mouseup',
        'click',
      ]) {
        const init = { bubbles: true, cancelable: true, button: 0 };
        await act(async () => {
          target.dispatchEvent(
            type.startsWith('pointer')
              ? new PointerEvent(type, { ...init, pointerType: 'mouse' })
              : new MouseEvent(type, init),
          );
        });
      }
    };

    mount(
      React.createElement(BackendLogsView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() => Boolean(container?.textContent?.includes('Server ready')));

    const toolbar = container?.querySelector('[data-logs-toolbar="true"]');
    expect(toolbar?.className.includes('flex-nowrap')).toBe(true);
    expect(toolbar?.className.includes('flex-wrap')).toBe(false);

    const searchInput = container?.querySelector<HTMLInputElement>('[data-logs-search="true"]');
    expect(searchInput?.className.includes('h-7')).toBe(true);
    expect(searchInput?.className.includes('pe-2.5')).toBe(true);

    const levelTrigger = container?.querySelector<HTMLButtonElement>('[data-logs-level-select="true"]');
    await pressElement(levelTrigger);
    await waitForCondition(() => Boolean(document.querySelector('[data-slot="select-item"]')));
    const errOption = Array.from(document.querySelectorAll('[data-slot="select-item"]')).find((el) =>
      el.textContent?.toUpperCase().includes('ERROR'),
    );
    await pressElement(errOption);
    await waitForCondition(() => mockState.backendLogsCalls.some((call) => call.level === 'error'));

    if (!searchInput) throw new Error('Missing log search input');
    setInputValue(searchInput, 'timeout');
    await waitForCondition(() => mockState.backendLogsCalls.some((call) => call.search === 'timeout'));

    const pollBtn = container?.querySelector<HTMLButtonElement>('[data-logs-poll-toggle="true"]');
    expect(pollBtn?.getAttribute('aria-pressed')).toBe('false');
    await act(async () => {
      pollBtn?.click();
    });
    expect(pollBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(pollBtn?.textContent).toContain('Resume');
    await act(async () => {
      pollBtn?.click();
    });
    expect(pollBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(pollBtn?.textContent).toContain('Pause');

    mockState.backendLogsOverride = () =>
      Response.json({ exists: false, truncated: false, totalLines: 0, entries: [] });
    mount(
      React.createElement(BackendLogsView, {
        targetDirectory: '/workspace/.worktrees/shop-app/billing-ws',
        sliceId: 'billing-ws',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-logs-missing="true"]')));
    expect(container?.textContent).not.toContain('Server ready');
    expect(container?.querySelector('[role="alert"]') === null).toBe(true);

    mockState.backendLogsOverride = () => Response.json({ error: 'log reader failed' }, { status: 500 });
    mount(
      React.createElement(BackendLogsView, {
        targetDirectory: '/workspace/.worktrees/shop-app/logs-err',
        sliceId: 'logs-err',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[role="alert"]')));
    expect(container?.querySelector('[data-logs-missing="true"]') === null).toBe(true);
    expect(container?.textContent).toContain('log reader failed');
  });

  test('runtime diagnostics RequestHistoryReplayView displays guest label, forwards auth and headers on confirmed replay, blocks redirects, and disables POST/external URLs', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const scopeKey = `${cartDir}::cart-coupon`;
    const diag = useAppStudioDiagnosticsStore.getState();
    diag.recordHttpRequest(scopeKey, {
      id: 'req-get-orders',
      method: 'GET',
      url: '/api/v1/orders?status=open',
      pathname: '/api/v1/orders',
      sameOrigin: true,
      status: 200,
      ok: true,
      durationMs: 12,
      timestamp: Date.now() - 1000,
      route: '/orders',
    });
    diag.recordHttpRequest(scopeKey, {
      id: 'req-post-orders',
      method: 'POST',
      url: '/api/v1/orders',
      pathname: '/api/v1/orders',
      sameOrigin: true,
      status: 201,
      ok: true,
      durationMs: 19,
      timestamp: Date.now() - 2000,
      route: '/orders',
    });
    diag.recordHttpRequest(scopeKey, {
      id: 'req-ext',
      method: 'GET',
      url: 'https://external.example/data',
      pathname: '/data',
      sameOrigin: false,
      status: 200,
      ok: true,
      durationMs: 30,
      timestamp: Date.now() - 3000,
      route: '/orders',
    });

    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [
          { actor_id: 'guest', label: 'guest', role: 'anonymous', available: true, authenticated: false },
        ],
        selected_actor_id: 'guest',
        authenticated: false,
        access_token: null,
        token_type: 'bearer',
        headers: {},
        storage_state: {},
      });

    mount(
      React.createElement(RequestHistoryReplayView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-requests-identity="true"]')?.textContent?.includes('Guest')),
    );

    const toolbar = container?.querySelector('[data-requests-toolbar="true"]');
    expect(toolbar?.className.includes('flex-nowrap')).toBe(true);
    expect(toolbar?.className.includes('flex-wrap')).toBe(false);

    const guestIdentityText = container?.querySelector('[data-requests-identity="true"]')?.textContent ?? '';
    expect(guestIdentityText).toContain('Guest');
    expect(guestIdentityText).not.toContain('guest');

    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-post-orders"]')?.disabled).toBe(true);
    expect(container?.querySelector('[data-request-disabled-reason="req-post-orders"]')?.textContent).toContain('POST');
    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-ext"]')?.disabled).toBe(true);
    expect(container?.querySelector('[data-request-disabled-reason="req-ext"]')?.textContent).toContain('external');

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-request-replay="req-get-orders"]')?.click();
    });
    const confirmGuest = container?.querySelector('[data-replay-confirm="req-get-orders"]')?.textContent ?? '';
    expect(confirmGuest).toContain('Guest');
    expect(confirmGuest).toContain('/api/v1/orders?status=open');
    expect(mockState.proxyReadCalls).toHaveLength(0);

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-replay-confirm-cancel="req-get-orders"]')?.click();
    });

    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [
          { actor_id: 'admin_1', label: 'Replay Admin', role: 'superuser', available: true, authenticated: true },
        ],
        selected_actor_id: 'admin_1',
        authenticated: true,
        access_token: 'tok-replay-secret',
        token_type: 'bearer',
        headers: {
          Authorization: 'Bearer tok-replay-secret',
          'X-Tenant-Id': 'tenant-alpha',
        },
        storage_state: {},
      });
    mockState.proxyReadOverride = () =>
      Response.json({
        status: 200,
        ok: true,
        durationMs: 7,
        contentType: 'application/json',
        bodyText: '{"replayed":true}',
        redirected: false,
        redirectLocation: null,
      });

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Refresh test identities"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-requests-identity="true"]')?.textContent?.includes('Replay Admin')));
    expect(container?.textContent).not.toContain('tok-replay-secret');

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-request-replay="req-get-orders"]')?.click();
    });
    const confirmAdmin = container?.querySelector('[data-replay-confirm="req-get-orders"]')?.textContent ?? '';
    expect(confirmAdmin).toContain('Replay Admin');
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-replay-confirm-send="req-get-orders"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-replay-comparison="req-get-orders"]')?.textContent?.includes('replayed')));

    expect(mockState.proxyReadCalls).toHaveLength(1);
    expect(mockState.proxyReadCalls[0]?.path).toBe('/api/v1/orders?status=open');
    expect(mockState.proxyReadCalls[0]?.appAuthorization).toBe('Bearer tok-replay-secret');
    expect(mockState.proxyReadCalls[0]?.appHeaders).toEqual({ 'X-Tenant-Id': 'tenant-alpha' });
    expect(useAppStudioDiagnosticsStore.getState().recordedRequestsByScope[scopeKey]?.length).toBe(3);

    mockState.proxyReadOverride = () =>
      Response.json({
        status: 302,
        ok: false,
        durationMs: 4,
        contentType: 'text/plain',
        bodyText: '',
        redirected: true,
        redirectLocation: 'https://evil.example/steal',
      });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-request-replay="req-get-orders"]')?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-replay-confirm-send="req-get-orders"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-replay-redirect-blocked="true"]')));
    expect(container?.querySelector('[data-replay-redirect-blocked="true"]')?.textContent).toContain('https://evil.example/steal');
  });

  test('runtime diagnostics RequestHistoryReplayView aborts in-flight replay on workspace switch', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const scopeKey = `${cartDir}::cart-coupon`;
    useAppStudioDiagnosticsStore.getState().recordHttpRequest(scopeKey, {
      id: 'req-slow',
      method: 'GET',
      url: '/api/v1/orders',
      pathname: '/api/v1/orders',
      sameOrigin: true,
      status: 200,
      ok: true,
      durationMs: 10,
      timestamp: Date.now(),
      route: '/orders',
    });

    let aborted = false;
    let resolveDeferred: ((response: Response) => void) | null = null;
    mockState.proxyReadOverride = (_body, signal) =>
      new Promise<Response>((resolve) => {
        resolveDeferred = resolve;
        signal?.addEventListener('abort', () => {
          aborted = true;
        });
      });

    mount(
      React.createElement(RequestHistoryReplayView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(
      () =>
        container?.querySelector<HTMLButtonElement>('[data-request-replay="req-slow"]')?.disabled ===
        false,
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-request-replay="req-slow"]')?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-replay-confirm-send="req-slow"]')?.click();
    });
    await waitForCondition(() => Boolean(resolveDeferred));

    mount(
      React.createElement(RequestHistoryReplayView, {
        targetDirectory: '/workspace/.worktrees/shop-app/billing-ws',
        sliceId: 'billing-ws',
      }),
    );
    await waitForCondition(() => aborted);
    await act(async () => {
      resolveDeferred?.(
        Response.json({
          status: 200,
          ok: true,
          durationMs: 5,
          contentType: 'application/json',
          bodyText: '{"leaked":true}',
          redirected: false,
          redirectLocation: null,
        }),
      );
      await Promise.resolve();
    });
    expect(container?.textContent).not.toContain('leaked');
    expect(container?.querySelector('[data-replay-comparison="req-slow"]') === null).toBe(true);
  });

  test('runtime diagnostics OpenApiDocView records sanitized HTTP summary and marks Hosted previewOrigin target as sameOrigin', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const scopeKey = `${cartDir}::cart-coupon`;
    mockState.previewOriginOverride = 'https://app-1-preview.example.com';
    useAppStudioStageStore.setState({
      previewOrigin: 'https://app-1-preview.example.com',
    });
    mockState.openApiRoute = {
      source: 'runtime',
      path: '/api/v1/orders?token=top-secret-value',
    };

    mount(
      React.createElement(OpenApiDocView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-endpoint]')));
    act(() => container?.querySelector<HTMLButtonElement>('[data-openapi-try-toggle="true"]')?.click());

    const baseInput = container?.querySelector<HTMLInputElement>('[data-openapi-try-base="true"]');
    const tokenInput = container?.querySelector<HTMLInputElement>('[data-openapi-try-token="true"]');
    const sendBtn = container?.querySelector<HTMLButtonElement>('[data-openapi-try-send="true"]');
    if (!baseInput || !tokenInput || !sendBtn) throw new Error('Missing Try-It controls');

    setInputValue(baseInput, 'https://app-1-preview.example.com');
    setInputValue(tokenInput, 'tok-try-secret');
    await act(async () => {
      sendBtn.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-response="true"]')));

    const recorded = useAppStudioDiagnosticsStore.getState().recordedRequestsByScope[scopeKey] ?? [];
    expect(recorded.length).toBe(1);
    expect(recorded[0]?.sameOrigin).toBe(true);
    expect(recorded[0]?.method).toBe('GET');
    expect(recorded[0]?.route).toBe('/api/v1/orders');
    expect(recorded[0]?.url).toContain('token=[redacted]');
    expect(JSON.stringify(recorded[0])).not.toContain('top-secret-value');
    expect(JSON.stringify(recorded[0])).not.toContain('tok-try-secret');
  });

  test('runtime diagnostics RequestHistoryReplayView surfaces identity load failure without showing Guest and disables replay until Retry succeeds', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const scopeKey = `${cartDir}::cart-coupon`;
    useAppStudioDiagnosticsStore.getState().recordHttpRequest(scopeKey, {
      id: 'req-auth-fail',
      method: 'GET',
      url: '/api/v1/orders',
      pathname: '/api/v1/orders',
      sameOrigin: true,
      status: 200,
      ok: true,
      durationMs: 8,
      timestamp: Date.now(),
      route: '/orders',
    });
    mockState.previewAuthOverride = () =>
      Response.json({ error: 'identity service down' }, { status: 503 });

    mount(
      React.createElement(RequestHistoryReplayView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-requests-identity-error="true"]')));

    const alertEl = container?.querySelector('[data-requests-identity-error="true"]');
    expect(alertEl?.textContent).toContain('identity service down');
    expect(container?.querySelector('[data-requests-identity="true"]')?.textContent).toContain('Unavailable');
    expect(container?.querySelector('[data-requests-identity="true"]')?.textContent).not.toContain('Guest');
    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-auth-fail"]')?.disabled).toBe(true);

    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [{ actor_id: 'admin_1', label: 'Recovered Admin', role: 'superuser', available: true, authenticated: true }],
        selected_actor_id: 'admin_1',
        authenticated: true,
        access_token: 'tok-recovered',
        token_type: 'bearer',
        headers: { Authorization: 'Bearer tok-recovered' },
        storage_state: {},
      });

    await act(async () => {
      alertEl?.querySelector('button')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-requests-identity="true"]')?.textContent?.includes('Recovered Admin')));
    expect(container?.querySelector('[data-requests-identity-error="true"]') === null).toBe(true);
    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-auth-fail"]')?.disabled).toBe(false);

    mockState.previewAuthOverride = () =>
      Response.json({ error: 'identity refresh expired' }, { status: 503 });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Refresh test identities"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-requests-identity-error="true"]')));
    expect(container?.querySelector('[data-requests-identity="true"]')?.textContent).toContain('Unavailable');
    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-auth-fail"]')?.disabled).toBe(true);
  });

  test('runtime diagnostics RequestHistoryReplayView refresh button replaces cached stagePreviewAuth for the same actor', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const scopeKey = `${cartDir}::cart-coupon`;
    useAppStudioDiagnosticsStore.getState().recordHttpRequest(scopeKey, {
      id: 'req-refresh-token',
      method: 'GET',
      url: '/api/v1/orders',
      pathname: '/api/v1/orders',
      sameOrigin: true,
      status: 200,
      ok: true,
      durationMs: 6,
      timestamp: Date.now(),
      route: '/orders',
    });
    useAppStudioStageStore.setState({
      selectedActorIdByDir: { [cartDir]: 'admin_1' },
      previewAuthByDir: {
        [cartDir]: {
          schema_version: '1',
          preview_port: 5173,
          actors: [{ actor_id: 'admin_1', label: 'Expired Admin', role: 'superuser', available: true, authenticated: true }],
          selected_actor_id: 'admin_1',
          authenticated: true,
          access_token: 'tok-expired',
          token_type: 'bearer',
          headers: { Authorization: 'Bearer tok-expired', 'X-Tenant-Id': 'tenant-old' },
          storage_state: {},
        },
      },
    });
    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [{ actor_id: 'admin_1', label: 'Refreshed Admin', role: 'superuser', available: true, authenticated: true }],
        selected_actor_id: 'admin_1',
        authenticated: true,
        access_token: 'tok-fresh',
        token_type: 'bearer',
        headers: { Authorization: 'Bearer tok-fresh', 'X-Tenant-Id': 'tenant-new' },
        storage_state: {},
      });
    mockState.proxyReadOverride = () =>
      Response.json({
        status: 200,
        ok: true,
        durationMs: 4,
        contentType: 'application/json',
        bodyText: '{"fresh":true}',
        redirected: false,
        redirectLocation: null,
      });

    mount(
      React.createElement(RequestHistoryReplayView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-requests-identity="true"]')?.textContent?.includes('Expired Admin')));

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Refresh test identities"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-requests-identity="true"]')?.textContent?.includes('Refreshed Admin')));

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-request-replay="req-refresh-token"]')?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-replay-confirm-send="req-refresh-token"]')?.click();
    });
    await waitForCondition(() => mockState.proxyReadCalls.length === 1);
    expect(mockState.proxyReadCalls[0]?.appAuthorization).toBe('Bearer tok-fresh');
    expect(mockState.proxyReadCalls[0]?.appHeaders).toEqual({ 'X-Tenant-Id': 'tenant-new' });
  });

  test('runtime diagnostics OpenApiDocView uses localized Try-It error copy for missing base URL', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.emptyPreviewTargets = true;
    mount(
      React.createElement(OpenApiDocView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-toggle="true"]')));
    expect(container?.querySelector('[data-openapi-filter="all"]')?.textContent).toBe('All endpoints');
    expect(container?.querySelector('[data-openapi-filter="only-changed"]')?.textContent).toBe('Changed only');
    expect(container?.querySelector('input[aria-label="Filter endpoints"]')?.getAttribute('placeholder')).toBe('Filter path or method...');
    expect(container?.textContent).toContain('2 endpoints');
    expect(container?.textContent).not.toContain('个接口');
    expect(container?.textContent).not.toContain('全部接口');
    expect(container?.textContent).not.toContain('仅看本次变更');
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-openapi-try-toggle="true"]')?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-openapi-try-send="true"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-openapi-try-error="true"]')));
    expect(container?.querySelector('[data-openapi-try-error="true"]')?.textContent).toBe(
      'Bind a preview port in App settings or enter a target Base URL above before sending a request.',
    );
  });

  test('renders finalized 6-group navigation order with DB engine label and dynamic components under apis', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    mockState.componentsPayloadByDir[cartDir] = {
      schema_version: '1',
      source_digest: 'digest-nav-6',
      egress_guard: 'block_unmocked',
      sandbox_enabled: true,
      counts: { http: 2, email: 0, mq: 1, redis: 0, storage: 0 },
      items: [],
    };
    mount(<DataBackendPane />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-nav-item="component:mq"]')),
    );
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-db-engine="postgresql"]')),
    );

    const groups = Array.from(container?.querySelectorAll('[data-data-backend-nav-group]') ?? []);
    expect(groups.map((el) => el.getAttribute('data-data-backend-nav-group'))).toEqual([
      'usersAccess',
      'data',
      'apis',
      'testing',
      'runtime',
      'settings',
    ]);
    const groupItems = groups.map((group) =>
      Array.from(group.querySelectorAll('[data-data-backend-nav-item]')).map((btn) =>
        btn.getAttribute('data-data-backend-nav-item'),
      ),
    );
    expect(groupItems).toEqual([
      ['users', 'permissions'],
      ['database'],
      ['openapi', 'component:http', 'component:mq'],
      ['identities', 'baselines', 'mock'],
      ['errors', 'logs', 'requests'],
      ['kb', 'env', 'settings'],
    ]);
    const overviewEl = container?.querySelector('[data-data-backend-nav-item="overview"]');
    const firstGroupEl = groups[0];
    expect(overviewEl !== null).toBe(true);
    expect(
      Boolean(
        overviewEl &&
          firstGroupEl &&
          overviewEl.compareDocumentPosition(firstGroupEl) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      container?.querySelector('[data-data-backend-db-engine="postgresql"]')?.textContent,
    ).toContain('PostgreSQL');
  });

  test('sidebar search matches column names, auto-expands the table tree, and selects the clicked table in database view', async () => {
    mount(<DataBackendPane initialSection="overview" />);
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-nav-search="true"]')),
    );
    const searchInput = container?.querySelector<HTMLInputElement>(
      '[data-data-backend-nav-search="true"]',
    );
    if (!searchInput) throw new Error('Missing nav search input');

    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-db-engine="postgresql"]')),
    );
    expect(container?.querySelector('[data-data-backend-table-tree="true"]') === null).toBe(true);

    setInputValue(searchInput, 'discount_amount');
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-table-item="orders"]')),
    );
    expect(container?.querySelector('[data-data-backend-table-item="coupons"]') === null).toBe(true);

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-data-backend-table-item="orders"]')?.click();
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-database-grid-erd-view="true"]')),
    );
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-db-cell="1:discount_amount"]')),
    );
  });

  test('narrow horizontal sidebar search renders matched tables in a compact scrollable strip and selects the clicked table', async () => {
    const originalClientWidth = Object.getOwnPropertyDescriptor(
      dom.HTMLElement.prototype,
      'clientWidth',
    );
    Object.defineProperty(dom.HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 400,
    });
    try {
      mount(<HostedDesktop.Provider value><DataBackendPane initialSection="overview" /></HostedDesktop.Provider>);
      await waitForCondition(() => Boolean(container?.querySelector('[data-data-backend-nav-item="overview"]')));
      const toggle = container?.querySelector<HTMLButtonElement>('.ds-nav-toggle');
      const nav = container?.querySelector('[data-data-backend-nav]');
      const tab = nav?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="overview"]');
      if (!toggle || !tab) throw new Error('Missing horizontal navigation');
      await act(async () => { toggle.click(); });
      expect(nav?.hasAttribute('data-ds-expanded')).toBe(true);
      await act(async () => { tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement === toggle).toBe(true);
      expect(tab.getAttribute('aria-selected')).toBe('true');
      await act(async () => { toggle.click(); });
      await act(async () => { tab.click(); });
      expect(nav?.hasAttribute('data-ds-expanded')).toBe(false);
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-data-backend-nav-search="true"]')),
      );
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-data-backend-db-engine="postgresql"]')),
      );
      const searchInput = container?.querySelector<HTMLInputElement>(
        '[data-data-backend-nav-search="true"]',
      );
      if (!searchInput) throw new Error('Missing nav search input');

      setInputValue(searchInput, 'discount_amount');
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-data-backend-table-tree="true"]')),
      );
      const strip = container?.querySelector('[data-data-backend-table-tree="true"]');
      expect(strip?.className.includes('flex-nowrap')).toBe(true);
      expect(strip?.className.includes('overflow-x-auto')).toBe(true);
      expect(container?.querySelector('[data-data-backend-table-item="coupons"]') === null).toBe(true);

      await act(async () => {
        container
          ?.querySelector<HTMLButtonElement>('[data-data-backend-table-item="orders"]')
          ?.click();
      });
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-database-grid-erd-view="true"]')),
      );
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-db-cell="1:discount_amount"]')),
      );
    } finally {
      if (originalClientWidth) {
        Object.defineProperty(dom.HTMLElement.prototype, 'clientWidth', originalClientWidth);
      }
    }
  });

  test('keeps kb, env, and settings visible in Hosted Studio and enforces protected_env_keys locking and 403 handling', async () => {
    dom.happyDOM.setURL(
      'https://12345678-1234-1234-1234-1234567890ab-studio.demoso.example.com/',
    );
    mockState.healthReadOnly = true;
    mockState.protectedEnvKeys = ['DATABASE_URL'];
    mockState.envVars = {
      ...mockState.envVars,
      database_url: 'postgresql://lower@127.0.0.1:5432/shop',
    };
    try {
      mount(<DataBackendPane initialSection="env" />);
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-env-secrets-view="true"]')),
      );
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-env-input="DATABASE_URL"]')),
      );
      await waitForCondition(() =>
        Boolean(container?.querySelector('[data-env-readonly-hint="true"]')),
      );

      expect(container?.querySelector('[data-env-readonly-hint="true"]')?.textContent).toContain(
        'remain editable',
      );
      expect(container?.querySelector('[data-data-backend-nav-item="kb"]') !== null).toBe(true);
      expect(container?.querySelector('[data-data-backend-nav-item="env"]') !== null).toBe(true);
      expect(container?.querySelector('[data-data-backend-nav-item="settings"]') !== null).toBe(true);

      const protectedInput = container?.querySelector<HTMLInputElement>(
        '[data-env-input="DATABASE_URL"]',
      );
      expect(protectedInput?.disabled).toBe(true);
      expect(container?.querySelector('[data-env-protected-key="DATABASE_URL"]') !== null).toBe(
        true,
      );
      const lowerProtectedInput = container?.querySelector<HTMLInputElement>(
        '[data-env-input="database_url"]',
      );
      expect(lowerProtectedInput?.disabled).toBe(true);
      expect(container?.querySelector('[data-env-protected-key="database_url"]') !== null).toBe(
        true,
      );

      const secretInput = container?.querySelector<HTMLInputElement>(
        '[data-env-input="OPENAI_API_KEY"]',
      );
      expect(secretInput?.disabled).toBe(false);
      expect(secretInput?.type).toBe('password');
      await act(async () => {
        container
          ?.querySelector<HTMLButtonElement>('button[aria-label="Show OPENAI_API_KEY"]')
          ?.click();
      });
      expect(secretInput?.type).toBe('text');

      if (!secretInput) throw new Error('Missing OPENAI_API_KEY input');
      setInputValue(secretInput, 'sk-updated-in-readonly');
      await act(async () => {
        container?.querySelector<HTMLButtonElement>('[data-settings-save-env="true"]')?.click();
      });
      await waitForCondition(() => mockState.settingsUpdates.length === 1);
      expect(mockState.settingsUpdates[0]?.env_updates).toEqual({
        OPENAI_API_KEY: 'sk-updated-in-readonly',
      });
      mockState.settingsUpdates = [];

      const newKeyInput = container?.querySelector<HTMLInputElement>('[data-env-new-key="true"]');
      const newValueInput = container?.querySelector<HTMLInputElement>('[data-env-new-value="true"]');
      if (!newKeyInput || !newValueInput) throw new Error('Missing new env inputs');
      setInputValue(newKeyInput, 'database_url');
      setInputValue(newValueInput, 'postgres://hijack');
      await act(async () => {
        container?.querySelector<HTMLButtonElement>('[data-settings-save-env="true"]')?.click();
      });
      await waitForCondition(() => Boolean(container?.querySelector('[role="alert"]')));
      expect(mockState.settingsUpdates).toHaveLength(0);
      expect(container?.querySelector('[role="alert"]')?.textContent).toContain('database_url');

      setInputValue(newKeyInput, 'CUSTOM_FLAG');
      setInputValue(newValueInput, '1');
      mockState.settingsPostOverride = () =>
        Response.json(
          { code: 'protected_env_key', error: 'Protected env key: custom_flag' },
          { status: 403 },
        );
      await act(async () => {
        container?.querySelector<HTMLButtonElement>('[data-settings-save-env="true"]')?.click();
      });
      await waitForCondition(() =>
        Boolean(container?.querySelector('[role="alert"]')?.textContent?.includes('CUSTOM_FLAG')),
      );
      expect(mockState.settingsUpdates).toHaveLength(1);
    } finally {
      dom.happyDOM.setURL('https://local.test/');
    }
  });

  test('switching sliceId in the same directory resets search, table selection, usersMissingLive, and pagination while preserving active section', async () => {
    const sharedDir = '/workspace/.worktrees/shop-app/shared-slice-dir';
    mockState.proxyReadOverride = (body) => {
      const currentSlice = useAppStudioStore.getState().activeSliceId;
      if (currentSlice === 'slice-missing') {
        return Response.json({
          status: 404,
          ok: false,
          durationMs: 2,
          contentType: 'application/json',
          bodyText: '{"detail":"Not Found"}',
          redirected: false,
          redirectLocation: null,
        });
      }
      if (body.path.includes('skip=20')) {
        return Response.json({
          status: 200,
          ok: true,
          durationMs: 4,
          contentType: 'application/json',
          bodyText: JSON.stringify({
            items: [{ id: 21, email: 'page2@example.com', name: 'Page Two', role: 'user', is_active: true }],
            total: 21,
            limit: 20,
            offset: 20,
          }),
          redirected: false,
          redirectLocation: null,
        });
      }
      return Response.json({
        status: 200,
        ok: true,
        durationMs: 4,
        contentType: 'application/json',
        bodyText: JSON.stringify({
          items: [{ id: 1, email: 'page1@example.com', name: 'Page One', role: 'user', is_active: true }],
          total: 21,
          limit: 20,
          offset: 0,
        }),
        redirected: false,
        redirectLocation: null,
      });
    };

    useAppStudioStore.setState({
      activeTargetDirectory: sharedDir,
      activeSliceId: 'slice-a',
    });
    mount(<DataBackendPane initialSection="users" />);
    await waitForCondition(() => Boolean(container?.textContent?.includes('page1@example.com')));

    const searchInput = container?.querySelector<HTMLInputElement>(
      '[data-data-backend-nav-search="true"]',
    );
    if (!searchInput) throw new Error('Missing nav search input');
    setInputValue(searchInput, 'coupons');
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-table-item="coupons"]')),
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-data-backend-table-item="coupons"]')?.click();
    });
    await waitForCondition(
      () =>
        container?.querySelector<HTMLSelectElement>('[data-db-table-select="true"]')?.value ===
        'coupons',
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-data-backend-nav-item="users"]')));
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="users"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.textContent?.includes('page1@example.com')));

    const nextPageBtn = container?.querySelector<HTMLButtonElement>(
      'button[aria-label="Next page of users"]',
    );
    await act(async () => {
      nextPageBtn?.click();
    });
    await waitForCondition(() => Boolean(container?.textContent?.includes('page2@example.com')));
    setInputValue(searchInput, 'coupons');
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-data-backend-table-item="coupons"]')),
    );

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: sharedDir,
        activeSliceId: 'slice-missing',
      });
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-overview-view="true"]')));
    expect(container?.querySelector('[data-data-backend-nav-item="users"]') === null).toBe(true);
    expect(
      container?.querySelector<HTMLInputElement>('[data-data-backend-nav-search="true"]')?.value,
    ).toBe('');

    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: sharedDir,
        activeSliceId: 'slice-b',
      });
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-data-backend-nav-item="users"]')));
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="database"]')?.click();
    });
    await waitForCondition(
      () =>
        container?.querySelector<HTMLSelectElement>('[data-db-table-select="true"]')?.value ===
        'orders',
    );
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="users"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.textContent?.includes('page1@example.com')));
    expect(container?.textContent).not.toContain('page2@example.com');

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-data-backend-nav-item="settings"]')?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-settings-view="true"]')));
    await act(async () => {
      useAppStudioStore.setState({
        activeTargetDirectory: sharedDir,
        activeSliceId: 'slice-c',
      });
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-settings-view="true"]')));
  });

  test('AppOverviewView distinguishes load errors from empty or unconfigured states across identities, database, permissions, and baselines', async () => {
    mockState.previewAuthOverride = () =>
      Response.json({ error: 'identity service down' }, { status: 503 });
    mockState.databaseStatusOverride = () =>
      Response.json({ error: 'db status unavailable' }, { status: 500 });
    mockState.authorizationOverride = () =>
      Response.json({ error: 'auth matrix unavailable' }, { status: 500 });
    mockState.baselinesStatusOverride = () =>
      Response.json({ error: 'baselines unavailable' }, { status: 500 });

    mount(<DataBackendPane initialSection="overview" />);
    await waitForCondition(() =>
      Boolean(
        container?.querySelector('[data-overview-identities-error="true"]') &&
          container?.querySelector('[data-overview-card="database"] [role="alert"]') &&
          container?.querySelector('[data-overview-card="permissions"] [role="alert"]') &&
          container?.querySelector('[data-overview-card="baselines"] [role="alert"]'),
      ),
    );
    expect(container?.querySelector('[data-overview-identities-error="true"]')?.textContent).toContain(
      'identity service down',
    );
    expect(container?.querySelector('[data-overview-identities-empty="true"]') === null).toBe(true);
    const dbCard = container?.querySelector('[data-overview-card="database"]');
    expect(dbCard?.textContent).toContain('db status unavailable');
    expect(dbCard?.textContent).not.toContain('No database connection is configured');
    const permissionsCard = container?.querySelector('[data-overview-card="permissions"]');
    expect(permissionsCard?.textContent).toContain('auth matrix unavailable');
    expect(permissionsCard?.textContent).not.toContain('Routes: 0');
    const baselinesCard = container?.querySelector('[data-overview-card="baselines"]');
    expect(baselinesCard?.textContent).toContain('baselines unavailable');
    expect(baselinesCard?.textContent).not.toContain('Baselines: 0');

    mockState.previewAuthOverride = () =>
      Response.json({
        schema_version: '1',
        actors: [],
        selected_actor_id: null,
        authenticated: false,
        access_token: null,
        token_type: 'bearer',
        headers: {},
        storage_state: {},
      });
    mockState.databaseStatusOverride = () =>
      Response.json({
        schema_version: '1',
        configured: false,
        reachable: false,
        engine: 'unconfigured',
        read_only_override: false,
        code: null,
        error: null,
      });
    mockState.authorizationOverride = () =>
      Response.json({
        schema_version: '1',
        slice_id: null,
        source_digest: 'empty',
        roles: [],
        routes: [],
      });
    mockState.baselinesStatusOverride = () =>
      Response.json({
        schema_version: '1',
        catalog_path: '.fda/baselines/catalog.json',
        database_configured: false,
        baselines: [],
      });

    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>('[data-app-overview-view="true"] button[aria-label="Refresh overview"]')
        ?.click();
    });
    await waitForCondition(() =>
      Boolean(
        container?.querySelector('[data-overview-identities-empty="true"]') &&
          container
            ?.querySelector('[data-overview-card="database"]')
            ?.textContent?.includes('No database connection is configured') &&
          container
            ?.querySelector('[data-overview-card="permissions"]')
            ?.textContent?.includes('Routes: 0') &&
          container
            ?.querySelector('[data-overview-card="baselines"]')
            ?.textContent?.includes('Baselines: 0'),
      ),
    );
    expect(container?.querySelector('[data-overview-identities-error="true"]') === null).toBe(true);
    expect(container?.querySelector('[data-overview-card="database"] [role="alert"]') === null).toBe(true);
    expect(container?.querySelector('[data-overview-card="permissions"] [role="alert"]') === null).toBe(true);
    expect(container?.querySelector('[data-overview-card="baselines"] [role="alert"]') === null).toBe(true);
  });

  test('AppOverviewView hides readonly banner while studio health is loading and shows it only after loaded read_only=true', async () => {
    useAppStudioDiagnosticsStore.setState({ studioHealthStatus: 'loading', studioReadOnly: null });
    mount(
      React.createElement(AppOverviewView, {
        targetDirectory: '/workspace/shop-app',
        sliceId: null,
        onNavigate: () => {},
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-overview-view="true"]')));
    expect(container?.querySelector('[data-overview-health-banner="readonly"]') === null).toBe(true);

    await act(async () => {
      useAppStudioDiagnosticsStore.setState({ studioHealthStatus: 'loaded', studioReadOnly: true });
    });
    expect(container?.querySelector('[data-overview-health-banner="readonly"]') !== null).toBe(true);

    await act(async () => {
      useAppStudioDiagnosticsStore.setState({ studioHealthStatus: 'loaded', studioReadOnly: false });
    });
    expect(container?.querySelector('[data-overview-health-banner="readonly"]') === null).toBe(true);
  });

  test('clears previous project diagnostics when switching projects without clearing diagnostics on slice switches', async () => {
    const projectADir = '/workspace/shop-app';
    const projectBDir = '/workspace/other-app';
    const projectBId = createProjectIdFromPath(projectBDir) ?? 'proj-other';
    useProjectsStore.setState({
      projects: [
        { id: testProjectId, path: projectADir, label: 'shop-app' },
        { id: projectBId, path: projectBDir, label: 'other-app' },
      ],
      activeProjectId: testProjectId,
    });
    useAppStudioDiagnosticsStore.getState().recordRuntimeError(`${projectADir}::root`, {
      id: 'err-proj-a',
      kind: 'error',
      message: 'Project A boom',
      previewPath: '/',
      occurredAt: 100,
    });
    useAppStudioStore.setState({
      activeProjectId: testProjectId,
      activeTargetDirectory: projectADir,
      activeSliceId: 'slice-1',
    });

    mount(<DataBackendPane initialSection="overview" />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-overview-view="true"]')));

    await act(async () => {
      useAppStudioStore.setState({ activeSliceId: 'slice-2' });
    });
    await flushMicrotasks();
    expect(
      useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope[`${projectADir}::root`],
    ).toHaveLength(1);

    await act(async () => {
      useAppStudioStore.setState({
        activeProjectId: projectBId,
        activeTargetDirectory: projectBDir,
        activeSliceId: null,
      });
    });
    await flushMicrotasks();
    expect(
      useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope[`${projectADir}::root`],
    ).toBeUndefined();
  });

  test('AppSettingsView links to Environment variables & Secrets view', async () => {
    mount(<DataBackendPane initialSection="settings" />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-settings-view="true"]')));
    const envShortcut = container?.querySelector<HTMLButtonElement>('[data-settings-open-env="true"]');
    expect(envShortcut !== null).toBe(true);
    await act(async () => {
      envShortcut?.click();
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-env-secrets-view="true"]')));
  });

  test('DataBackendPane defaults to overview and renders missing-config, verification, and isolated dir=ltr database error', async () => {
    mockState.missingEnvKeys = ['STRIPE_WEBHOOK_SECRET', 'SMTP_PASSWORD'];
    mockState.databaseStatusOverride = () =>
      Response.json({
        schema_version: '1',
        configured: true,
        reachable: false,
        engine: 'postgresql',
        read_only_override: false,
        code: 'connection_failed',
        error: 'ECONNREFUSED 127.0.0.1:5432',
      });
    mockState.testsOverride = () =>
      Response.json({
        schema_version: '1',
        slice_id: 'cart-coupon',
        counts_by_family: { api: 3, e2e: 2, fuzz: 0, exploratory: 0 },
        counts_by_outcome: { passed: 4, failed: 1, unrecorded: 0 },
        total_count: 5,
        items: [],
      });

    mount(<DataBackendPane />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-overview-view="true"]')));
    expect(
      container?.querySelector('[data-data-backend-nav-item="overview"]')?.getAttribute('aria-selected'),
    ).toBe('true');

    await waitForCondition(() =>
      Boolean(
        container?.querySelector('[data-overview-card="missing-config"]')?.textContent?.includes('STRIPE_WEBHOOK_SECRET') &&
          container?.querySelector('[data-overview-card="verification"]')?.textContent?.includes('4 passed') &&
          container?.querySelector('[data-overview-card="database"] code[dir="ltr"]')?.textContent?.includes('ECONNREFUSED'),
      ),
    );
    expect(container?.querySelector('[data-overview-card="missing-config"]')?.textContent).toContain('SMTP_PASSWORD');
    expect(container?.querySelector('[data-overview-card="verification"]')?.textContent).toContain('1 failed');
    expect(container?.querySelector('[data-overview-card="verification"]')?.textContent).toContain('5 total');

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-overview-card="verification"] button')?.click();
    });
    expect(useAppStudioStore.getState().activeStageTab).toBe('insights');
    expect(useAppStudioStore.getState().activeInsightsSection).toBe('tests');

    mockState.settingsGetOverride = () => Response.json({ error: 'settings down' }, { status: 500 });
    mockState.testsOverride = () => Response.json({ error: 'tests unavailable' }, { status: 500 });
    await act(async () => {
      container
        ?.querySelector<HTMLButtonElement>('[data-app-overview-view="true"] button[aria-label="Refresh overview"]')
        ?.click();
    });
    await waitForCondition(() =>
      Boolean(
        container?.querySelector('[data-overview-card="missing-config"] [role="alert"]') &&
          container?.querySelector('[data-overview-card="verification"] [role="alert"]'),
      ),
    );
    expect(container?.querySelector('[data-overview-card="verification"] [role="alert"]')?.textContent).toContain(
      'tests unavailable',
    );
  });

  test('RequestHistoryReplayView blocks replay while identities are loading and blocks URLs with redacted query params', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const scopeKey = `${cartDir}::cart-coupon`;
    const diag = useAppStudioDiagnosticsStore.getState();
    diag.recordHttpRequest(scopeKey, {
      id: 'req-clean',
      method: 'GET',
      url: '/api/v1/orders?status=open',
      pathname: '/api/v1/orders',
      sameOrigin: true,
      status: 200,
      ok: true,
      durationMs: 11,
      timestamp: Date.now() - 1000,
      route: '/orders',
    });
    diag.recordHttpRequest(scopeKey, {
      id: 'req-redacted',
      method: 'GET',
      url: '/api/v1/orders?token=[redacted]&status=open',
      pathname: '/api/v1/orders',
      sameOrigin: true,
      status: 200,
      ok: true,
      durationMs: 12,
      timestamp: Date.now() - 2000,
      route: '/orders',
    });

    let resolveAuth: ((res: Response) => void) | null = null;
    mockState.previewAuthOverride = () =>
      new Promise<Response>((resolve) => {
        resolveAuth = resolve;
      });

    mount(
      React.createElement(RequestHistoryReplayView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() => Boolean(resolveAuth));

    expect(container?.querySelector('[data-requests-identity="true"]')?.textContent).toContain('Loading');
    expect(container?.querySelector('[data-requests-identity="true"]')?.textContent).not.toContain('Guest');
    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-clean"]')?.disabled).toBe(true);
    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-redacted"]')?.disabled).toBe(true);
    expect(mockState.proxyReadCalls).toHaveLength(0);

    await act(async () => {
      resolveAuth?.(
        Response.json({
          schema_version: '1',
          preview_port: 5173,
          actors: [{ actor_id: 'admin_1', label: 'Loaded Admin', role: 'superuser', available: true, authenticated: true }],
          selected_actor_id: 'admin_1',
          authenticated: true,
          access_token: 'tok-loaded',
          token_type: 'bearer',
          headers: { Authorization: 'Bearer tok-loaded' },
          storage_state: {},
        }),
      );
      await Promise.resolve();
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-requests-identity="true"]')?.textContent?.includes('Loaded Admin')),
    );

    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-clean"]')?.disabled).toBe(false);
    expect(container?.querySelector<HTMLButtonElement>('[data-request-replay="req-redacted"]')?.disabled).toBe(true);
    expect(container?.querySelector('[data-request-disabled-reason="req-redacted"]')?.textContent).toContain(
      'redacted query parameters',
    );
  });

  test('RequestHistoryReplayView preserves active actorId on Refresh when FDA returns Guest without actor_id', async () => {
    const cartDir = '/workspace/.worktrees/shop-app/cart-coupon';
    const scopeKey = `${cartDir}::cart-coupon`;
    useAppStudioDiagnosticsStore.getState().recordHttpRequest(scopeKey, {
      id: 'req-preserve-actor',
      method: 'GET',
      url: '/api/v1/orders',
      pathname: '/api/v1/orders',
      sameOrigin: true,
      status: 200,
      ok: true,
      durationMs: 6,
      timestamp: Date.now(),
      route: '/orders',
    });
    useAppStudioStageStore.setState({
      selectedActorIdByDir: { [cartDir]: 'admin_1' },
      previewAuthByDir: {
        [cartDir]: {
          schema_version: '1',
          preview_port: 5173,
          actors: [{ actor_id: 'admin_1', label: 'Cached Admin', role: 'superuser', available: true, authenticated: true }],
          selected_actor_id: 'admin_1',
          authenticated: true,
          access_token: 'tok-cached',
          token_type: 'bearer',
          headers: { Authorization: 'Bearer tok-cached' },
          storage_state: {},
        },
      },
    });
    mockState.previewAuthOverride = (body) => {
      if (!body.actor_id) {
        return Response.json({
          schema_version: '1',
          preview_port: 5173,
          actors: [{ actor_id: 'admin_1', label: 'Admin', role: 'superuser', available: true, authenticated: true }],
          selected_actor_id: null,
          authenticated: false,
          access_token: null,
          token_type: 'bearer',
          headers: {},
          storage_state: {},
        });
      }
      return Response.json({
        schema_version: '1',
        preview_port: 5173,
        actors: [{ actor_id: 'admin_1', label: 'Refreshed Admin', role: 'superuser', available: true, authenticated: true }],
        selected_actor_id: body.actor_id,
        authenticated: true,
        access_token: 'tok-refreshed-admin',
        token_type: 'bearer',
        headers: { Authorization: 'Bearer tok-refreshed-admin' },
        storage_state: {},
      });
    };

    mount(
      React.createElement(RequestHistoryReplayView, {
        targetDirectory: cartDir,
        sliceId: 'cart-coupon',
      }),
    );
    await waitForCondition(() => Boolean(container?.querySelector('[data-requests-identity="true"]')));

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[aria-label="Refresh test identities"]')?.click();
    });
    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-requests-identity="true"]')?.textContent?.includes('Refreshed Admin')),
    );
    expect(mockState.previewAuthCalls.at(-1)?.actor_id).toBe('admin_1');

    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-request-replay="req-preserve-actor"]')?.click();
    });
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-replay-confirm-send="req-preserve-actor"]')?.click();
    });
    await waitForCondition(() => mockState.proxyReadCalls.length === 1);
    expect(mockState.proxyReadCalls[0]?.appAuthorization).toBe('Bearer tok-refreshed-admin');
  });

  test('AppOverviewView hides Open app users after 404 and supports per-card Retry on database errors', async () => {
    mockState.proxyReadOverride = () =>
      Response.json({
        status: 404,
        ok: false,
        durationMs: 2,
        contentType: 'application/json',
        bodyText: '{"detail":"Not Found"}',
        redirected: false,
        redirectLocation: null,
      });
    mockState.databaseStatusOverride = () =>
      Response.json({ error: 'database probe timed out' }, { status: 503 });

    mount(<DataBackendPane initialSection="users" />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-app-overview-view="true"]')));
    expect(container?.querySelector('[data-overview-open-users="true"]') === null).toBe(true);

    await waitForCondition(() =>
      Boolean(container?.querySelector('[data-overview-card="database"] [role="alert"] button')),
    );
    expect(container?.querySelector('[data-overview-card="database"]')?.textContent).toContain(
      'database probe timed out',
    );

    mockState.databaseStatusOverride = null;
    await act(async () => {
      container?.querySelector<HTMLButtonElement>('[data-overview-card="database"] [role="alert"] button')?.click();
    });
    await waitForCondition(
      () => container?.querySelector('[data-overview-card="database"] [role="alert"]') === null,
    );
    expect(container?.querySelector('[data-overview-card="database"]')?.textContent).toContain(
      'PostgreSQL',
    );
  });

  test('AppStudioStage clears previous-project diagnostics when switching projects on Preview tab, and EnvSecretsView resets drafts on runtime switch', async () => {
    const projectADir = '/workspace/shop-app';
    const projectBDir = '/workspace/other-app';
    const projectBId = createProjectIdFromPath(projectBDir) ?? 'proj-other';
    useProjectsStore.setState({
      projects: [
        { id: testProjectId, path: projectADir, label: 'shop-app' },
        { id: projectBId, path: projectBDir, label: 'other-app' },
      ],
      activeProjectId: testProjectId,
    });
    useAppStudioDiagnosticsStore.getState().recordRuntimeError(`${projectADir}::root`, {
      id: 'err-preview-a',
      kind: 'error',
      message: 'Preview tab error A',
      previewPath: '/',
      occurredAt: 100,
    });
    useAppStudioStore.setState({
      activeStageTab: 'preview',
      activeProjectId: testProjectId,
      activeTargetDirectory: projectADir,
      activeSliceId: null,
    });

    mount(<AppStudioStage />);
    await flushMicrotasks();
    expect(
      useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope[`${projectADir}::root`],
    ).toHaveLength(1);

    await act(async () => {
      useAppStudioStore.setState({
        activeProjectId: projectBId,
        activeTargetDirectory: projectBDir,
        activeSliceId: null,
      });
    });
    await flushMicrotasks();
    expect(
      useAppStudioDiagnosticsStore.getState().runtimeErrorsByScope[`${projectADir}::root`],
    ).toBeUndefined();

    try {
      mount(<DataBackendPane initialSection="env" />);
      await waitForCondition(() => Boolean(container?.querySelector('[data-env-input="OPENAI_API_KEY"]')));
      const secretInput = container?.querySelector<HTMLInputElement>('[data-env-input="OPENAI_API_KEY"]');
      if (!secretInput) throw new Error('Missing secret input');
      setInputValue(secretInput, 'sk-unsaved-draft');
      expect(secretInput.value).toBe('sk-unsaved-draft');

      await act(async () => {
        switchRuntimeEndpoint({ apiBaseUrl: 'https://other-runtime.test', runtimeKey: 'rt-env-2' });
      });
      await waitForCondition(() =>
        container?.querySelector<HTMLInputElement>('[data-env-input="OPENAI_API_KEY"]')?.value ===
        'sk-test-secret-1234',
      );
      expect(
        container?.querySelector<HTMLInputElement>('[data-env-input="OPENAI_API_KEY"]')?.value,
      ).toBe('sk-test-secret-1234');
    } finally {
      await act(async () => {
        mountedRoot?.unmount();
        mountedRoot = null;
      });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: 'local' });
      await flushMicrotasks();
    }
  });
  test('syncs draft prototype roles bidirectionally in FeatureDiagramHubView without marking them design-only', async () => {
    const { FeatureDiagramHubView } = await import('./FeatureDiagramHubView');
    mockState.enableMultiRoleC4 = true;
    const dir = '/workspace/.worktrees/shop-app/cart-coupon';
    useAppStudioStageStore.setState({
      previewAuthByDir: {
        [dir]: {
          schema_version: '1',
          actors: [{ actor_id: 'guest', label: '游客', role: 'anonymous', available: true, authenticated: false }],
          selected_actor_id: 'guest',
          authenticated: false,
          access_token: null,
          token_type: 'bearer',
          headers: {},
          storage_state: {},
          preview_port: null,
        },
      },
      draftActorIdByDir: { [dir]: 'seller' },
    });

    mount(<FeatureDiagramHubView targetDirectory={dir} sliceId="cart-coupon" previewMode="draft" />);
    await waitForCondition(() => Boolean(container?.querySelector('[data-c4-feature-card="coupons"]')));

    const trigger = container?.querySelector<HTMLButtonElement>('[data-diagram-role-trigger]');
    expect(trigger?.textContent).toContain('卖家');
    expect(trigger?.textContent).not.toContain('仅查看');
    expect(trigger?.textContent).not.toContain('Design only');

    await act(async () => trigger?.click());
    const auditorOption = document.querySelector<HTMLElement>('[data-diagram-role-option="auditor"]');
    expect(auditorOption).not.toBeNull();
    expect(auditorOption?.textContent).toContain('auditor');
    expect(auditorOption?.textContent).not.toContain('仅查看');
    expect(auditorOption?.textContent).not.toContain('Design only');

    await act(async () => auditorOption?.click());
    expect(useAppStudioStageStore.getState().draftActorIdByDir[dir]).toBe('auditor');
    expect(
      Object.values(useAppStudioStageStore.getState().diagramRoleByWorkspace).some((c) => c?.pendingPreviewActorId),
    ).toBe(false);
  });

  test('FeatureDiagramHubView shows clear architecture phase banner for Gate 2 ready and running states', async () => {
    const { FeatureDiagramHubView } = await import('./FeatureDiagramHubView');
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');
    const dir = '/workspace/.worktrees/shop-app/arch-banner';
    let mode: 'running' | 'ready' = 'running';
    const insightsSpy = spyOn(appStudioApi, 'getInsights').mockImplementation(async () =>
      runInsightsSchema.parse({
        schema_version: '1',
        slice_id: 'arch-banner',
        lifecycle: 'clarifying',
        workflow_steps:
          mode === 'running'
            ? [
                {
                  step_number: 1,
                  stage: 'clarify',
                  label_zh: '需求与原型架构',
                  label_en: 'Design & clarify',
                  execution_kind: 'agent',
                  status: 'passed',
                  attempt_count: 1,
                  summary: 'clarify_ok',
                  output_refs: [],
                },
                {
                  step_number: 4,
                  stage: 'spec',
                  label_zh: '生成契约与用例',
                  label_en: 'Contract & cases',
                  execution_kind: 'agent',
                  status: 'running',
                  attempt_count: 1,
                  summary: '',
                  output_refs: [],
                },
              ]
            : [
                {
                  step_number: 1,
                  stage: 'clarify',
                  label_zh: '需求与原型架构',
                  label_en: 'Design & clarify',
                  execution_kind: 'agent',
                  status: 'passed',
                  attempt_count: 1,
                  summary: 'clarify_ok',
                  output_refs: [],
                },
                {
                  step_number: 4,
                  stage: 'spec',
                  label_zh: '生成契约与用例',
                  label_en: 'Contract & cases',
                  execution_kind: 'agent',
                  status: 'waiting',
                  attempt_count: 1,
                  summary: '架构与契约评审已通过，请审阅后点击「确认架构并生成代码」。',
                  output_refs: [],
                },
                {
                  step_number: 5,
                  stage: 'spec-review',
                  label_zh: '契约评审',
                  label_en: 'Contract review',
                  execution_kind: 'agent',
                  status: 'passed',
                  attempt_count: 1,
                  summary: '',
                  output_refs: [],
                },
              ],
        attempts: [],
        eval_summary: null,
        quality_report: null,
        quality_report_summary: null,
        retro_ledger: {},
        retro_items: [],
        retro_counts_by_layer: {},
      }),
    );

    try {
      mount(<FeatureDiagramHubView key="run" targetDirectory={dir} sliceId="arch-banner" previewMode="draft" />);
      await waitForCondition(() => Boolean(container?.querySelector('[data-architecture-phase-banner="running"]')));
      expect(container?.querySelector('[data-architecture-phase-banner="running"]')?.textContent).toContain(
        '架构与契约生成中',
      );

      mode = 'ready';
      mount(<FeatureDiagramHubView key="ready" targetDirectory={`${dir}-2`} sliceId="arch-banner" previewMode="draft" />);
      await waitForCondition(() => Boolean(container?.querySelector('[data-architecture-phase-banner="ready"]')));
      expect(container?.querySelector('[data-architecture-phase-banner="ready"]')?.textContent).toContain(
        '架构与契约设计已完成',
      );
    } finally {
      insightsSpy.mockRestore();
    }
  });

  test('FeatureDiagramHubView shows prototype-first message before Gate 1 when no added/modified features exist', async () => {
    const dir = '/workspace/.worktrees/shop-app/proto-first';
    const { FeatureDiagramHubView } = await import('./FeatureDiagramHubView');
    const { appStudioApi } = await import('@/lib/app-studio/apiClient');
    const { featureDiagramHubSchema, runInsightsSchema } = await import('@/lib/app-studio/apiSchemas');

    const diagramSpy = spyOn(appStudioApi, 'getDiagrams').mockResolvedValue(
      featureDiagramHubSchema.parse({
        schema_version: '1',
        slice_id: 'proto-first',
        features: [
          {
            feature_id: 'users',
            title: 'Users',
            change: 'existing',
            route_ids: ['api:GET /users'],
            table_ids: ['table:user'],
            ui_routes: [],
            case_count: 0,
          },
        ],
        selected_feature_id: 'users',
        component_c4_dsl: '',
        cases: [],
        edges: [],
      }),
    );
    const insightsSpy = spyOn(appStudioApi, 'getInsights').mockResolvedValue(
      runInsightsSchema.parse({
        schema_version: '1',
        slice_id: 'proto-first',
        lifecycle: 'clarifying',
        workflow_steps: [
          {
            step_number: 1,
            stage: 'clarify',
            label_zh: '需求与原型架构',
            label_en: 'Design & clarify',
            execution_kind: 'agent',
            status: 'waiting',
            attempt_count: 0,
            summary: '页面原型已就绪，请体验并确认页面后点击「生成架构设计」。',
            output_refs: [],
          },
        ],
        attempts: [],
        eval_summary: null,
        quality_report: null,
        quality_report_summary: null,
        retro_ledger: {},
        retro_items: [],
        retro_counts_by_layer: {},
      }),
    );

    try {
      mount(<FeatureDiagramHubView key="proto-first" targetDirectory={dir} sliceId="proto-first" previewMode="draft" />);
      await waitForCondition(() => Boolean(container?.querySelector('[data-architecture-phase-banner="draft"]')));
      expect(container?.querySelector('[data-architecture-phase-banner="draft"]')?.textContent).toContain(
        '页面原型阶段 · 尚未生成系统架构',
      );
    } finally {
      diagramSpy.mockRestore();
      insightsSpy.mockRestore();
    }
  });
});
