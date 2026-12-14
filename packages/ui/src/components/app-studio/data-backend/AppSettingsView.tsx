import React from 'react';
import { z } from 'zod';
import { Icon } from '@/components/icon/Icon';
import {
  useObserveProjectActionRuns,
  useProjectActions,
} from '@/components/layout/projectActionsRunnerContext';
import { Button } from '@/components/ui/button';
import { useAppSettingsRuntime, useDeferredActionRestart } from '@/hooks/useAppStudioDataBackend';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import type { JsonValue } from '@/lib/app-studio/apiSchemas';
import { cn } from '@/lib/utils';
import {
  resolvePreviewWorkspaceKey,
  useAppStudioStageStore,
} from '@/stores/useAppStudioStageStore';

interface AppSettingsViewProps {
  targetDirectory: string;
  sliceId: string | null;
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

export const AppSettingsView: React.FC<AppSettingsViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const settings = useAppStudioStageStore((state) => state.settingsByDir[targetDirectory]);
  const settingsLoading = useAppStudioStageStore(
    (state) => state.settingsLoadingByDir[targetDirectory] ?? false,
  );
  const settingsSaving = useAppStudioStageStore((state) => state.settingsSaving);
  const saveEnvUpdates = useAppStudioStageStore((state) => state.saveEnvUpdates);
  const previewTargets = useAppStudioStageStore((state) => state.previewTargets);
  const registerPreviewTarget = useAppStudioStageStore((state) => state.registerPreviewTarget);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  const runner = useProjectActions();
  useObserveProjectActionRuns(Boolean(runner?.available));

  const { discovery, refreshDevServers } = useAppSettingsRuntime({
    enabled: true,
    targetDirectory,
  });

  const [envDrafts, setEnvDrafts] = React.useState<{ [key: string]: string }>({});
  const [revealedSecrets, setRevealedSecrets] = React.useState<{ [key: string]: boolean }>({});
  const [newEnvKey, setNewEnvKey] = React.useState('');
  const [newEnvValue, setNewEnvValue] = React.useState('');
  const [envNotice, setEnvNotice] = React.useState<{ ok: boolean; text: string } | null>(null);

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
  const [deliveries, setDeliveries] = React.useState<Array<z.infer<typeof webhookDeliverySchema>>>([]);

  const [portInput, setPortInput] = React.useState('5173');
  const [portError, setPortError] = React.useState<string | null>(null);
  const [pendingRestartActionId, setPendingRestartActionId] = React.useState<string | null>(null);

  const missingSet = React.useMemo(
    () => new Set(settings?.missing_env_keys ?? []),
    [settings?.missing_env_keys],
  );

