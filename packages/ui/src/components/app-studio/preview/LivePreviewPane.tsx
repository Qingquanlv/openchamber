import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  postMessageToPreviewFrame,
  useAppStudioRuntimeBootstrap,
  useDismissOnOutsideOrEscape,
  usePreviewPostMessageBridge,
  useUrlPreviewPathSync,
  writePreviewPathQueryParam,
} from '@/hooks/useAppStudioPreviewBridge';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import {
  buildPreviewIframeSrc,
  extractStorageAuthEntries,
  resolvePreviewWorkspaceKey,
  useAppStudioStageStore,
} from '@/stores/useAppStudioStageStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { DESIGN_THEME_PRESETS, resolveThemeCssText } from './designThemePresets';

export interface LivePreviewPaneProps {
  enabled?: boolean;
  defaultPort?: number;
}

export const LivePreviewPane: React.FC<LivePreviewPaneProps> = ({ enabled = true }) => {
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const previewPath = useAppStudioStore((state) => state.previewPath);
  const setPreviewPath = useAppStudioStore((state) => state.setPreviewPath);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);

  const previewViewport = useAppStudioStageStore((state) => state.previewViewport);
  const setPreviewViewport = useAppStudioStageStore((state) => state.setPreviewViewport);
  const previewPickMode = useAppStudioStageStore((state) => state.previewPickMode);
  const setPreviewPickMode = useAppStudioStageStore((state) => state.setPreviewPickMode);
  const previewReloadNonce = useAppStudioStageStore((state) => state.previewReloadNonce);
  const bumpPreviewReload = useAppStudioStageStore((state) => state.bumpPreviewReload);
  const previewTargets = useAppStudioStageStore((state) => state.previewTargets);
  const previewPortInput = useAppStudioStageStore((state) => state.previewPortInput);
  const setPreviewPortInput = useAppStudioStageStore((state) => state.setPreviewPortInput);
  const registerPreviewTarget = useAppStudioStageStore((state) => state.registerPreviewTarget);
  const previewTargetRegistering = useAppStudioStageStore((state) => state.previewTargetRegistering);
  const previewPickedChips = useAppStudioStageStore((state) => state.previewPickedChips);
  const removePickedElement = useAppStudioStageStore((state) => state.removePickedElement);
  const previewRuntimeError = useAppStudioStageStore((state) => state.previewRuntimeError);
  const setPreviewRuntimeError = useAppStudioStageStore((state) => state.setPreviewRuntimeError);
  const dispatchAiFix = useAppStudioStageStore((state) => state.dispatchAiFix);
  const settingsByDir = useAppStudioStageStore((state) => state.settingsByDir);
  const applyThemePreset = useAppStudioStageStore((state) => state.applyThemePreset);
  const previewAuthByDir = useAppStudioStageStore((state) => state.previewAuthByDir);
  const selectedActorIdByDir = useAppStudioStageStore((state) => state.selectedActorIdByDir);
  const selectPreviewActor = useAppStudioStageStore((state) => state.selectPreviewActor);

  const [routeDraft, setRouteDraft] = React.useState(previewPath);
  const [syncedPreviewPath, setSyncedPreviewPath] = React.useState(previewPath);
  const [roleMenuOpen, setRoleMenuOpen] = React.useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = React.useState(false);
  const [portPopoverOpen, setPortPopoverOpen] = React.useState(false);

  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const roleMenuRef = React.useRef<HTMLDivElement | null>(null);
  const themeMenuRef = React.useRef<HTMLDivElement | null>(null);
  const portMenuRef = React.useRef<HTMLDivElement | null>(null);
  const hasIframeReportedRouteRef = React.useRef(false);

  const workspaceKey = resolvePreviewWorkspaceKey(activeSliceId, activeTargetDir);
  const matchedTarget = previewTargets.find((item) => item.workspaceKey === workspaceKey) ?? null;
  const targetIframeSrc = buildPreviewIframeSrc(workspaceKey, previewPath);
  const [frameSrc, setFrameSrc] = React.useState(targetIframeSrc);
  const [frameWorkspaceKey, setFrameWorkspaceKey] = React.useState(workspaceKey);
  const [frameReloadNonce, setFrameReloadNonce] = React.useState(previewReloadNonce);

  if (syncedPreviewPath !== previewPath) {
    setSyncedPreviewPath(previewPath);
    setRouteDraft(previewPath);
    if (!hasIframeReportedRouteRef.current) {
      setFrameSrc(targetIframeSrc);
    }
  }
  if (frameWorkspaceKey !== workspaceKey || frameReloadNonce !== previewReloadNonce) {
    hasIframeReportedRouteRef.current = false;
    setFrameWorkspaceKey(workspaceKey);
    setFrameReloadNonce(previewReloadNonce);
    setFrameSrc(targetIframeSrc);
  }
  const iframeSrc = frameSrc;

  const activeSettings = activeTargetDir ? settingsByDir[activeTargetDir] : undefined;
  const activeAuth = activeTargetDir ? previewAuthByDir[activeTargetDir] : undefined;
  const selectedActorId = activeTargetDir ? selectedActorIdByDir[activeTargetDir] : null;
  const selectedThemeId = activeSettings?.theme_preset ?? null;
  const actors = activeAuth?.actors ?? [
    { actor_id: 'guest', label: '游客（未登录）', role: 'anonymous', available: true, authenticated: false },
  ];
  const activeActorLabel =
    actors.find((actor) => actor.actor_id === selectedActorId)?.label ?? '预览角色';

  useUrlPreviewPathSync(enabled);
  useAppStudioRuntimeBootstrap({
    enabled,
    targetDirectory: activeTargetDir,
    includePreviewActors: true,
  });
  usePreviewPostMessageBridge({
    enabled,
    iframeRef,
    targetDirectory: activeTargetDir,
    sessionId: currentSessionId,
    previewPath,
    onRouteSync: (nextPath) => {
      hasIframeReportedRouteRef.current = true;
      setRouteDraft(nextPath);
    },
  });

  useDismissOnOutsideOrEscape(roleMenuOpen, roleMenuRef, () => setRoleMenuOpen(false));
  useDismissOnOutsideOrEscape(themeMenuOpen, themeMenuRef, () => setThemeMenuOpen(false));
  useDismissOnOutsideOrEscape(portPopoverOpen, portMenuRef, () => setPortPopoverOpen(false));

  const handleTogglePickMode = () => {
    const next = !previewPickMode;
    setPreviewPickMode(next);
    postMessageToPreviewFrame(iframeRef.current, {
      source: 'oc-app-preview-host',
      type: 'set-pick-mode',
      payload: { enabled: next },
    });
  };

  const handleRefresh = () => {
    setPreviewRuntimeError(null);
    bumpPreviewReload();
    try {
      iframeRef.current?.contentWindow?.location.reload();
    } catch {
      void 0;
    }
  };

  const handleRouteSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = routeDraft.trim() || '/';
    const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    setRouteDraft(normalized);
    setPreviewPath(normalized);
    writePreviewPathQueryParam(normalized);
    const posted = postMessageToPreviewFrame(iframeRef.current, {
      source: 'oc-app-preview-host',
      type: 'navigate',
      payload: { path: normalized },
    });
    if (!posted) {
      setFrameSrc(buildPreviewIframeSrc(workspaceKey, normalized));
    }
  };

  const handleSelectActor = async (actorId: string) => {
    setRoleMenuOpen(false);
    if (!activeTargetDir) return;
    const auth = await selectPreviewActor(activeTargetDir, actorId);
    if (!auth) return;
    const entries = extractStorageAuthEntries(auth);
    entries.forEach((entry, index) => {
      postMessageToPreviewFrame(iframeRef.current, {
        source: 'oc-app-preview-host',
        type: 'apply-auth-token',
        payload: {
          token: entry.value,
          storageKey: entry.name,
          reload: index === entries.length - 1,
        },
      });
    });
  };

  const handleSelectTheme = async (presetId: string) => {
    setThemeMenuOpen(false);
    const immediateCss = resolveThemeCssText(presetId);
    if (immediateCss) {
      postMessageToPreviewFrame(iframeRef.current, {
        source: 'oc-app-preview-host',
        type: 'apply-theme-css',
        payload: { cssText: immediateCss },
      });
    }
    if (!activeTargetDir) return;
    const updated = await applyThemePreset(activeTargetDir, presetId);
    if (updated?.tokens_css) {
      postMessageToPreviewFrame(iframeRef.current, {
        source: 'oc-app-preview-host',
        type: 'apply-theme-css',
        payload: { cssText: updated.tokens_css },
      });
    }
  };

  const handleConnectPort = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedPort = Number(previewPortInput.trim());
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) return;
    const ok = await registerPreviewTarget({ workspaceKey, port: parsedPort });
    if (ok) {
      setPortPopoverOpen(false);
    }
  };

  return (
    <div data-live-preview-pane="true" className="relative flex h-full min-h-0 flex-col bg-background">
      <div
        data-preview-toolbar="true"
        className="relative z-20 flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/80 bg-muted/20 px-2.5 py-1.5"
      >
        <Button
          type="button"
          size="sm"
          variant={previewPickMode ? 'default' : 'outline'}
          data-preview-pick-toggle="true"
          aria-pressed={previewPickMode}
          onClick={handleTogglePickMode}
          className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
        >
          <Icon name="focus-3" className="size-3.5 shrink-0" />
          <span>点选</span>
        </Button>

        <div className="inline-flex shrink-0 items-center rounded-md border border-border/80 bg-background p-0.5">
          <button
            type="button"
            aria-label="桌面视口"
            aria-pressed={previewViewport === 'desktop'}
            data-preview-viewport="desktop"
            onClick={() => setPreviewViewport('desktop')}
            className={cn(
              'inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors',
              previewViewport === 'desktop'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon name="computer" className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label="手机视口"
            aria-pressed={previewViewport === 'mobile'}
            data-preview-viewport="mobile"
            onClick={() => setPreviewViewport('mobile')}
            className={cn(
              'inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors',
              previewViewport === 'mobile'
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon name="smartphone" className="size-3.5" />
          </button>
        </div>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="刷新预览"
          data-preview-refresh="true"
          onClick={handleRefresh}
          className="h-7 w-7 shrink-0"
        >
          <Icon name="refresh" className="size-3.5" />
        </Button>

        <form onSubmit={handleRouteSubmit} className="flex min-w-[8rem] flex-1 items-center">
          <input
            type="text"
            value={routeDraft}
            onChange={(event) => setRouteDraft(event.target.value)}
            data-preview-route-input="true"
            aria-label="预览路由地址"
            placeholder="/"
            className="h-7 w-full min-w-0 rounded-md border border-border/80 bg-background px-2 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </form>

        <div ref={roleMenuRef} className="relative shrink-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-preview-role-trigger="true"
            aria-expanded={roleMenuOpen}
            onClick={() => {
              setThemeMenuOpen(false);
              setPortPopoverOpen(false);
              setRoleMenuOpen((prev) => !prev);
            }}
            className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
          >
            <Icon name="user" className="size-3.5 shrink-0" />
            <span className="max-w-[7rem] truncate">{activeActorLabel}</span>
            <Icon name="arrow-down-s" className="size-3 shrink-0 text-muted-foreground" />
          </Button>
          {roleMenuOpen ? (
            <div
              role="menu"
              data-preview-role-menu="true"
              className="absolute inset-e-0 top-full z-30 mt-1 w-52 rounded-md border border-border bg-popover p-1 shadow-lg"
            >
              {actors.map((actor) => (
                <button
                  key={actor.actor_id}
                  type="button"
                  role="menuitem"
                  data-preview-role-option={actor.actor_id}
                  onClick={() => void handleSelectActor(actor.actor_id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-start text-xs transition-colors hover:bg-muted',
                    selectedActorId === actor.actor_id && 'bg-interactive-selection font-medium',
                  )}
                >
                  <span className="truncate">{actor.label}</span>
                  <span className="shrink-0 text-[0.625rem] text-muted-foreground">{actor.role}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div ref={themeMenuRef} className="relative shrink-0">
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-preview-theme-trigger="true"
            aria-expanded={themeMenuOpen}
            onClick={() => {
              setRoleMenuOpen(false);
              setPortPopoverOpen(false);
              setThemeMenuOpen((prev) => !prev);
            }}
            className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
          >
            <Icon name="palette" className="size-3.5 shrink-0" />
            <span>主题</span>
            <Icon name="arrow-down-s" className="size-3 shrink-0 text-muted-foreground" />
          </Button>
          {themeMenuOpen ? (
            <div
              role="menu"
              data-preview-theme-menu="true"
              className="absolute inset-e-0 top-full z-30 mt-1 max-h-80 w-64 overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-lg"
            >
              {DESIGN_THEME_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitem"
                  data-preview-theme-option={preset.id}
                  onClick={() => void handleSelectTheme(preset.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-xs transition-colors hover:bg-muted',
                    selectedThemeId === preset.id && 'bg-interactive-selection font-medium',
                  )}
                >
                  <span
                    className="size-3.5 shrink-0 rounded-full border border-border/70"
                    style={{ backgroundColor: preset.tokens['--accent'] ?? '#3b82f6' }}
                  />
                  <span className="min-w-0 flex-1 truncate">{preset.name}</span>
                  <span className="shrink-0 text-[0.625rem] text-muted-foreground">
                    {preset.category.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div ref={portMenuRef} className="relative shrink-0">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-preview-port-trigger="true"
            onClick={() => {
              setRoleMenuOpen(false);
              setThemeMenuOpen(false);
              setPortPopoverOpen((prev) => !prev);
            }}
            className="h-7 shrink-0 whitespace-nowrap px-2 font-mono text-[0.6875rem] text-muted-foreground"
          >
            {matchedTarget ? `:${matchedTarget.port}` : '端口'}
          </Button>
          {portPopoverOpen ? (
            <form
              onSubmit={(event) => void handleConnectPort(event)}
              className="absolute inset-e-0 top-full z-30 mt-1 flex w-48 items-center gap-1.5 rounded-md border border-border bg-popover p-2 shadow-lg"
            >
              <input
                type="text"
                inputMode="numeric"
                value={previewPortInput}
                onChange={(event) => setPreviewPortInput(event.target.value)}
                aria-label="前端开发服务端口"
                className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 font-mono text-xs"
              />
              <Button
                type="submit"
                size="sm"
                disabled={previewTargetRegistering}
                className="h-7 shrink-0 whitespace-nowrap px-2 text-xs"
              >
                连接
              </Button>
            </form>
          ) : null}
        </div>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="在新标签页打开预览"
          data-preview-open-external="true"
          onClick={() => window.open(iframeSrc, '_blank', 'noopener,noreferrer')}
          className="h-7 w-7 shrink-0"
        >
          <Icon name="external-link" className="size-3.5" />
        </Button>
      </div>

      {previewPickedChips.length > 0 ? (
        <div
          data-preview-picked-strip="true"
          className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/60 bg-muted/10 px-2.5 py-1"
        >
          {previewPickedChips.map((chip) => (
            <span
              key={chip.id}
              onMouseEnter={() => {
                postMessageToPreviewFrame(iframeRef.current, {
                  source: 'oc-app-preview-host',
                  type: 'highlight-selector',
                  payload: { selector: chip.selector },
                });
              }}
              onMouseLeave={() => {
                postMessageToPreviewFrame(iframeRef.current, {
                  source: 'oc-app-preview-host',
                  type: 'clear-highlight',
                  payload: { clear: true },
                });
              }}
              className="inline-flex max-w-[18rem] items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[0.6875rem] text-foreground"
            >
              <Icon name="focus-3" className="size-3 shrink-0 text-primary" />
              <span className="truncate font-medium">{chip.fileLine || chip.selector}</span>
              <span className="truncate text-muted-foreground">{chip.snippet}</span>
              <button
                type="button"
                aria-label="移除点选元素"
                onClick={() => removePickedElement(chip.id)}
                className="ms-0.5 inline-flex size-3.5 shrink-0 items-center justify-center rounded-full hover:bg-muted"
              >
                <Icon name="close" className="size-2.5" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 items-stretch justify-center overflow-hidden bg-muted/30">
        <div
          className={cn(
            'relative h-full bg-background transition-[width]',
            previewViewport === 'mobile'
              ? 'w-[390px] max-w-full border-x border-border shadow-xl'
              : 'w-full',
          )}
        >
          <iframe
            key={`${workspaceKey}:${previewReloadNonce}`}
            ref={iframeRef}
            title="App Studio Live Preview"
            data-app-preview-iframe="true"
            src={iframeSrc}
            className="h-full w-full border-0 bg-background"
          />
        </div>

        {previewRuntimeError ? (
          <div
            role="alert"
            data-preview-error-banner="true"
            className="absolute inset-x-3 bottom-3 z-30 flex items-start justify-between gap-3 rounded-lg border border-destructive/40 bg-background/95 p-3 shadow-xl backdrop-blur"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <Icon name="error-warning" className="mt-0.5 size-4 shrink-0 text-destructive" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-destructive">
                  <span className="shrink-0 uppercase">{previewRuntimeError.kind}</span>
                  {previewRuntimeError.url ? (
                    <span className="truncate font-mono text-[0.6875rem] text-muted-foreground">
                      {previewRuntimeError.url}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 line-clamp-2 break-words text-xs text-foreground">
                  {previewRuntimeError.message}
                </p>
                {previewRuntimeError.aiFixDispatched ? (
                  <p className="mt-1 text-[0.6875rem] text-emerald-600">
                    已将报错上下文写入对话输入框，可直接发送或补充说明。
                  </p>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                data-preview-ai-fix-btn="true"
                onClick={() => dispatchAiFix(previewRuntimeError)}
                className="h-7 shrink-0 gap-1 whitespace-nowrap px-2.5 text-xs"
              >
                <Icon name="sparkling-2" className="size-3.5 shrink-0" />
                <span>一键让 AI 修复</span>
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="关闭报错横幅"
                onClick={() => setPreviewRuntimeError(null)}
                className="h-7 w-7 shrink-0"
              >
                <Icon name="close" className="size-3.5" />
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
