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

const settingsPostReqSchema = z.object({
  target_dir: z.string(),
  env_updates: z.record(z.string(), z.string()).optional(),
  mock_sandbox: z
    .record(z.string(), z.union([settingsScalarSchema, z.array(z.string())]))
    .optional(),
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
  openApiCalls: Array<{ targetDir: string | null; onlyChanged: boolean; sliceId: string | null }>;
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
  releaseCouponsDiagram: (() => void) | null;
  envVars: { [key: string]: string };
  missingEnvKeys: string[];
  mockSandbox: { [key: string]: string | number | boolean | string[] | null };
  externalRequests: string[];
}

const mockState: MockDataBackendState = {
  openApiCalls: [],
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
  releaseCouponsDiagram: null,
  envVars: {
    DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/shop',
    OPENAI_API_KEY: 'sk-test-secret-1234',
  },
  missingEnvKeys: ['STRIPE_WEBHOOK_SECRET'],
  mockSandbox: { enabled: true, default_status: 200 },
  externalRequests: [],
};

function resetMockState(): void {
  mockState.openApiCalls = [];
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
  mockState.releaseCouponsDiagram = null;
  mockState.envVars = {
    DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/shop',
    OPENAI_API_KEY: 'sk-test-secret-1234',
  };
  mockState.missingEnvKeys = ['STRIPE_WEBHOOK_SECRET'];
  mockState.mockSandbox = { enabled: true, default_status: 200 };
  mockState.externalRequests = [];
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
    ],
    first_divergence_step_id: null,
    first_divergence_detail: '',
  },
  {
    case_id: 'reject_expired_coupon',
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
      source: 'asgi',
      openapi: {
        openapi: '3.1.0',
        info: { title: 'Shop FastAPI', version: '1.2.0' },
        paths,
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
        { name: 'status', type: 'VARCHAR(32)', nullable: false, primary_key: false, unique: false, foreign_key: null },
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

  if (url.pathname === '/api/fda/studio/baselines') {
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
    mockState.diagramCalls.push({ targetDir, sliceId, featureId });
    if (targetDir?.includes('billing-ws')) {
      return Response.json({
        schema_version: '1',
        slice_id: sliceId,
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
    return Response.json({
      schema_version: '1',
      slice_id: sliceId,
      features: [
        {
          feature_id: 'orders',
          title: '订单与核销',
          change: 'modified',
          route_ids: ['POST /api/v1/coupons/apply'],
          table_ids: ['table:orders'],
          ui_routes: ['ui-route:/orders'],
          case_count: 2,
        },
        {
          feature_id: 'coupons',
          title: '优惠券管理',
          change: 'added',
          route_ids: ['GET /api/v1/coupons'],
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
    let deliveries: Array<{ attempt: number; target_url: string; status_code: number; body: string }> = [];
    if (method === 'POST') {
      const parsed = settingsPostReqSchema.parse(JSON.parse(String(init?.body ?? '{}')));
      mockState.settingsUpdates.push(parsed);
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
    });
  }

  if (url.pathname === '/api/fda/studio/preview-auth') {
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
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { useAppStudioStore } = await import('@/stores/useAppStudioStore');
const { useAppStudioStageStore } = await import('@/stores/useAppStudioStageStore');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { createProjectIdFromPath } = await import('@/lib/projectId');
const { ProjectActionsRunnerContext } = await import('@/components/layout/projectActionsRunnerContext');
testProjectId = createProjectIdFromPath('/workspace/shop-app') ?? 'proj-shop';
const { DataBackendPane } = await import('./DataBackendPane');
const { AppStudioStage } = await import('../AppStudioStage');
const { buildComponentC4Layout, sanitizeInlineSvg } = await import('./componentC4Parser');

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
    layoutModeByProject: { [testProjectId]: 'app-studio' },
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

  test('renders strictly 7 navigation rows in order and integrates into AppStudioStage Tab 2', async () => {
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
      'openapi',
      'database',
      'baselines',
      'kb',
      'mock',
      'settings',
    ]);
    expect(navButtons.map((el) => el.textContent?.trim())).toEqual([
      'OpenAPI 接口文档',
      '数据库表 (Data)',
      '数据基线 (Baselines)',
      '知识库 (KB)',
      'Mock 沙盒',
      '应用设置 (App Settings)',
    ]);
  });

  test('Row 1 OpenApiDocView renders offline spec, toggles changed filter, and executes Try-It request', async () => {
    mount(<DataBackendPane />);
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
    expect(container?.querySelector('[data-db-cell-error="true"]')?.textContent).toContain('无效的数值格式');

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

  test('Row 3 FeatureDiagramHubView defaults to 流程图 with origin filter & node-to-chat, removes DSL button, and hides Case tree in 组件图 mode', async () => {
    useAppStudioStore.setState({ activeStageTab: 'spec' });
    mount(<AppStudioStage />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-case-tree="true"]')));

    expect(container?.querySelector('[data-feature-node="orders"]')).not.toBeNull();
    expect(container?.querySelector('[data-feature-node="coupons"]')).not.toBeNull();
    expect(container?.querySelector('[data-case-origin-filter-bar="true"]')).not.toBeNull();

    const caseTree = container?.querySelector('[data-case-tree="true"]');
    const caseItems = Array.from(caseTree?.querySelectorAll('[data-case-item]') ?? []);
    expect(caseItems.map((el) => el.getAttribute('data-case-item'))).toEqual([
      'apply_coupon_happy',
      'reject_expired_coupon',
    ]);
    expect(caseTree?.querySelectorAll('ul ul').length).toBe(0);

    expect(container?.querySelector('[data-case-vertical-svg="true"]')?.innerHTML).toContain('case-1');

    // Switch to 组件图 mode and verify DSL toggle is removed and Case tree is hidden
    const componentToggle = container?.querySelector('[data-diagram-mode="component"]');
    expect(componentToggle instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      componentToggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-component-c4-diagram="true"]')));
    expect(container?.querySelector('[data-case-tree="true"]')).toBeNull();
    expect(container?.querySelector('[data-c4-level="context"]')).toBeNull();
    expect(container?.querySelector('[data-c4-level="container"]')).toBeNull();
    const dslBtn = Array.from(container?.querySelectorAll('button') ?? []).find(
      (btn) => btn.textContent?.trim() === 'DSL' || btn.textContent?.trim() === '隐藏 DSL',
    );
    expect(dslBtn).toBeUndefined();

    // Switch back to 流程图 mode and verify Case selection, step click-to-chat, and source drawer
    const flowchartToggle = container?.querySelector('[data-diagram-mode="flowchart"]');
    await act(async () => {
      flowchartToggle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-case-tree="true"]')));

    const secondCaseBtn = container?.querySelector('[data-case-item="reject_expired_coupon"]');
    await act(async () => {
      secondCaseBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(
      () =>
        (container?.querySelector('[data-case-vertical-svg="true"]')?.innerHTML ?? '').includes('case-2'),
    );
    expect(container?.querySelector('[data-case-divergence="true"]')?.textContent).toContain('预期 422 校验错误');

    // Click a step to pin into Left Chat composer
    const firstStep = container?.querySelector('[data-case-step]');
    await act(async () => {
      firstStep?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container?.querySelector('[data-spec-pinned-hint="true"]')?.textContent).toContain('已引用到左侧对话');

    const openSourceBtn = container?.querySelector('[data-case-open-source="true"]');
    expect(openSourceBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      openSourceBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    const stageState = useAppStudioStageStore.getState();
    expect(stageState.codeDrawerOpen).toBe(true);
    expect(stageState.codeDrawerMode).toBe('file');
    expect(stageState.codeDrawerFilePath).toBe('qa/slices/cart-coupon/expired-coupon.case.yaml');
    expect(stageState.codeDrawerTargetDirectory).toBe('/workspace/.worktrees/shop-app/cart-coupon');

    const couponsFeatureBtn = container?.querySelector('[data-feature-node="coupons"]');
    await act(async () => {
      couponsFeatureBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(
      () =>
        mockState.diagramCalls.some((call) => call.featureId === 'coupons') &&
        (container?.querySelectorAll('[data-case-item]').length ?? 0) === 0,
    );
    expect(container?.textContent).toContain('当前 Feature 下暂无关联 Case');
  });

  test('Row 3 DataBaselinesView lists multiple baselines, opens profile drawer, restores baseline, and prepares a new baseline', async () => {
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
    expect(container?.querySelector('[data-baselines-init-notice="true"]')?.textContent).toContain('已封存基线');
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
        ?.querySelector('[data-data-backend-nav-item="settings"]')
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

    const startBtn = container?.querySelector('[data-devserver-start="true"]');
    await act(async () => {
      startBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(runnerCalls).toContain('run');
  });

  test('sanitizeInlineSvg uses DOM allowlist to block XSS bypasses while preserving valid vertical SVG', () => {
    expect(sanitizeInlineSvg('<svg/onload=alert(1)>')).toBe('');
    expect(sanitizeInlineSvg('</script ><svg onload="alert(1)"><rect width="10" height="10"/></svg>')).toBe('');

    const hostileSvg = [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" onload="alert(1)">',
      '<script>alert(2)</script>',
      '<foreignObject width="100" height="50"><div>injected</div></foreignObject>',
      '<style>@import url("https://evil.test/x.css");</style>',
      '<animate attributeName="href" values="javascript:alert(3)"/>',
      '<set attributeName="href" to="javascript:alert(4)"/>',
      '<use href="data:image/svg+xml;base64,PHN2Zy8+"/>',
      '<rect x="10" y="10" width="40" height="20" fill="x"onload="alert(5)"/>',
      '<a xlink:href="&#x6a;avascript:alert(6)"><text x="12" y="24">blocked</text></a>',
      '<a href="https://docs.example.com/trace"><text x="12" y="44">safe</text></a>',
      '</svg>',
    ].join('');

    const cleaned = sanitizeInlineSvg(hostileSvg);
    expect(cleaned).not.toBe('');
    expect(cleaned.toLowerCase()).not.toContain('javascript:');
    expect(cleaned.toLowerCase()).not.toContain('onload');

    const parsedClean = new DOMParser().parseFromString(cleaned, 'image/svg+xml');
    expect(parsedClean.querySelector('script, foreignObject, style, animate, set, use')).toBeNull();
    expect(parsedClean.documentElement?.hasAttribute('onload')).toBe(false);
    expect(parsedClean.querySelector('rect')?.hasAttribute('onload')).toBe(false);
    const anchors = Array.from(parsedClean.querySelectorAll('a'));
    expect(anchors.length).toBe(2);
    expect(anchors[0]?.hasAttribute('href')).toBe(false);
    expect(anchors[0]?.hasAttribute('xlink:href')).toBe(false);
    expect(anchors[1]?.getAttribute('href')).toBe('https://docs.example.com/trace');

    const validVerticalSvg = [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 260" width="680" height="260" role="img" aria-label="Vertical trace scenario sc-1">',
      '<defs>',
      '<pattern id="fda-grid-4" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M 4 0 L 0 0 0 4" fill="none" stroke="#e5e5e5" stroke-width="0.5"/></pattern>',
      '<marker id="fda-arrow-down" viewBox="0 0 10 10" refX="5" refY="8" markerWidth="7" markerHeight="7" orient="auto"><path d="M 1 1 L 5 8 L 9 1" fill="none" stroke="#737373" stroke-width="1.6"/></marker>',
      '</defs>',
      '<rect x="0" y="0" width="680" height="260" fill="url(#fda-grid-4)"/>',
      '<line x1="340" y1="96" x2="340" y2="126" stroke="#737373" stroke-width="1.5" marker-end="url(#fda-arrow-down)"/>',
      '<g data-step-id="s1" data-step-kind="api"><rect x="64" y="64" width="552" height="96" rx="6" fill="#ffffff" stroke="#16a34a" stroke-width="1.2"/><text x="80" y="90">POST /api/v1/orders</text></g>',
      '</svg>',
    ].join('');

    const sanitizedValid = sanitizeInlineSvg(validVerticalSvg);
    const parsedValid = new DOMParser().parseFromString(sanitizedValid, 'image/svg+xml');
    expect(parsedValid.querySelector('defs')).not.toBeNull();
    expect(parsedValid.querySelector('pattern#fda-grid-4')).not.toBeNull();
    expect(parsedValid.querySelector('marker#fda-arrow-down')).not.toBeNull();
    expect(parsedValid.querySelector('rect[fill="url(#fda-grid-4)"]')).not.toBeNull();
    expect(parsedValid.querySelector('line[marker-end="url(#fda-arrow-down)"]')).not.toBeNull();
    expect(parsedValid.querySelector('g[data-step-id="s1"]')).not.toBeNull();
  });

  test('buildComponentC4Layout keeps included c4_levels.py containers as group boxes rather than leaf nodes', () => {
    const realStyleDsl = `specification {
  element actor { style { shape person } }
  element system
  element container
  element datastore { style { shape storage } }
  element component
}
model {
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
  app.web -> app.api.orders "Calls HTTP API"
  app.web.ui_orders -> app.api.orders "Calls HTTP API"
  app.api.orders -> app.db "Accesses data"
  app.api.orders -> stripe_pay "Calls external"
}
views {
  view component {
    title "shop-app · Components"
    include app.web
    include app.web.ui_orders
    include app.api
    include app.api.orders
    include app.db
    include stripe_pay
  }
}`;

    const layout = buildComponentC4Layout(realStyleDsl);
    expect(layout.nodes.map((node) => node.id)).toEqual([
      'app.web.ui_orders',
      'app.api.orders',
      'app.db',
      'stripe_pay',
    ]);
    expect(layout.groups.map((group) => group.id)).toEqual(['app.web', 'app.api']);
    expect(layout.edges.some((edge) => edge.id === 'app.web->app.api.orders')).toBe(true);
    expect(layout.edges.some((edge) => edge.id === 'app.web.ui_orders->app.api.orders')).toBe(true);
  });

  test('OpenAPI Try-It blocks empty effectiveBaseUrl with inline error and component node strips file:line before openCodeDrawer', async () => {
    mockState.emptyPreviewTargets = true;
    mount(<DataBackendPane />);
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
    await waitForCondition(() => Boolean(container?.querySelector('[data-diagram-mode="component"]')));
    await act(async () => {
      container?.querySelector('[data-diagram-mode="component"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-c4-component-node="stripe_pay"]')));

    await act(async () => {
      container?.querySelector('[data-c4-component-node="stripe_pay"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const drawerState = useAppStudioStageStore.getState();
    expect(drawerState.codeDrawerOpen).toBe(true);
    expect(drawerState.codeDrawerFilePath).toBe('backend/app/outbounds.py');
  });

  test('seed0 reset resets pagination offset to 0, stale component diagrams do not flash, and workspace switch resets local state', async () => {
    mockState.totalOrderCount = 30;
    mount(<DataBackendPane initialSection="database" />);
    await flushMicrotasks();

    await waitForCondition(() => Boolean(container?.querySelector('[data-db-cell="1:status"]')));
    const nextPageBtn = Array.from(container?.querySelectorAll('button') ?? []).find((btn) =>
      btn.textContent?.includes('下一页'),
    );
    expect(nextPageBtn instanceof HTMLButtonElement).toBe(true);
    await act(async () => {
      nextPageBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => mockState.rowCalls.some((call) => call.offset === 25));

    await act(async () => {
      container?.querySelector('[data-db-reset-seed0="true"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(
      () =>
        mockState.resetBaselineCalls.length === 1 &&
        mockState.rowCalls.at(-1)?.offset === 0 &&
        (container?.textContent ?? '').includes('1-2 / 30'),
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
    expect(container?.querySelector('[data-db-cell-error="true"]')?.textContent).toContain('无效的数值格式');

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
    await waitForCondition(() => Boolean(container?.querySelector('[data-diagram-mode="component"]')));
    await act(async () => {
      container?.querySelector('[data-diagram-mode="component"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-c4-component-node="app.api.orders"]')));

    mockState.stallCouponsDiagram = true;
    await act(async () => {
      container?.querySelector('[data-feature-node="coupons"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flushMicrotasks();
    expect(container?.querySelector('[data-c4-component-node="app.api.orders"]')).toBeNull();
    expect(container?.textContent).toContain('正在编译 Component 组件图');

    await act(async () => {
      mockState.releaseCouponsDiagram?.();
      mockState.releaseCouponsDiagram = null;
    });
    await waitForCondition(() => Boolean(container?.querySelector('[data-c4-component-node="app.api.coupons"]')));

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
      container?.querySelector('[data-data-backend-nav-item="settings"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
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

    mount(<DataBackendPane initialSection="settings" />);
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
});
