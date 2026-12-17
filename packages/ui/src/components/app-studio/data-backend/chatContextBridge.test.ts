import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  studioComponentsSchema,
  type StudioComponentItemV1,
} from '@/lib/app-studio/apiSchemas';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import {
  attachContextToChat,
  buildComponentDraftPayload,
  buildOpenApiDraftPayload,
  buildTableDraftPayload,
  stripLineSuffix,
} from './chatContextBridge';

const SAMPLE_HTTP_ITEM: StudioComponentItemV1 = {
  id: 'outbound:http:payment_charge',
  kind: 'http',
  operation: 'post',
  direction: 'outbound',
  target: 'https://api.stripe.com/v1/charges',
  source_file: 'app/services/payment.py',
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
  code_snippet: 'async def charge_order(order_id: str):\n    return await client.post("/v1/charges")',
  snippet_start_line: 41,
  mock_binding: {
    binding_key: 'payment_charge',
    def_ref: 'outbound:http:payment_charge',
    enabled: true,
    method: 'POST',
    url_pattern: 'https://api.stripe.com/v1/charges',
    base_url_env: 'PAYMENT_BASE_URL',
    smtp_host_env: 'SMTP_HOST',
    smtp_port_env: 'SMTP_PORT',
    default_status: 200,
    default_behavior: 'status_200',
    latency_ms: 15,
    default_response: { charge_id: 'ch_123', paid: true },
    response_fields: [
      { name: 'charge_id', type: 'string', sample: 'ch_123' },
      { name: 'paid', type: 'boolean', sample: 'true' },
    ],
  },
};

const SAMPLE_EMAIL_ITEM: StudioComponentItemV1 = {
  id: 'outbound:email:order_receipt',
  kind: 'email',
  operation: 'send',
  direction: 'outbound',
  target: 'receipt_template',
  source_file: 'app/services/mailer.py',
  line: 18,
  explicit: true,
  business_name: '订单回执邮件',
  description: '发送支付成功邮件',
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
  code_snippet: '',
  snippet_start_line: 1,
  mock_binding: {
    binding_key: 'order_receipt',
    def_ref: 'outbound:email:order_receipt',
    enabled: true,
    method: '*',
    url_pattern: '',
    base_url_env: '',
    smtp_host_env: 'SMTP_HOST',
    smtp_port_env: 'SMTP_PORT',
    default_status: 250,
    default_behavior: 'accept_250',
    latency_ms: 0,
    default_response: {},
    response_fields: [],
  },
};

const SAMPLE_MQ_ITEM: StudioComponentItemV1 = {
  id: 'outbound:mq:order_created',
  kind: 'mq',
  operation: 'publish',
  direction: 'publish',
  target: 'rabbitmq',
  source_file: 'app/events.py',
  line: 25,
  explicit: true,
  business_name: '订单创建事件',
  description: '广播新订单事件',
  role: 'event_bus',
  key_template: '',
  effective_key_template: '',
  topic: 'order.created',
  effective_topic: 'order.created',
  payload_model: 'OrderCreatedEvent',
  payload_fields: [
    {
      name: 'order_id',
      type: 'str',
      required: true,
      default: null,
      constraints: ['min_length=1'],
    },
    {
      name: 'amount',
      type: 'int',
      required: true,
      default: null,
      constraints: ['gt=0'],
    },
  ],
  url_pattern: '',
  effective_url_pattern: '',
  base_url_env: '',
  enclosing_symbol: 'emit_order_created',
  code_snippet: 'await producer.publish("order.created", event)',
  snippet_start_line: 24,
  mock_binding: null,
};

const SAMPLE_REDIS_ITEM: StudioComponentItemV1 = {
  id: 'outbound:redis:order_lock',
  kind: 'redis',
  operation: 'set',
  direction: 'write',
  target: 'lock:order:{id}',
  source_file: 'app/cache.py',
  line: 12,
  explicit: false,
  business_name: '订单幂等锁',
  description: '',
  role: 'distributed_lock',
  key_template: 'lock:order:{id}',
  effective_key_template: 'lock:order:{id}',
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
};

const SAMPLE_STORAGE_ITEM: StudioComponentItemV1 = {
  id: 'outbound:storage:invoice_pdf',
  kind: 'storage',
  operation: 'put_object',
  direction: 'write',
  target: 's3://invoices/{year}/{order_id}.pdf',
  source_file: 'app/storage.py',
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
  snippet_start_line: 31,
  mock_binding: null,
};

