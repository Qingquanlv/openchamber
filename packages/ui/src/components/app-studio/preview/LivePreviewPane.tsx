import React from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import {
  postMessageToPreviewFrame,
  useAppStudioRuntimeBootstrap,
  usePreviewIframeNavigation,
  usePreviewPostMessageBridge,
  useUrlPreviewPathSync,
  writePreviewPathQueryParam,
} from '@/hooks/useAppStudioPreviewBridge';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { usePreviewDiscoveredRoutes } from '@/hooks/useAppStudioWorkspaceHooks';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import {
  extractStorageAuthEntries,
  resolvePreviewWorkspaceKey,
  useAppStudioStageStore,
} from '@/stores/useAppStudioStageStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { resolveThemeCssText } from './designThemePresets';
import { normalizeRoutePath } from './previewRoutes';
import { PreviewToolbar } from './PreviewToolbar';

interface LivePreviewPaneProps {
  enabled?: boolean;
  defaultPort?: number;
  toolbarContainer?: HTMLElement | null;
  compactToolbar?: boolean;
  ultraCompactToolbar?: boolean;
}

export const LivePreviewPane: React.FC<LivePreviewPaneProps> = ({
  enabled = true,
  toolbarContainer = null,
  compactToolbar = false,
  ultraCompactToolbar = false,
}) => {
  const { activeProject } = useActiveProjectLayoutMode();
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const previewPath = useAppStudioStore((state) => state.previewPath);
  const setPreviewPath = useAppStudioStore((state) => state.setPreviewPath);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const runtimeApis = React.useContext(RuntimeAPIContext);

  const previewViewport = useAppStudioStageStore((state) => state.previewViewport);
  const setPreviewViewport = useAppStudioStageStore((state) => state.setPreviewViewport);
  const previewPickMode = useAppStudioStageStore((state) => state.previewPickMode);
  const setPreviewPickMode = useAppStudioStageStore((state) => state.setPreviewPickMode);
  const effectiveTargetDir = activeTargetDir || activeProject?.path || null;
  const workspaceKey = resolvePreviewWorkspaceKey(activeSliceId, effectiveTargetDir);
  const previewReloadNonce = useAppStudioStageStore((state) => state.previewReloadByWorkspace[workspaceKey] ?? 0);
  const bumpPreviewReload = useAppStudioStageStore((state) => state.bumpPreviewReload);
  const previewTargets = useAppStudioStageStore((state) => state.previewTargets);
  const previewPortInput = useAppStudioStageStore((state) => state.previewPortInput);
  const setPreviewPortInput = useAppStudioStageStore((state) => state.setPreviewPortInput);
  const registerPreviewTarget = useAppStudioStageStore((state) => state.registerPreviewTarget);
  const previewTargetRegistering = useAppStudioStageStore((state) => state.previewTargetRegistration?.() ?? false);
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

  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const matchedTarget = previewTargets.find((item) => item.workspaceKey === workspaceKey) ?? null;

  useUrlPreviewPathSync(enabled);
  const {
    frameSrc,
    routeDraft,
    setRouteDraft,
    markIframeLoaded,
    markRouteChangedFromIframe,
    commitManualRouteNavigation,
  } = usePreviewIframeNavigation({
    enabled,
    workspaceKey,
    previewReloadNonce,
    previewPath,
    iframeRef,
  });
  const iframeSrc = enabled ? frameSrc : 'about:blank';

  const { routeOptions, handleRoutesDiscovered } = usePreviewDiscoveredRoutes({
    enabled,
    workspaceKey,
    previewReloadNonce,
    targetDirectory: effectiveTargetDir,
    previewPath,
    filesApi: runtimeApis?.files,
  });

  const activeSettings = activeTargetDir ? settingsByDir[activeTargetDir] : undefined;
  const activeAuth = activeTargetDir ? previewAuthByDir[activeTargetDir] : undefined;
  const selectedActorId = activeTargetDir ? selectedActorIdByDir[activeTargetDir] : null;
  const selectedThemeId = activeSettings?.theme_preset ?? null;
  const actors = activeAuth?.actors ?? [
    { actor_id: 'guest', label: '游客（未登录）', role: 'anonymous', available: true, authenticated: false },
  ];
  const activeActorLabel =
    actors.find((actor) => actor.actor_id === selectedActorId)?.label ?? '预览角色';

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
    onRouteSync: markRouteChangedFromIframe,
    onRoutesDiscovered: handleRoutesDiscovered,
  });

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
    bumpPreviewReload(workspaceKey);
    try {
      iframeRef.current?.contentWindow?.location.reload();
    } catch {
      void 0;
    }
  };

  const navigateToRoute = (rawPath: string) => {
    const normalized = normalizeRoutePath(rawPath);
    commitManualRouteNavigation(normalized);
    setPreviewPath(normalized);
    writePreviewPathQueryParam(normalized);
  };

  const handleRouteSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigateToRoute(routeDraft);
  };

  const handleSelectActor = async (actorId: string) => {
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
    await registerPreviewTarget({ workspaceKey, port: parsedPort });
  };

  const toolbarNode = (
    <PreviewToolbar
      standalone={!toolbarContainer}
      compactToolbar={compactToolbar}
      ultraCompactToolbar={ultraCompactToolbar}
      previewPickMode={previewPickMode}
      previewViewport={previewViewport}
      previewPath={previewPath}
      routeDraft={routeDraft}
      routeOptions={routeOptions}
      actors={actors}
      activeActorLabel={activeActorLabel}
      selectedActorId={selectedActorId}
      selectedThemeId={selectedThemeId}
      matchedPort={matchedTarget?.port ?? null}
      previewPortInput={previewPortInput}
      previewTargetRegistering={previewTargetRegistering}
      iframeSrc={iframeSrc}
      onTogglePickMode={handleTogglePickMode}
      onSelectViewport={setPreviewViewport}
      onRefresh={handleRefresh}
      onRouteDraftChange={setRouteDraft}
      onSelectRoute={navigateToRoute}
      onSubmitRoute={handleRouteSubmit}
      onSelectActor={(id) => void handleSelectActor(id)}
      onSelectTheme={(id) => void handleSelectTheme(id)}
      onPortInputChange={setPreviewPortInput}
      onConnectPort={(event) => void handleConnectPort(event)}
    />
  );

  return (
    <div data-live-preview-pane="true" className="relative flex h-full min-h-0 flex-col bg-background">
      {toolbarContainer ? createPortal(toolbarNode, toolbarContainer) : toolbarNode}

      {previewPickedChips.length > 0 ? (
        <div
          data-preview-picked-strip="true"
          className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-edge-muted bg-muted/10 px-2.5 py-1"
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
              className="inline-flex max-w-[18rem] items-center gap-1 rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 text-[0.6875rem] text-foreground"
            >
              <Icon name="focus-3" className="size-3 shrink-0 text-muted-foreground" />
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
            onLoad={markIframeLoaded}
            className="h-full w-full border-0 bg-background"
          />
        </div>

        {previewRuntimeError ? (
          <div
            role="alert"
            data-preview-error-banner="true"
            className="oc-glass-popover oc-glass-floating absolute inset-x-3 bottom-3 z-30 flex items-start justify-between gap-3 rounded-lg p-3"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <Icon name="error-warning" className="mt-0.5 size-4 shrink-0 text-destructive" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-destructive">
                  <span className="shrink-0 uppercase">{previewRuntimeError.kind}</span>
                  {previewRuntimeError.url ? (
                    <span dir="ltr" className="truncate font-mono text-[0.6875rem] text-muted-foreground">
                      {previewRuntimeError.url}
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 line-clamp-2 break-words text-xs text-foreground">
                  {previewRuntimeError.message}
                </p>
                {previewRuntimeError.aiFixDispatched ? (
                  <p className="mt-1 text-[0.6875rem] text-[var(--status-success)]">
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