  const mergedEnvRows = React.useMemo(() => {
    const seen = new Set<string>();
    const rows: Array<{ key: string; value: string; isSecret: boolean; missing: boolean }> = [];
    for (const missingKey of settings?.missing_env_keys ?? []) {
      if (seen.has(missingKey)) continue;
      seen.add(missingKey);
      rows.push({
        key: missingKey,
        value: settings?.env_vars[missingKey] ?? '',
        isSecret: /(SECRET|PASSWORD|TOKEN|KEY)/i.test(missingKey),
        missing: true,
      });
    }
    for (const entry of settings?.env_entries ?? []) {
      if (seen.has(entry.key)) continue;
      seen.add(entry.key);
      rows.push({
        key: entry.key,
        value: entry.value,
        isSecret: entry.is_secret,
        missing: missingSet.has(entry.key),
      });
    }
    return rows;
  }, [missingSet, settings]);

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

  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, targetDirectory);
  const boundTarget = previewTargets.find((item) => item.workspaceKey === workspaceKey) ?? null;

  const devAction = runner?.available ? (runner.shown ?? runner.actions[0] ?? null) : null;
  const devActionRun = devAction && runner ? runner.runOf(devAction) : null;

  const clearPendingRestart = React.useCallback(() => {
    setPendingRestartActionId(null);
  }, []);

  useDeferredActionRestart({
    pendingActionId: pendingRestartActionId,
    action: devAction,
    activeRun: devActionRun,
    runner,
    clearPending: clearPendingRestart,
  });

  const handleSaveEnv = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setEnvNotice(null);
    const updates: { [key: string]: string } = {};
    for (const row of mergedEnvRows) {
      if (Object.prototype.hasOwnProperty.call(envDrafts, row.key)) {
        updates[row.key] = envDrafts[row.key];
      }
    }
    if (newEnvKey.trim()) {
      updates[newEnvKey.trim()] = newEnvValue;
    }
    if (Object.keys(updates).length === 0) {
      setEnvNotice({ ok: true, text: '没有需要保存的环境变量变更。' });
      return;
    }
    const updated = await saveEnvUpdates(targetDirectory, updates);
    if (updated) {
      setEnvDrafts({});
      setNewEnvKey('');
      setNewEnvValue('');
      setEnvNotice({ ok: true, text: `已保存到 ${updated.env_path}` });
    } else {
      setEnvNotice({ ok: false, text: '保存 .env 失败，请检查键名与权限。' });
    }
  };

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

  const handleRegisterManualPort = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPortError(null);
    const parsedPort = Number(portInput.trim());
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setPortError('请输入 1–65535 之间的有效端口号。');
      return;
    }
    const ok = await registerPreviewTarget({ workspaceKey, port: parsedPort });
    if (!ok) {
      setPortError('绑定预览端口失败。');
    }
  };

  return (
    <div data-app-settings-view="true" className="flex h-full min-h-0 flex-col overflow-y-auto bg-background p-4">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
        <section
          data-settings-env-section="true"
          className="rounded-xl border border-border/80 bg-card p-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
            <div className="flex items-center gap-2">
              <Icon name="lock" className="size-4 text-primary" />
              <h3 className="text-xs font-semibold text-foreground">
                环境变量配置（{settings?.env_path ?? '.env'}）
              </h3>
              {(settings?.missing_env_keys.length ?? 0) > 0 ? (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[0.6875rem] font-medium text-amber-700">
                  缺失 {settings?.missing_env_keys.length} 项
                </span>
              ) : null}
            </div>
            {settingsLoading ? (
              <Icon name="loader-4" className="size-4 animate-spin text-muted-foreground" />
            ) : null}
          </div>

          <form onSubmit={(event) => void handleSaveEnv(event)} className="mt-3 flex flex-col gap-2.5">
            {mergedEnvRows.length === 0 ? (
              <p className="text-xs text-muted-foreground">当前工作区 .env 暂无配置项，可在下方新增。</p>
            ) : (
              <div className="flex flex-col gap-2">
                {mergedEnvRows.map((entry) => {
                  const val = envDrafts[entry.key] ?? entry.value;
                  const revealed = Boolean(revealedSecrets[entry.key]);
                  return (
                    <div
                      key={entry.key}
                      data-env-missing-key={entry.missing ? entry.key : undefined}
                      className={cn(
                        'flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5',
                        entry.missing
                          ? 'border-amber-500/50 bg-amber-500/5'
                          : 'border-border/60 bg-background',
                      )}
                    >
                      <div className="flex w-52 shrink-0 items-center gap-1.5">
                        <span className="truncate font-mono text-[0.6875rem] font-medium text-foreground">
                          {entry.key}
                        </span>
                        {entry.missing ? (
                          <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[0.5625rem] font-semibold text-amber-800">
                            缺失
                          </span>
                        ) : null}
                      </div>
                      <input
                        type={entry.isSecret && !revealed ? 'password' : 'text'}
                        value={val}
                        data-env-input={entry.key}
                        placeholder={entry.missing ? `请填写 ${entry.key}` : ''}
                        onChange={(event) => {
                          const next = event.target.value;
                          setEnvDrafts((prev) => ({ ...prev, [entry.key]: next }));
                        }}
                        className="h-7 min-w-[12rem] flex-1 rounded border border-border bg-background px-2 font-mono text-xs text-foreground"
                      />
                      {entry.isSecret ? (
                        <button
                          type="button"
                          aria-label={revealed ? `隐藏 ${entry.key}` : `显示 ${entry.key}`}
                          onClick={() =>
                            setRevealedSecrets((prev) => ({
                              ...prev,
                              [entry.key]: !prev[entry.key],
                            }))
                          }
                          className="rounded p-1 text-muted-foreground hover:bg-muted"
                        >
                          <Icon name={revealed ? 'eye-off' : 'eye'} className="size-3.5" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="text"
                value={newEnvKey}
                onChange={(event) => setNewEnvKey(event.target.value)}
                placeholder="新增变量名 (如 REDIS_URL)"
                aria-label="新增环境变量名"
                className="h-7 w-48 rounded border border-border bg-background px-2 font-mono text-xs"
              />
              <input
                type="text"
                value={newEnvValue}
                onChange={(event) => setNewEnvValue(event.target.value)}
                placeholder="变量值"
                aria-label="新增环境变量值"
                className="h-7 min-w-[10rem] flex-1 rounded border border-border bg-background px-2 font-mono text-xs"
              />
              <Button
                type="submit"
                size="sm"
                disabled={settingsSaving}
                data-settings-save-env="true"
                className="h-7 shrink-0 gap-1 whitespace-nowrap px-3 text-xs"
              >
                <Icon name="check" className="size-3.5" />
                <span>保存 .env</span>
              </Button>
            </div>

            {envNotice ? (
              <p
                role={envNotice.ok ? 'status' : 'alert'}
                className={cn(
                  'text-xs',
                  envNotice.ok ? 'text-emerald-600' : 'text-destructive',
                )}
              >
                {envNotice.text}
              </p>
            ) : null}
          </form>
        </section>

        <section
          data-settings-mock-section="true"
          className="rounded-xl border border-border/80 bg-card p-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
            <div className="flex items-center gap-2">
              <Icon name="shield-check" className="size-4 text-primary" />
              <h3 className="text-xs font-semibold text-foreground">
                outbounds.py Mock 沙盒模拟器
              </h3>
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
              <Icon name={savingMock ? 'loader-4' : 'check'} className={cn('size-3.5', savingMock && 'animate-spin')} />
              <span>保存沙盒配置</span>
            </Button>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 rounded-md border border-border/60 bg-background px-3 py-2 text-xs">
              <input
                type="checkbox"
                checked={effectiveMockEnabled}
                onChange={(event) => setMockEnabledDraft(event.target.checked)}
              />
              <span>启用受控外呼 Mock 沙盒</span>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <span className="shrink-0 text-muted-foreground">默认 HTTP 状态码</span>
              <input
                type="text"
                inputMode="numeric"
                value={effectiveMockStatus}
                onChange={(event) => setMockStatusDraft(event.target.value)}
                className="h-7 w-24 rounded border border-border bg-background px-2 font-mono text-xs"
              />
            </label>
            <label className="flex items-center gap-2 text-xs">
              <span className="shrink-0 text-muted-foreground">模拟延迟 (ms)</span>
              <input
                type="text"
                inputMode="numeric"
                value={effectiveMockLatency}
                onChange={(event) => setMockLatencyDraft(event.target.value)}
                className="h-7 w-24 rounded border border-border bg-background px-2 font-mono text-xs"
              />
            </label>
          </div>

          <div className="mt-3 flex flex-col gap-1.5">
            <div className="text-[0.6875rem] font-semibold text-muted-foreground">
              已识别的外部出站调用 ({parsedOutbounds.length})
            </div>
            {parsedOutbounds.length === 0 ? (
              <p className="text-xs text-muted-foreground">未检测到外部 HTTP / Webhook / MQ 出站依赖。</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {parsedOutbounds.map((ob) => {
                  const mockActive = !effectiveDisabledOutbounds[ob.id];
                  return (
                    <div
                      key={ob.id}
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
                            onClick={() =>
                              openCodeDrawer({
                                mode: 'file',
                                filePath: ob.source_file,
                                targetDirectory,
                              })
                            }
                            className="text-[0.6875rem] text-primary hover:underline"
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

          <form
            data-settings-webhook-form="true"
            onSubmit={(event) => void handleTriggerWebhook(event)}
            className="mt-4 flex flex-col gap-2.5 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
          >
            <div className="font-semibold text-foreground">模拟外部 Webhook 回调重放</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-[0.6875rem] text-muted-foreground">回环目标 URL</span>
                <input
                  type="text"
                  value={webhookUrl}
                  onChange={(event) => setWebhookUrl(event.target.value)}
                  className="h-7 rounded border border-border bg-background px-2 font-mono text-xs"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[0.6875rem] text-muted-foreground">重放次数 (1-10)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={webhookCount}
                  onChange={(event) => setWebhookCount(event.target.value)}
                  className="h-7 rounded border border-border bg-background px-2 font-mono text-xs"
                />
              </label>
              <label className="flex items-end gap-2 pb-1">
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
                <Icon name={sendingWebhook ? 'loader-4' : 'send-plane'} className={cn('size-3.5', sendingWebhook && 'animate-spin')} />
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
                  <div key={`${item.attempt}-${item.target_url}`} className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">#{item.attempt}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5">HTTP {item.status_code}</span>
                    <span className="truncate text-muted-foreground">{item.body || '(empty)'}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </form>
        </section>

        <section
          data-settings-devserver-section="true"
          className="rounded-xl border border-border/80 bg-card p-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
            <div className="flex items-center gap-2">
              <Icon name="terminal-box" className="size-4 text-primary" />
              <h3 className="text-xs font-semibold text-foreground">
                开发服务启停与 Preview 代理端口
              </h3>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={refreshDevServers}
              className="h-7 gap-1 px-2 text-xs"
            >
              <Icon name="refresh" className="size-3.5" />
              <span>刷新探测</span>
            </Button>
          </div>

          <div className="mt-3 flex flex-col gap-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-background px-3 py-2">
              <div className="flex flex-col gap-0.5">
                <span className="font-medium text-foreground">
                  {devAction ? `${devAction.name} (${devAction.command})` : '未配置托管启动脚本'}
                </span>
                <span className="text-[0.6875rem] text-muted-foreground">
                  状态：{devActionRun ? devActionRun.status : '未运行'} · Workspace Key：
                  <code className="ms-1 font-mono">{workspaceKey}</code>
                  {boundTarget ? ` · 已绑定 :${boundTarget.port}` : ''}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-devserver-start="true"
                  disabled={!devAction || Boolean(devActionRun)}
                  onClick={() => {
                    if (devAction && runner) runner.run(devAction);
                  }}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Icon name="play" className="size-3.5" />
                  <span>启动</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-devserver-restart="true"
                  disabled={!devAction}
                  onClick={() => {
                    if (!devAction || !runner) return;
                    if (devActionRun) {
                      runner.stop(devAction);
                      if (!runner.runOf(devAction)) {
                        runner.run(devAction);
                      } else {
                        setPendingRestartActionId(devAction.id);
                      }
                    } else {
                      runner.run(devAction);
                    }
                  }}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Icon name="restart" className="size-3.5" />
                  <span>重启</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-devserver-stop="true"
                  disabled={!devAction || !devActionRun || devActionRun.status === 'stopping'}
                  onClick={() => {
                    if (devAction && runner) runner.stop(devAction);
                  }}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  <Icon name="stop" className="size-3.5" />
                  <span>停止</span>
                </Button>
              </div>
            </div>

            <form
              onSubmit={(event) => void handleRegisterManualPort(event)}
              className="flex flex-wrap items-center gap-2"
            >
              <span className="text-[0.6875rem] text-muted-foreground">手动绑定 Preview 端口</span>
              <input
                type="text"
                inputMode="numeric"
                value={portInput}
                onChange={(event) => setPortInput(event.target.value)}
                aria-label="Preview 端口号"
                className="h-7 w-24 rounded border border-border bg-background px-2 font-mono text-xs"
              />
              <Button type="submit" size="sm" variant="outline" className="h-7 px-2.5 text-xs">
                绑定端口
              </Button>
              {portError ? <span className="text-destructive">{portError}</span> : null}
            </form>

            {discovery.kind === 'ready' && discovery.servers.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-[0.6875rem] font-medium text-muted-foreground">
                  本地探测到的监听服务 ({discovery.servers.length})
                </span>
                {discovery.servers.map((srv) => (
                  <div
                    key={`${srv.port}-${srv.command}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/60 bg-muted/20 px-2.5 py-1.5 text-[0.6875rem]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono font-semibold text-emerald-700">
                        :{srv.port}
                      </span>
                      <span className="truncate font-mono text-foreground">{srv.command}</span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => void registerPreviewTarget({ workspaceKey, port: srv.port })}
                      className="h-6 px-2 text-[0.6875rem]"
                    >
                      设为预览目标
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
};