describe('studioComponentsSchema', () => {
  test('parses all five component kinds with mock_binding, payload_fields, and response_fields', () => {
    const parsed = studioComponentsSchema.parse({
      schema_version: '1',
      source_digest: 'a'.repeat(64),
      egress_guard: 'block_unmocked',
      sandbox_enabled: true,
      counts: {
        http: 1,
        email: 1,
        mq: 1,
        redis: 1,
        storage: 1,
      },
      items: [
        SAMPLE_HTTP_ITEM,
        SAMPLE_EMAIL_ITEM,
        SAMPLE_MQ_ITEM,
        SAMPLE_REDIS_ITEM,
        SAMPLE_STORAGE_ITEM,
      ],
    });

    expect(parsed.schema_version).toBe('1');
    expect(parsed.egress_guard).toBe('block_unmocked');
    expect(parsed.sandbox_enabled).toBe(true);
    expect(parsed.counts).toEqual({ http: 1, email: 1, mq: 1, redis: 1, storage: 1 });
    expect(parsed.items).toHaveLength(5);
    expect(parsed.items[0]?.mock_binding?.response_fields).toEqual([
      { name: 'charge_id', type: 'string', sample: 'ch_123' },
      { name: 'paid', type: 'boolean', sample: 'true' },
    ]);
    expect(parsed.items[2]?.payload_fields).toHaveLength(2);
    expect(parsed.items[2]?.payload_fields[1]).toEqual({
      name: 'amount',
      type: 'int',
      required: true,
      default: null,
      constraints: ['gt=0'],
    });
  });
});

describe('stripLineSuffix', () => {
  test('strips trailing :line and :line:col suffixes cleanly', () => {
    expect(stripLineSuffix('app/events.py:25')).toBe('app/events.py');
    expect(stripLineSuffix('app/events.py:25:4')).toBe('app/events.py');
    expect(stripLineSuffix('  app/events.py:25:4  ')).toBe('app/events.py');
    expect(stripLineSuffix('app/events.py')).toBe('app/events.py');
  });
});

describe('draft payload builders', () => {
  test('buildComponentDraftPayload covers item-level and field-level across all kinds', () => {
    const httpItemDraft = buildComponentDraftPayload(SAMPLE_HTTP_ITEM);
    expect(httpItemDraft.fileLabel).toContain('外部 HTTP');
    expect(httpItemDraft.fileLabel).toContain('POST');
    expect(httpItemDraft.fileLabel).toContain('https://api.stripe.com/v1/charges');
    expect(httpItemDraft.startLine).toBe(42);
    expect(httpItemDraft.endLine).toBe(42);
    expect(httpItemDraft.language).toBe('python');
    expect(httpItemDraft.codeLines.join('\n')).toContain('outbound:http:payment_charge');
    expect(httpItemDraft.codeLines.join('\n')).toContain('app/services/payment.py:42');
    expect(httpItemDraft.codeLines.join('\n')).toContain('charge_order');
    expect(httpItemDraft.codeLines.join('\n')).toContain('client.post("/v1/charges")');

    const httpFieldDraft = buildComponentDraftPayload(SAMPLE_HTTP_ITEM, {
      name: 'charge_id',
      type: 'string',
      sample: 'ch_123',
    });
    expect(httpFieldDraft.fileLabel).toContain('字段 charge_id');
    expect(httpFieldDraft.codeLines.join('\n')).toContain('selected_field: charge_id');
    expect(httpFieldDraft.codeLines.join('\n')).toContain('field_sample: ch_123');

    const mqFieldDraft = buildComponentDraftPayload(SAMPLE_MQ_ITEM, {
      name: 'amount',
      type: 'int',
      required: true,
    });
    expect(mqFieldDraft.fileLabel).toContain('消息队列');
    expect(mqFieldDraft.fileLabel).toContain('order.created');
    expect(mqFieldDraft.fileLabel).toContain('字段 amount');
    expect(mqFieldDraft.codeLines.join('\n')).toContain('payload_model: OrderCreatedEvent');
    expect(mqFieldDraft.codeLines.join('\n')).toContain('selected_field: amount');

    const emailDraft = buildComponentDraftPayload(SAMPLE_EMAIL_ITEM);
    expect(emailDraft.fileLabel).toContain('邮件');
    expect(emailDraft.language).toBe('yaml');
    expect(emailDraft.codeLines.join('\n')).toContain('smtp_host_env: SMTP_HOST');

    const redisDraft = buildComponentDraftPayload(SAMPLE_REDIS_ITEM);
    expect(redisDraft.fileLabel).toContain('Redis');
    expect(redisDraft.fileLabel).toContain('lock:order:{id}');

    const storageDraft = buildComponentDraftPayload(SAMPLE_STORAGE_ITEM);
    expect(storageDraft.fileLabel).toContain('对象存储');
    expect(storageDraft.fileLabel).toContain('s3://invoices/{year}/{order_id}.pdf');

    const normalizedSourceDraft = buildComponentDraftPayload({
      ...SAMPLE_MQ_ITEM,
      source_file: 'backend/app/events.py:25',
      line: 25,
    });
    expect(normalizedSourceDraft.codeLines).toContain('source: backend/app/events.py:25');
    expect(normalizedSourceDraft.codeLines.join('\n')).not.toContain('events.py:25:25');
  });

  test('buildOpenApiDraftPayload formats endpoint and optional field metadata', () => {
    const endpointDraft = buildOpenApiDraftPayload({
      method: 'post',
      path: '/api/v1/orders',
      summary: '创建订单',
    });
    expect(endpointDraft.fileLabel).toBe('API · POST /api/v1/orders');
    expect(endpointDraft.language).toBe('yaml');
    expect(endpointDraft.codeLines.join('\n')).toContain('summary: 创建订单');

    const fieldDraft = buildOpenApiDraftPayload(
      { method: 'post', path: '/api/v1/orders' },
      { name: 'coupon_code', type: 'string', required: false },
    );
    expect(fieldDraft.fileLabel).toBe('API · POST /api/v1/orders · 字段 coupon_code');
    expect(fieldDraft.codeLines.join('\n')).toContain('selected_field: coupon_code');
    expect(fieldDraft.codeLines.join('\n')).toContain('field_required: false');
  });

  test('buildTableDraftPayload formats table and optional column metadata', () => {
    const tableDraft = buildTableDraftPayload('orders');
    expect(tableDraft.fileLabel).toBe('数据表 · orders');
    expect(tableDraft.codeLines).toContain('table: orders');

    const columnDraft = buildTableDraftPayload('orders', {
      name: 'coupon_id',
      type: 'integer',
      nullable: true,
      primaryKey: false,
      foreignKey: 'coupons.id',
    });
    expect(columnDraft.fileLabel).toBe('数据表 · orders.coupon_id');
    expect(columnDraft.codeLines.join('\n')).toContain('column: coupon_id');
    expect(columnDraft.codeLines.join('\n')).toContain('foreign_key: coupons.id');
  });
});

