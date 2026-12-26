import React from 'react';
import { Icon } from '@/components/icon/Icon';
import {
  useObserveProjectActionRuns,
  useProjectActions,
} from '@/components/layout/projectActionsRunnerContext';
import { Button } from '@/components/ui/button';
import { useDeferredActionRestart } from '@/hooks/useAppStudioDataBackend';
import type { DevServerDiscovery } from '@/lib/browser/devServers';
import { resolveEffectivePreviewTarget, useAppStudioStageStore } from '@/stores/useAppStudioStageStore';

interface SettingsDevServerSectionProps {
  workspaceKey: string;
  discovery: DevServerDiscovery;
  refreshDevServers: () => void;
}

export const SettingsDevServerSection: React.FC<SettingsDevServerSectionProps> = ({
  workspaceKey,
  discovery,
  refreshDevServers,
}) => {
  const previewTargets = useAppStudioStageStore((state) => state.previewTargets);
  const defaultPreviewTarget = useAppStudioStageStore((state) => state.defaultPreviewTarget);
  const registerPreviewTarget = useAppStudioStageStore((state) => state.registerPreviewTarget);

  const runner = useProjectActions();
  useObserveProjectActionRuns(Boolean(runner?.available));

  const [portInput, setPortInput] = React.useState('5173');
  const [portError, setPortError] = React.useState<string | null>(null);
  const [pendingRestartActionId, setPendingRestartActionId] = React.useState<string | null>(null);

  const boundTarget = resolveEffectivePreviewTarget(previewTargets, defaultPreviewTarget, workspaceKey);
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
    <section
      data-settings-devserver-section="true"
      className="oc-tile rounded-xl p-4 [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge-muted pb-2.5">
        <div className="flex items-center gap-2">
          <Icon name="terminal-box" className="size-3.5 shrink-0 text-muted-foreground" />
          <h3 className="typography-ui-label font-semibold text-foreground">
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
        <div className="flex flex-wrap items-center justify-between gap-2 oc-tile-inset rounded-lg px-3 py-2">
          <div className="flex flex-col gap-0.5">
            <span className="font-medium text-foreground">
              {devAction ? [devAction.name, devAction.command && `(${devAction.command})`].filter(Boolean).join(' ') : '未配置托管启动脚本'}
            </span>
            <span className="typography-micro text-muted-foreground">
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
          <span className="typography-micro text-muted-foreground">手动绑定 Preview 端口</span>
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
          {portError ? <span className="text-[var(--status-error-text)]">{portError}</span> : null}
        </form>

        {discovery.kind === 'ready' && discovery.servers.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="typography-micro font-medium text-muted-foreground">
              本地探测到的监听服务 ({discovery.servers.length})
            </span>
            {discovery.servers.map((srv) => (
              <div
                key={`${srv.port}-${srv.command}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/60 bg-muted/20 px-2.5 py-1.5 typography-micro"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-1.5 py-0.5 font-mono font-medium text-foreground">
                    <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]" />
                    <span>:{srv.port}</span>
                  </span>
                  <span className="truncate font-mono text-foreground">{srv.command}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void registerPreviewTarget({ workspaceKey, port: srv.port })}
                  className="h-6 px-2 typography-micro"
                >
                  设为预览目标
                </Button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
};
