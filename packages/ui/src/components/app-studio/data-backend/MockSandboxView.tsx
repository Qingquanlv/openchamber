import React from 'react';
import { z } from 'zod';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useAppSettingsRuntime } from '@/hooks/useAppStudioDataBackend';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import type { JsonValue } from '@/lib/app-studio/apiSchemas';
import { cn } from '@/lib/utils';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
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

const mockSandboxSchema = z.object({
  enabled: z.boolean().optional(),
  default_status: z.number().optional(),
  latency_ms: z.number().optional(),
  disabled_ids: z.array(z.string()).optional(),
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

const MockSandboxContent: React.FC<MockSandboxViewProps> = ({ targetDirectory }) => {
  const settings = useAppStudioStageStore((state) => state.settingsByDir[targetDirectory]);
  const settingsLoading = useAppStudioStageStore(
    (state) => state.settingsLoadingByDir[targetDirectory] ?? false,
  );
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  useAppSettingsRuntime({
    enabled: true,
    targetDirectory,
  });

  const [mockEnabledDraft, setMockEnabledDraft] = React.useState<boolean | null>(null);
  const [mockStatusDraft, setMockStatusDraft] = React.useState<string | null>(null);
  const [mockLatencyDraft, setMockLatencyDraft] = React.useState<string | null>(null);
  const [disabledOutboundDraft, setDisabledOutboundDraft] = React.useState<{
    [id: string]: boolean;
  } | null>(null);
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

  const serverSandbox = React.useMemo(() => {
    const parsed = mockSandboxSchema.safeParse(settings?.mock_sandbox ?? {});
    return parsed.success ? parsed.data : {};
  }, [settings?.mock_sandbox]);

  const effectiveMockEnabled = mockEnabledDraft ?? (serverSandbox.enabled ?? true);
  const effectiveMockStatus = mockStatusDraft ?? String(serverSandbox.default_status ?? 200);
  const effectiveMockLatency = mockLatencyDraft ?? String(serverSandbox.latency_ms ?? 0);
  const effectiveDisabledOutbounds = React.useMemo(() => {
    if (disabledOutboundDraft) return disabledOutboundDraft;
    const map: { [id: string]: boolean } = {};
    for (const id of serverSandbox.disabled_ids ?? []) {
      map[id] = true;
    }
    return map;
  }, [disabledOutboundDraft, serverSandbox.disabled_ids]);

  const handleSaveMockSandbox = async () => {
    setSavingMock(true);
    setMockNotice(null);
    const parsedStatus = Number.parseInt(effectiveMockStatus.trim(), 10);
    const parsedLatency = Number.parseInt(effectiveMockLatency.trim(), 10);
    const disabledIds = Object.entries(effectiveDisabledOutbounds)
      .filter(([, disabled]) => disabled)
      .map(([id]) => id);
    const mockSandbox = {
      enabled: effectiveMockEnabled,
      default_status: Number.isFinite(parsedStatus) ? parsedStatus : 200,
      latency_ms: Number.isFinite(parsedLatency) && parsedLatency >= 0 ? parsedLatency : 0,
      disabled_ids: disabledIds,
    };
    try {
      const updated = await appStudioApi.updateSettings({
        targetDir: targetDirectory,
        mockSandbox,
      });
      useAppStudioStageStore.setState((state) => ({
        settingsByDir: { ...state.settingsByDir, [targetDirectory]: updated },
      }));
      setMockEnabledDraft(null);
      setMockStatusDraft(null);
      setMockLatencyDraft(null);
      setDisabledOutboundDraft(null);
      setMockNotice({ ok: true, text: 'Mock 沙盒策略已更新。' });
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
      useAppStudioStageStore.setState((state) => ({
        settingsByDir: { ...state.settingsByDir, [targetDirectory]: res },
      }));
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

  return (
    <div
      data-mock-sandbox-view="true"
      className="flex h-full min-h-0 flex-col overflow-y-auto bg-background p-4"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        <section
          data-settings-mock-section="true"
          className="rounded-lg border border-border/70 bg-card p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
            <div className="flex items-center gap-2">
              <Icon name="shield-check" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="text-xs font-semibold text-foreground">
                outbounds.py Mock 沙盒模拟器
              </h3>
              {settingsLoading ? (
                <Icon name="loader-4" className="size-3.5 animate-spin text-muted-foreground" />
              ) : null}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={savingMock}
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

          <div className="mt-3 flex flex-col gap-1.5">
            <div className="text-[0.6875rem] font-semibold text-muted-foreground">
              已识别的外部出站调用 ({parsedOutbounds.length})
            </div>
            {parsedOutbounds.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                未检测到外部 HTTP / Webhook / MQ 出站依赖。
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {parsedOutbounds.map((ob, index) => {
                  const mockActive = !effectiveDisabledOutbounds[ob.id];
                  return (
                    <div
                      key={`${ob.id}:${ob.source_file}:${ob.line ?? ''}:${index}`}
                      data-settings-outbound={ob.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-xs"
                    >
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
        </section>

        <section className="rounded-lg border border-border/70 bg-card p-4">
          <form
            data-settings-webhook-form="true"
            onSubmit={(event) => void handleTriggerWebhook(event)}
            className="flex flex-col gap-2.5 text-xs"
          >
            <div className="flex items-center gap-2 border-b border-border/60 pb-2.5">
              <Icon name="send-plane" className="size-3.5 shrink-0 text-muted-foreground" />
              <h3 className="text-xs font-semibold text-foreground">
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
