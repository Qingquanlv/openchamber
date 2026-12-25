import React from 'react';
import { z } from 'zod';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { StudioSettingsSection } from './StudioQueryBody';
import { useAppSettingsRuntime } from '@/hooks/useAppStudioDataBackend';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import {
  egressGuardModeSchema,
  mockSandboxConfigSchema,
  outboundBindingKindSchema,
  type EgressGuardMode,
  type JsonValue,
  type MockSandboxConfigV1,
  type OutboundBindingKind,
  type OutboundBindingV1,
} from '@/lib/app-studio/apiSchemas';
import { cn } from '@/lib/utils';
import { loadedStudioSettings, useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';

interface MockSandboxViewProps {
  targetDirectory: string;
}

const outboundDefSchema = z.object({
  id: z.string(),
  kind: z.string().default('http'),
  operation: z.string().default('call'),
  target: z.string().default(''),
  source_file: z.string().default(''),
  line: z.number().optional(),
});

const webhookDeliverySchema = z.object({
  attempt: z.number().default(1),
  target_url: z.string().default(''),
  status_code: z.number().default(0),
  body: z.string().default(''),
});

const jsonScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([jsonScalarSchema, z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema)]),
);
const jsonObjectSchema = z.record(z.string(), jsonValueSchema);

interface BindingDraft {
  def_ref: string;
  kind: OutboundBindingKind;
  method: string;
  url_pattern: string;
  base_url_env: string;
  path: string;
  smtp_host_env: string;
  smtp_port_env: string;
  default_status: number;
  latency_ms: string;
  default_behavior: string;
  default_response_text: string;
}

interface CustomBindingEntry {
  key: string;
  draft: BindingDraft;
}