describe('attachContextToChat', () => {
  const targetDir = '/workspace/shop-app';

  beforeEach(() => {
    useInputStore.getState().setComposerAddress(null);
    useInputStore.getState().setPendingInputText(null);
    useInlineCommentDraftStore.getState().clearDrafts({ directory: targetDir, sessionKey: 'draft' });
    useInlineCommentDraftStore
      .getState()
      .clearDrafts({ directory: targetDir, sessionKey: 'sess-active-1' });
  });

  afterEach(() => {
    useInputStore.getState().setComposerAddress(null);
    useInputStore.getState().setPendingInputText(null);
    useInlineCommentDraftStore.getState().clearDrafts({ directory: targetDir, sessionKey: 'draft' });
    useInlineCommentDraftStore
      .getState()
      .clearDrafts({ directory: targetDir, sessionKey: 'sess-active-1' });
  });

  test('attaches draft to fallback { directory, sessionKey: "draft" } without mutating pendingInputText', () => {
    useInputStore.getState().setPendingInputText('existing user input');
    const payload = buildComponentDraftPayload(SAMPLE_MQ_ITEM, {
      name: 'amount',
      type: 'int',
      required: true,
    });

    const confirmation = attachContextToChat(targetDir, payload);

    expect(confirmation).toBe(`已引用到左侧对话：${payload.fileLabel}`);
    expect(useInputStore.getState().pendingInputText).toBe('existing user input');

    const drafts = useInlineCommentDraftStore
      .getState()
      .getDrafts({ directory: targetDir, sessionKey: 'draft' });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.source).toBe('plan');
    expect(drafts[0]?.fileLabel).toBe(payload.fileLabel);
    expect(drafts[0]?.startLine).toBe(25);
    expect(drafts[0]?.endLine).toBe(25);
    expect(drafts[0]?.language).toBe('python');
    expect(drafts[0]?.text).toBe('');
    expect(drafts[0]?.code).toContain('order.created');
  });

  test('attaches draft to active composerAddress.inline when present without mutating pendingInputText', () => {
    const activeInline = { directory: targetDir, sessionKey: 'sess-active-1' };
    useInputStore.getState().setComposerAddress({ inline: activeInline, attachments: null });
    useInputStore.getState().setPendingInputText(null);

    const payload = buildTableDraftPayload('orders', {
      name: 'status',
      type: 'varchar',
      nullable: false,
    });

    const confirmation = attachContextToChat(targetDir, payload);

    expect(confirmation).toBe(`已引用到左侧对话：${payload.fileLabel}`);
    expect(useInputStore.getState().pendingInputText).toBeNull();

    const activeDrafts = useInlineCommentDraftStore.getState().getDrafts(activeInline);
    expect(activeDrafts).toHaveLength(1);
    expect(activeDrafts[0]?.fileLabel).toBe('数据表 · orders.status');

    const fallbackDrafts = useInlineCommentDraftStore
      .getState()
      .getDrafts({ directory: targetDir, sessionKey: 'draft' });
    expect(fallbackDrafts).toHaveLength(0);
  });
});