const HTTP_METHODS = ['*', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const HTTP_BEHAVIORS = [
  { value: 'status_200', label: '返回 200 默认响应 (status_200)' },
  { value: 'status_500', label: '返回 500 服务端错误 (status_500)' },
  { value: 'timeout', label: '模拟超时 (timeout)' },
] as const;
const SMTP_BEHAVIORS = [
  { value: 'accept', label: '接收邮件 (accept)' },
  { value: 'reject_550', label: '拒绝投递 550 (reject_550)' },
  { value: 'timeout', label: '模拟超时 (timeout)' },
] as const;
const BINDING_KINDS: Array<{ value: OutboundBindingKind; label: string }> = [
  { value: 'http', label: 'HTTP / Webhook' },
  { value: 'email', label: 'SMTP / Email' },
  { value: 'mq', label: 'MQ / Queue' },
  { value: 'storage', label: 'Object Storage' },
  { value: 'redis', label: 'Redis' },
  { value: 'db', label: 'Database' },
];

function normalizeBindingKind(raw: string): OutboundBindingKind {
  const parsed = outboundBindingKindSchema.safeParse(raw);
  return parsed.success ? parsed.data : 'http';
}

function bindingToDraft(id: string, binding: OutboundBindingV1): BindingDraft {
  const responseKeys = Object.keys(binding.default_response ?? {});
  return {
    def_ref: binding.def_ref || id,
    kind: binding.kind,
    method: binding.method || '*',
    url_pattern: binding.url_pattern || '',
    base_url_env: binding.base_url_env || '',
    path: binding.path || '',
    smtp_host_env: binding.smtp_host_env || 'SMTP_HOST',
    smtp_port_env: binding.smtp_port_env || 'SMTP_PORT',
    default_status: binding.default_status ?? 200,
    latency_ms: String(binding.latency_ms ?? 0),
    default_behavior:
      binding.default_behavior || (binding.kind === 'email' ? 'accept' : 'status_200'),
    default_response_text:
      responseKeys.length > 0 ? JSON.stringify(binding.default_response, null, 2) : '{}',
  };
}

function defaultDraftForOutbound(
  id: string,
  kindRaw: string,
  target: string,
  fallbackStatus: number,
): BindingDraft {
  const kind = normalizeBindingKind(kindRaw);
  return {
    def_ref: id,
    kind,
    method: '*',
    url_pattern: kind === 'email' ? '' : target,
    base_url_env: '',
    path: '',
    smtp_host_env: 'SMTP_HOST',
    smtp_port_env: 'SMTP_PORT',
    default_status: fallbackStatus,
    latency_ms: '0',
    default_behavior: kind === 'email' ? 'accept' : 'status_200',
    default_response_text: '{}',
  };
}

function applyKindChange(draft: BindingDraft, nextKind: OutboundBindingKind): BindingDraft {
  if (nextKind === 'email') {
    const nextBehavior =
      draft.default_behavior === 'accept' ||
      draft.default_behavior === 'reject_550' ||
      draft.default_behavior === 'timeout'
        ? draft.default_behavior
        : 'accept';
    return {
      ...draft,
      kind: nextKind,
      smtp_host_env: draft.smtp_host_env || 'SMTP_HOST',
      smtp_port_env: draft.smtp_port_env || 'SMTP_PORT',
      default_behavior: nextBehavior,
    };
  }
  const nextBehavior =
    draft.default_behavior === 'status_200' ||
    draft.default_behavior === 'status_500' ||
    draft.default_behavior === 'timeout'
      ? draft.default_behavior
      : 'status_200';
  return {
    ...draft,
    kind: nextKind,
    default_behavior: nextBehavior,
  };
}

const MockSandboxContent: React.FC<MockSandboxViewProps> = ({ targetDirectory }) => {
  const settings = useAppStudioStageStore((state) => state.settingsByDir[targetDirectory]);
  const settingsStatus = useAppStudioStageStore((state) => state.settingsStatusByDir[targetDirectory]);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  useAppSettingsRuntime({
    enabled: true,
    targetDirectory,
  });

  const [mockEnabledDraft, setMockEnabledDraft] = React.useState<boolean | null>(null);
  const [egressGuardDraft, setEgressGuardDraft] = React.useState<EgressGuardMode | null>(null);
  const [egressAllowlistDraft, setEgressAllowlistDraft] = React.useState<string | null>(null);
  const [mockStatusDraft, setMockStatusDraft] = React.useState<string | null>(null);
  const [mockLatencyDraft, setMockLatencyDraft] = React.useState<string | null>(null);
  const [disabledOutboundDraft, setDisabledOutboundDraft] = React.useState<{
    [id: string]: boolean;
  } | null>(null);
  const [bindingDraftsById, setBindingDraftsById] = React.useState<{
    [id: string]: BindingDraft;
  }>({});
  const [customBindingsDraft, setCustomBindingsDraft] = React.useState<
    CustomBindingEntry[] | null
  >(null);
  const [expandedRows, setExpandedRows] = React.useState<{ [rowKey: string]: boolean }>({});
  const customCounterRef = React.useRef(1);
  const [savingMock, setSavingMock] = React.useState(false);
  const [mockNotice, setMockNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

  const [webhookUrl, setWebhookUrl] = React.useState('http://127.0.0.1:8000/api/v1/webhooks/mock');
  const [webhookPayload, setWebhookPayload] = React.useState(
    '{\n  "event": "payment_intent.succeeded",\n  "id": "evt_mock_001"\n}',
  );
  const [webhookCount, setWebhookCount] = React.useState('1');
  const [webhookConcurrent, setWebhookConcurrent] = React.useState(false);
  const [sendingWebhook, setSendingWebhook] = React.useState(false);
  const [webhookError, setWebhookError] = React.useState<string | null>(null);
  const [deliveries, setDeliveries] = React.useState<Array<z.infer<typeof webhookDeliverySchema>>>(
    [],
  );

  const parsedOutbounds = React.useMemo(() => {
    const out: Array<z.infer<typeof outboundDefSchema>> = [];
    for (const raw of settings?.outbounds ?? []) {
      const res = outboundDefSchema.safeParse(raw);
      if (res.success) out.push(res.data);
    }
    return out;
  }, [settings?.outbounds]);

  const detectedOutboundIds = React.useMemo(
    () => new Set(parsedOutbounds.map((ob) => ob.id)),
    [parsedOutbounds],
  );

  const serverSandbox = React.useMemo((): MockSandboxConfigV1 => {
    const parsed = mockSandboxConfigSchema.safeParse(settings?.mock_sandbox ?? {});
    return parsed.success ? parsed.data : mockSandboxConfigSchema.parse({});
  }, [settings?.mock_sandbox]);

  const effectiveMockEnabled = mockEnabledDraft ?? serverSandbox.enabled;
  const effectiveEgressGuard = egressGuardDraft ?? serverSandbox.egress_guard;
  const effectiveEgressAllowlist =
    egressAllowlistDraft ?? serverSandbox.egress_allowlist.join(', ');
  const effectiveMockStatus = mockStatusDraft ?? String(serverSandbox.default_status);
  const effectiveMockLatency = mockLatencyDraft ?? String(serverSandbox.latency_ms);
  const effectiveDisabledOutbounds = React.useMemo(() => {
    if (disabledOutboundDraft) return disabledOutboundDraft;
    const map: { [id: string]: boolean } = {};
    for (const id of serverSandbox.disabled_ids) {
      map[id] = true;
    }
    return map;
  }, [disabledOutboundDraft, serverSandbox.disabled_ids]);

  const effectiveCustomBindings = React.useMemo((): CustomBindingEntry[] => {
    if (customBindingsDraft !== null) return customBindingsDraft;
    const entries: CustomBindingEntry[] = [];
    for (const [id, binding] of Object.entries(serverSandbox.bindings)) {
      if (!detectedOutboundIds.has(id)) {
        entries.push({
          key: `persisted:${id}`,
          draft: bindingToDraft(id, binding),
        });
      }
    }
    return entries;
  }, [customBindingsDraft, serverSandbox.bindings, detectedOutboundIds]);

  const getDetectedBindingDraft = (ob: z.infer<typeof outboundDefSchema>): BindingDraft => {
    const localDraft = bindingDraftsById[ob.id];
    if (localDraft) return localDraft;
    const persisted = serverSandbox.bindings[ob.id];
    if (persisted) return bindingToDraft(ob.id, persisted);
    return defaultDraftForOutbound(ob.id, ob.kind, ob.target, serverSandbox.default_status);
  };

  const updateDetectedBindingDraft = (
    ob: z.infer<typeof outboundDefSchema>,
    updater: (current: BindingDraft) => BindingDraft,
  ) => {
    setBindingDraftsById((prev) => {
      const base =
        prev[ob.id] ??
        (serverSandbox.bindings[ob.id]
          ? bindingToDraft(ob.id, serverSandbox.bindings[ob.id])
          : defaultDraftForOutbound(ob.id, ob.kind, ob.target, serverSandbox.default_status));
      return {
        ...prev,
        [ob.id]: updater(base),
      };
    });
  };

  const handleAddCustomBinding = () => {
    const nextKey = `custom-${customCounterRef.current}`;
    customCounterRef.current += 1;
    const newEntry: CustomBindingEntry = {
      key: nextKey,
      draft: defaultDraftForOutbound('', 'http', '', serverSandbox.default_status),
    };
    setCustomBindingsDraft((prev) => [...(prev ?? effectiveCustomBindings), newEntry]);
    setExpandedRows((prev) => ({ ...prev, [nextKey]: true }));
  };

  const updateCustomBindingEntry = (
    entryKey: string,
    updater: (current: BindingDraft) => BindingDraft,
  ) => {
    setCustomBindingsDraft((prev) => {
      const list = prev ?? effectiveCustomBindings;
      return list.map((item) =>
        item.key === entryKey ? { ...item, draft: updater(item.draft) } : item,
      );
    });
  };

  const handleRemoveCustomBinding = (entryKey: string) => {
    setCustomBindingsDraft((prev) => {
      const list = prev ?? effectiveCustomBindings;
      return list.filter((item) => item.key !== entryKey);
    });
  };

  const handleSaveMockSandbox = async () => {
    if (!settings || settingsStatus !== 'loaded') return;
    setSavingMock(true);
    setMockNotice(null);

    const parsedStatus = Number.parseInt(effectiveMockStatus.trim(), 10);
    const clampedStatus = Number.isFinite(parsedStatus)
      ? Math.min(599, Math.max(100, parsedStatus))
      : 200;
    const parsedLatency = Number.parseInt(effectiveMockLatency.trim(), 10);
    const clampedLatency =
      Number.isFinite(parsedLatency) && parsedLatency >= 0 ? parsedLatency : 0;

    const disabledIds = Object.entries(effectiveDisabledOutbounds)
      .filter(([, disabled]) => disabled)
      .map(([id]) => id);

    const allowlist = effectiveEgressAllowlist
      .split(/[,\n]/)
      .map((item) => item.trim())
      .filter(Boolean);

    const serializedBindings: { [id: string]: OutboundBindingV1 } = {};

    const serializeDraft = (
      bindingId: string,
      draft: BindingDraft,
    ): { ok: true; value: OutboundBindingV1 } | { ok: false; error: string } => {
      let parsedResponse: { [key: string]: JsonValue } = {};
      if (draft.kind !== 'email') {
        const rawText = draft.default_response_text.trim();
        if (rawText) {
          try {
            const rawJson: unknown = JSON.parse(rawText);
            const checked = jsonObjectSchema.safeParse(rawJson);
            if (!checked.success) {
              return {
                ok: false,
                error: `出站绑定 ${bindingId} 的默认响应必须是合法 JSON 对象。`,
              };
            }
            parsedResponse = checked.data;
          } catch {
            return {
              ok: false,
              error: `出站绑定 ${bindingId} 的默认响应 JSON 格式无效。`,
            };
          }
        }
      }

      const bindingLatency = Number.parseInt(draft.latency_ms.trim(), 10);
      const clampedBindingLatency =
        Number.isFinite(bindingLatency) && bindingLatency >= 0 ? bindingLatency : 0;
      const bindingStatus =
        draft.default_behavior === 'status_500'
          ? 500
          : draft.default_behavior === 'status_200'
            ? 200
            : draft.default_behavior === 'timeout'
              ? 504
              : Math.min(599, Math.max(100, draft.default_status || clampedStatus));

      return {
        ok: true,
        value: {
          def_ref: bindingId,
          kind: draft.kind,
          method: draft.method || '*',
          url_pattern: draft.url_pattern.trim(),
          base_url_env: draft.base_url_env.trim(),
          path: draft.path.trim(),
          smtp_host_env: draft.smtp_host_env.trim() || 'SMTP_HOST',
          smtp_port_env: draft.smtp_port_env.trim() || 'SMTP_PORT',
          enabled: !effectiveDisabledOutbounds[bindingId],
          default_status: bindingStatus,
          latency_ms: clampedBindingLatency,
          default_behavior:
            draft.default_behavior || (draft.kind === 'email' ? 'accept' : 'status_200'),
          default_response: parsedResponse,
        },
      };
    };

    const detectedIdsToSave = new Set<string>([
      ...Object.keys(bindingDraftsById),
      ...Object.keys(serverSandbox.bindings).filter((id) => detectedOutboundIds.has(id)),
    ]);

    for (const id of detectedIdsToSave) {
      const ob = parsedOutbounds.find((item) => item.id === id);
      const draft =
        bindingDraftsById[id] ??
        (serverSandbox.bindings[id]
          ? bindingToDraft(id, serverSandbox.bindings[id])
          : ob
            ? defaultDraftForOutbound(ob.id, ob.kind, ob.target, clampedStatus)
            : null);
      if (!draft) continue;
      const result = serializeDraft(id, draft);
      if (!result.ok) {
        setMockNotice({ ok: false, text: result.error });
        setSavingMock(false);
        return;
      }
      serializedBindings[id] = result.value;
    }

    for (const custom of effectiveCustomBindings) {
      const bindingId = custom.draft.def_ref.trim();
      if (!bindingId) {
        setMockNotice({ ok: false, text: '自定义出站绑定的 ID (def_ref) 不能为空。' });
        setSavingMock(false);
        return;
      }
      const result = serializeDraft(bindingId, custom.draft);
      if (!result.ok) {
        setMockNotice({ ok: false, text: result.error });
        setSavingMock(false);
        return;
      }
      serializedBindings[bindingId] = result.value;
    }

    const mockSandbox: MockSandboxConfigV1 = {
      schema_version: '1',
      enabled: effectiveMockEnabled,
      egress_guard: effectiveEgressGuard,
      egress_allowlist: allowlist,
      default_status: clampedStatus,
      latency_ms: clampedLatency,
      disabled_ids: disabledIds,
      bindings: serializedBindings,
    };

    try {
      const updated = await appStudioApi.updateSettings({
        targetDir: targetDirectory,
        mockSandbox,
      });
      useAppStudioStageStore.setState((state) => loadedStudioSettings(state, targetDirectory, updated));
      setMockEnabledDraft(null);
      setEgressGuardDraft(null);
      setEgressAllowlistDraft(null);
      setMockStatusDraft(null);
      setMockLatencyDraft(null);
      setDisabledOutboundDraft(null);
      setBindingDraftsById({});
      setCustomBindingsDraft(null);
      setMockNotice({ ok: true, text: 'Mock 沙盒策略已保存至 .fda/deployment.yaml。' });
    } catch (err) {
      setMockNotice({
        ok: false,
        text: err instanceof Error ? err.message : '保存 Mock 沙盒配置失败',
      });
    } finally {
      setSavingMock(false);
    }
  };

  const handleTriggerWebhook = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSendingWebhook(true);
    setWebhookError(null);
    let parsedPayload: { [key: string]: JsonValue } = {};
    try {
      const rawJson = JSON.parse(webhookPayload || '{}');
      const checked = jsonObjectSchema.safeParse(rawJson);
      if (!checked.success) {
        setWebhookError('Webhook Payload 必须是合法 JSON 对象。');
        setSendingWebhook(false);
        return;
      }
      parsedPayload = checked.data;
    } catch {
      setWebhookError('Webhook Payload 不是合法 JSON 格式。');
      setSendingWebhook(false);
      return;
    }

    const countVal = Math.min(10, Math.max(1, Number.parseInt(webhookCount, 10) || 1));
    try {
      const res = await appStudioApi.updateSettings({
        targetDir: targetDirectory,
        webhookTrigger: {
          target_url: webhookUrl.trim(),
          payload: parsedPayload,
          count: countVal,
          concurrent: webhookConcurrent,
        },
      });
      useAppStudioStageStore.setState((state) => loadedStudioSettings(state, targetDirectory, res));
      const nextDeliveries: Array<z.infer<typeof webhookDeliverySchema>> = [];
      for (const rawDelivery of res.webhook_deliveries ?? []) {
        const parsed = webhookDeliverySchema.safeParse(rawDelivery);
        if (parsed.success) nextDeliveries.push(parsed.data);
      }
      setDeliveries(nextDeliveries);
    } catch (err) {
      setWebhookError(err instanceof Error ? err.message : '触发模拟回调失败');
    } finally {
      setSendingWebhook(false);
    }
  };

  const handleOpenOutboundSource = (rawSourceFile: string) => {
    const cleanedPath = rawSourceFile.trim().replace(/(?::\d+)+$/, '');
    if (!cleanedPath) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleanedPath,
      targetDirectory,
    });
  };

  const renderBindingFields = (
    draft: BindingDraft,
    onChange: (updater: (current: BindingDraft) => BindingDraft) => void,
    options?: { editableIdentity?: boolean },
  ) => {
    const isSmtp = draft.kind === 'email';
    return (
      <div className="mt-2 flex flex-col gap-2 border-t border-border/50 pt-2 text-[0.6875rem]">
        {options?.editableIdentity ? (
          <div className="grid grid-cols-1 gap-2 @[480px]/sandbox:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">出站标识 (def_ref)</span>
              <input
                type="text"
                data-mock-binding-id="true"
                placeholder="outbound:email:welcome"
                value={draft.def_ref}
                onChange={(event) => {
                  const val = event.target.value;
                  onChange((cur) => ({ ...cur, def_ref: val }));
                }}
                className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">协议类型 (kind)</span>
              <select
                data-mock-binding-kind="true"
                value={draft.kind}
                onChange={(event) => {
                  const nextKind = normalizeBindingKind(event.target.value);
                  onChange((cur) => applyKindChange(cur, nextKind));
                }}
                className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
              >
                {BINDING_KINDS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        {isSmtp ? (
          <div className="grid grid-cols-1 gap-2 @[480px]/sandbox:grid-cols-2 @[840px]/sandbox:grid-cols-4">
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">SMTP Host 环境变量</span>
              <input
                type="text"
                data-mock-binding-smtp-host-env="true"
                value={draft.smtp_host_env}
                onChange={(event) => {
                  const val = event.target.value;
                  onChange((cur) => ({ ...cur, smtp_host_env: val }));
                }}
                className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">SMTP Port 环境变量</span>
              <input
                type="text"
                data-mock-binding-smtp-port-env="true"
                value={draft.smtp_port_env}
                onChange={(event) => {
                  const val = event.target.value;
                  onChange((cur) => ({ ...cur, smtp_port_env: val }));
                }}
                className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">默认行为</span>
              <select
                data-mock-binding-behavior="true"
                value={draft.default_behavior}
                onChange={(event) => {
                  const val = event.target.value;
                  onChange((cur) => ({ ...cur, default_behavior: val }));
                }}
                className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
              >
                {SMTP_BEHAVIORS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">延迟 (ms)</span>
              <input
                type="text"
                inputMode="numeric"
                data-mock-binding-latency="true"
                value={draft.latency_ms}
                onChange={(event) => {
                  const val = event.target.value;
                  onChange((cur) => ({ ...cur, latency_ms: val }));
                }}
                className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
              />
            </label>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-2 @[620px]/sandbox:grid-cols-6">
              <label className="flex flex-col gap-1 @[620px]/sandbox:col-span-1">
                <span className="text-muted-foreground">Method</span>
                <select
                  data-mock-binding-method="true"
                  value={draft.method}
                  onChange={(event) => {
                    const val = event.target.value;
                    onChange((cur) => ({ ...cur, method: val }));
                  }}
                  className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
                >
                  {HTTP_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 @[620px]/sandbox:col-span-3">
                <span className="text-muted-foreground">URL 匹配模式 (url_pattern)</span>
                <input
                  type="text"
                  data-mock-binding-url-pattern="true"
                  placeholder="https://api.stripe.com/v1/checkout/sessions"
                  value={draft.url_pattern}
                  onChange={(event) => {
                    const val = event.target.value;
                    onChange((cur) => ({ ...cur, url_pattern: val }));
                  }}
                  className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
                />
              </label>
              <label className="flex flex-col gap-1 @[620px]/sandbox:col-span-2">
                <span className="text-muted-foreground">
                  Base URL 环境变量 <span className="text-amber-600">(跨进程 Mock 路由必填)</span>
                </span>
                <input
                  type="text"
                  data-mock-binding-base-url-env="true"
                  placeholder="STRIPE_BASE_URL"
                  value={draft.base_url_env}
                  onChange={(event) => {
                    const val = event.target.value;
                    onChange((cur) => ({ ...cur, base_url_env: val }));
                  }}
                  className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 gap-2 @[620px]/sandbox:grid-cols-3">
              <label className="flex flex-col gap-1 @[620px]/sandbox:col-span-2">
                <span className="text-muted-foreground">默认行为</span>
                <select
                  data-mock-binding-behavior="true"
                  value={draft.default_behavior}
                  onChange={(event) => {
                    const val = event.target.value;
                    onChange((cur) => ({ ...cur, default_behavior: val }));
                  }}
                  className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
                >
                  {HTTP_BEHAVIORS.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 @[620px]/sandbox:col-span-1">
                <span className="text-muted-foreground">延迟 (ms)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  data-mock-binding-latency="true"
                  value={draft.latency_ms}
                  onChange={(event) => {
                    const val = event.target.value;
                    onChange((cur) => ({ ...cur, latency_ms: val }));
                  }}
                  className="h-7 rounded border border-border bg-card px-2 font-mono text-xs"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">默认响应 JSON (default_response)</span>
              <textarea
                rows={3}
                data-mock-binding-response="true"
                value={draft.default_response_text}
                onChange={(event) => {
                  const val = event.target.value;
                  onChange((cur) => ({ ...cur, default_response_text: val }));
                }}
                className="w-full rounded border border-border bg-card p-2 font-mono text-xs"
              />
            </label>
          </>
        )}
      </div>
    );
  };

  return (
    <div
      data-mock-sandbox-view="true"
      className="@container/sandbox flex h-full min-h-0 flex-col overflow-y-auto bg-background p-4"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
        <StudioSettingsSection kind="mock" targetDirectory={targetDirectory}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted pb-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Icon name="shield-check" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="typography-ui-label font-semibold text-foreground">
                outbounds.py Mock 沙盒模拟器
              </h3>
              <span
                data-mock-deployment-hint="true"
                className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.625rem] text-muted-foreground"
              >
                持久化至 .fda/deployment.yaml
              </span>
              {settingsStatus === 'loading' ? (
                <Icon name="loader-4" className="size-3.5 animate-spin text-muted-foreground" />
              ) : null}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={savingMock || settingsStatus !== 'loaded'}
              data-settings-save-mock="true"
              onClick={() => void handleSaveMockSandbox()}
              className="h-7 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs"
            >
              <Icon
                name={savingMock ? 'loader-4' : 'check'}
                className={cn('size-3.5', savingMock && 'animate-spin')}
              />
              <span>保存沙盒配置</span>
            </Button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <label className="flex max-w-full items-center gap-2 rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-xs">
              <input
                type="checkbox"
                checked={effectiveMockEnabled}
                onChange={(event) => setMockEnabledDraft(event.target.checked)}
              />
              <span className="whitespace-nowrap">启用受控外呼 Mock 沙盒</span>
            </label>
            <label className="flex max-w-full flex-wrap items-center gap-1.5 text-xs">
              <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                外呼守卫 (Egress Guard)
              </span>
              <select
                data-mock-egress-guard="true"
                value={effectiveEgressGuard}
                onChange={(event) => {
                  const parsed = egressGuardModeSchema.safeParse(event.target.value);
                  if (parsed.success) setEgressGuardDraft(parsed.data);
                }}
                className="h-7 min-w-40 max-w-full rounded border border-border bg-background px-2 text-xs"
              >
                <option value="block_unmocked">阻断未声明外呼 [默认]</option>
                <option value="warn">仅告警</option>
                <option value="off">关闭</option>
              </select>
            </label>
            <label className="flex max-w-full items-center gap-1.5 text-xs">
              <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                默认状态码
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={effectiveMockStatus}
                onChange={(event) => setMockStatusDraft(event.target.value)}
                className="h-7 w-16 rounded border border-border bg-background px-2 font-mono text-xs"
              />
            </label>
            <label className="flex max-w-full items-center gap-1.5 text-xs">
              <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                延迟 (ms)
              </span>
              <input
                type="text"
                inputMode="numeric"
                value={effectiveMockLatency}
                onChange={(event) => setMockLatencyDraft(event.target.value)}
                className="h-7 w-16 rounded border border-border bg-background px-2 font-mono text-xs"
              />
            </label>
          </div>

          <div className="mt-2.5">
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-[0.6875rem] text-muted-foreground">
                放行域名白名单 (逗号分隔，例如 hooks.slack.com, api.github.com)
              </span>
              <input
                type="text"
                data-mock-egress-allowlist="true"
                placeholder="hooks.slack.com, api.github.com"
                value={effectiveEgressAllowlist}
                onChange={(event) => setEgressAllowlistDraft(event.target.value)}
                className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs"
              />
            </label>
          </div>

          <div className="mt-3 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[0.6875rem] font-semibold text-muted-foreground">
                已识别的外部出站调用 ({parsedOutbounds.length})
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                data-mock-add-binding="true"
                onClick={handleAddCustomBinding}
                className="h-6 gap-1 px-2 text-[0.6875rem]"
              >
                <Icon name="add" className="size-3" />
                <span>添加自定义出站绑定</span>
              </Button>
            </div>
            {parsedOutbounds.length === 0 && effectiveCustomBindings.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                未检测到外部 HTTP / Webhook / SMTP / MQ 出站依赖。
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {parsedOutbounds.map((ob, index) => {
                  const rowKey = `${ob.id}:${ob.source_file}:${ob.line ?? ''}:${index}`;
                  const mockActive = !effectiveDisabledOutbounds[ob.id];
                  const isExpanded = Boolean(expandedRows[rowKey]);
                  const bindingDraft = getDetectedBindingDraft(ob);
                  return (
                    <div
                      key={rowKey}
                      data-settings-outbound={ob.id}
                      className="flex flex-col rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.625rem]">
                            {ob.kind}
                          </span>
                          <span className="truncate font-mono text-[0.6875rem] font-medium text-foreground">
                            {ob.operation}
                          </span>
                          <span className="truncate text-[0.6875rem] text-muted-foreground">
                            {ob.target}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            data-mock-binding-toggle={ob.id}
                            onClick={() =>
                              setExpandedRows((prev) => ({ ...prev, [rowKey]: !prev[rowKey] }))
                            }
                            className="rounded border border-border/60 px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground hover:text-foreground"
                          >
                            {isExpanded ? '收起绑定' : '配置绑定'}
                          </button>
                          <label className="flex items-center gap-1 text-[0.6875rem]">
                            <input
                              type="checkbox"
                              checked={mockActive}
                              onChange={(event) =>
                                setDisabledOutboundDraft((prev) => ({
                                  ...(prev ?? effectiveDisabledOutbounds),
                                  [ob.id]: !event.target.checked,
                                }))
                              }
                            />
                            <span>Mock 拦截</span>
                          </label>
                          {ob.source_file ? (
                            <button
                              type="button"
                              onClick={() => handleOpenOutboundSource(ob.source_file)}
                              className="text-[0.6875rem] text-muted-foreground hover:text-foreground hover:underline"
                            >
                              查看源码
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {isExpanded ? (
                        <div data-mock-binding-editor={ob.id}>
                          {renderBindingFields(bindingDraft, (updater) =>
                            updateDetectedBindingDraft(ob, updater),
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}

                {effectiveCustomBindings.map((item) => {
                  const bindingId = item.draft.def_ref.trim();
                  const mockActive = bindingId ? !effectiveDisabledOutbounds[bindingId] : true;
                  return (
                    <div
                      key={item.key}
                      data-settings-outbound={bindingId || item.key}
                      data-mock-custom-binding={item.key}
                      className="flex flex-col rounded-md border border-dashed border-border bg-background px-2.5 py-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.625rem]">
                            {item.draft.kind}
                          </span>
                          <span className="truncate font-mono text-[0.6875rem] font-medium text-foreground">
                            {bindingId || '自定义出站绑定'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {bindingId ? (
                            <label className="flex items-center gap-1 text-[0.6875rem]">
                              <input
                                type="checkbox"
                                checked={mockActive}
                                onChange={(event) =>
                                  setDisabledOutboundDraft((prev) => ({
                                    ...(prev ?? effectiveDisabledOutbounds),
                                    [bindingId]: !event.target.checked,
                                  }))
                                }
                              />
                              <span>Mock 拦截</span>
                            </label>
                          ) : null}
                          <button
                            type="button"
                            data-mock-remove-binding={bindingId || item.key}
                            onClick={() => handleRemoveCustomBinding(item.key)}
                            className="inline-flex items-center gap-0.5 text-[0.6875rem] text-muted-foreground hover:text-destructive"
                          >
                            <Icon name="close" className="size-3" />
                            <span>删除</span>
                          </button>
                        </div>
                      </div>
                      <div data-mock-binding-editor={bindingId || item.key}>
                        {renderBindingFields(
                          item.draft,
                          (updater) => updateCustomBindingEntry(item.key, updater),
                          { editableIdentity: true },
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {mockNotice ? (
            <p
              role={mockNotice.ok ? 'status' : 'alert'}
              className={cn(
                'mt-2 text-xs',
                mockNotice.ok ? 'text-emerald-600' : 'text-destructive',
              )}
            >
              {mockNotice.text}
            </p>
          ) : null}
        </StudioSettingsSection>

        <section className="oc-tile rounded-xl p-4 [overflow-wrap:anywhere]">
          <form
            data-settings-webhook-form="true"
            onSubmit={(event) => void handleTriggerWebhook(event)}
            className="flex flex-col gap-2.5 text-xs"
          >
            <div className="flex items-center gap-2 border-b border-edge-muted pb-2.5">
              <Icon name="send-plane" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="typography-ui-label font-semibold text-foreground">
                模拟外部 Webhook 回调重放
              </h3>
            </div>
            <div className="flex flex-wrap items-end gap-2.5 pt-1">
              <label className="flex min-w-0 flex-[3_1_14rem] flex-col gap-1">
                <span className="text-[0.6875rem] text-muted-foreground">回环目标 URL</span>
                <input
                  type="text"
                  value={webhookUrl}
                  onChange={(event) => setWebhookUrl(event.target.value)}
                  className="h-7 w-full min-w-0 rounded border border-border bg-background px-2 font-mono text-xs"
                />
              </label>
              <label className="flex w-28 shrink-0 flex-col gap-1">
                <span className="whitespace-nowrap text-[0.6875rem] text-muted-foreground">
                  重放次数 (1-10)
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={webhookCount}
                  onChange={(event) => setWebhookCount(event.target.value)}
                  className="h-7 w-full rounded border border-border bg-background px-2 font-mono text-xs"
                />
              </label>
              <label className="flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={webhookConcurrent}
                  onChange={(event) => setWebhookConcurrent(event.target.checked)}
                />
                <span>并发触发（幂等测试）</span>
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-[0.6875rem] text-muted-foreground">Webhook JSON Payload</span>
              <textarea
                rows={3}
                value={webhookPayload}
                onChange={(event) => setWebhookPayload(event.target.value)}
                className="w-full rounded border border-border bg-background p-2 font-mono text-xs"
              />
            </label>
            <div className="flex items-center justify-end">
              <Button
                type="submit"
                size="sm"
                disabled={sendingWebhook}
                data-settings-send-webhook="true"
                className="h-7 gap-1 whitespace-nowrap px-3 text-xs"
              >
                <Icon
                  name={sendingWebhook ? 'loader-4' : 'send-plane'}
                  className={cn('size-3.5', sendingWebhook && 'animate-spin')}
                />
                <span>发送模拟回调</span>
              </Button>
            </div>

            {webhookError ? (
              <div role="alert" className="text-destructive">
                {webhookError}
              </div>
            ) : null}

            {deliveries.length > 0 ? (
              <div
                data-settings-webhook-deliveries="true"
                className="flex flex-col gap-1 rounded border border-border bg-background p-2 font-mono text-[0.6875rem]"
              >
                {deliveries.map((item) => (
                  <div
                    key={`${item.attempt}-${item.target_url}`}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="font-semibold">#{item.attempt}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5">HTTP {item.status_code}</span>
                    <span className="truncate text-muted-foreground">
                      {item.body || '(empty)'}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </form>
        </section>
      </div>
    </div>
  );
};

export const MockSandboxView: React.FC<MockSandboxViewProps> = ({ targetDirectory }) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <MockSandboxContent
      key={normalizedTargetDirectory}
      targetDirectory={normalizedTargetDirectory}
    />
  );
};
