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
  type PreviewElementTextEdited,
  type PreviewPickedElementInspection,
} from '@/hooks/useAppStudioPreviewBridge';
import {
  usePreviewViewportResize,
  useResetOnWorkspaceChange,
} from '@/hooks/useAppStudioPreviewDesign';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { usePreviewDiscoveredRoutes } from '@/hooks/useAppStudioWorkspaceHooks';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import {
  extractStorageAuthEntries,
  resolveEffectivePreviewTarget,
  resolvePreviewWorkspaceKey,
  useAppStudioStageStore,
} from '@/stores/useAppStudioStageStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { PreviewDrawOverlay } from './PreviewDrawOverlay';
import { applyPreviewIdentity } from './previewIdentity';
import { normalizeRoutePath } from './previewRoutes';
import { PreviewToolbar } from './PreviewToolbar';
import { PreviewVisualInspector } from './PreviewVisualInspector';
import {
  buildDraftFromPreset,
  renderUnifiedThemeCss,
  type ThemeColorMode,
  type ThemeCustomizerDraft,
  type ThemeFontPresetId,
} from './themeTokenBridge';
import {
  applyDirectTextEditsToSource,
  buildVisualEditsBatchPrompt,
  hasStagedChanges,
  type EditableStyleKey,
  type StagedVisualEdit,
} from './visualEditTypes';

interface LivePreviewPaneProps {
  enabled?: boolean;
  onRetry?: () => void;
  draftPrototypeUrl?: string | null;
  defaultPort?: number;
  toolbarContainer?: HTMLElement | null;
  drawerTarget?: string | null;
  compactToolbar?: boolean;
}

export const LivePreviewPane: React.FC<LivePreviewPaneProps> = ({
  enabled = true,
  onRetry,
  draftPrototypeUrl = null,
  toolbarContainer = null,
  drawerTarget,
  compactToolbar = false,
}) => {
  const { t } = useI18n();
  const { activeProject } = useActiveProjectLayoutMode();
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeTargetDir = useAppStudioStore((state) => state.activeTargetDirectory);
  const previewPath = useAppStudioStore((state) => state.previewPath);
  const setPreviewPath = useAppStudioStore((state) => state.setPreviewPath);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const runtimeApis = React.useContext(RuntimeAPIContext);

  const previewViewport = useAppStudioStageStore((state) => state.previewViewport);
  const previewCustomWidth = useAppStudioStageStore((state) => state.previewCustomWidth);
  const setPreviewViewport = useAppStudioStageStore((state) => state.setPreviewViewport);
  const setPreviewCustomWidth = useAppStudioStageStore((state) => state.setPreviewCustomWidth);
  const previewPickMode = useAppStudioStageStore((state) => state.previewPickMode);
  const setPreviewPickMode = useAppStudioStageStore((state) => state.setPreviewPickMode);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const effectiveTargetDir = activeTargetDir || activeProject?.path || null;
  const workspaceKey = resolvePreviewWorkspaceKey(activeSliceId, effectiveTargetDir);
  const previewReloadNonce = useAppStudioStageStore((state) => state.previewReloadByWorkspace[workspaceKey] ?? 0);
  const bumpPreviewReload = useAppStudioStageStore((state) => state.bumpPreviewReload);
  const previewTargets = useAppStudioStageStore((state) => state.previewTargets);
  const defaultPreviewTarget = useAppStudioStageStore((state) => state.defaultPreviewTarget);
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
  const normalizedActiveTargetDir = effectiveTargetDir
    ? normalizeStudioDirectory(effectiveTargetDir) || effectiveTargetDir
    : null;
  const selectedActorId = useAppStudioStageStore((state) => {
    if (!normalizedActiveTargetDir) return null;
    return enabled
      ? state.selectedActorIdByDir[normalizedActiveTargetDir]
      : state.draftActorIdByDir[normalizedActiveTargetDir];
  });
  const setDraftPreviewActor = useAppStudioStageStore((state) => state.setDraftPreviewActor);
  const selectPreviewActor = useAppStudioStageStore((state) => state.selectPreviewActor);

  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);
  const canvasHostRef = React.useRef<HTMLDivElement | null>(null);
  const frameBoxRef = React.useRef<HTMLDivElement | null>(null);
  const matchedTarget = resolveEffectivePreviewTarget(previewTargets, defaultPreviewTarget, workspaceKey);

  const themeRequestGenRef = React.useRef(0);
  const actorRequest = React.useRef(0);
  const [actorError, setActorError] = React.useState(false);
  const [drawMode, setDrawMode] = React.useState(false);
  const {
    resizingWidth,
    handleResizePointerDown,
    handleResizePointerMove,
    handleResizePointerEnd,
  } = usePreviewViewportResize({
    canvasHostRef,
    frameBoxRef,
    onWidthChange: setPreviewCustomWidth,
  });
  const [activeInspection, setActiveInspection] = React.useState<PreviewPickedElementInspection | null>(null);
  const [stagedEditsBySelector, setStagedEditsBySelector] = React.useState<Record<string, StagedVisualEdit>>({});
  const [inspectorStatus, setInspectorStatus] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [applyingDirectEdits, setApplyingDirectEdits] = React.useState(false);
  const [themeDraftOverride, setThemeDraftOverride] = React.useState<ThemeCustomizerDraft | null>(null);
  const [themeSaving, setThemeSaving] = React.useState(false);
  const [themeSaveStatus, setThemeSaveStatus] = React.useState<{ ok: boolean; message: string } | null>(null);

  useResetOnWorkspaceChange(workspaceKey, () => {
    themeRequestGenRef.current += 1;
    actorRequest.current += 1;
    setActorError(false);
    setDrawMode(false);
    setActiveInspection(null);
    setStagedEditsBySelector({});
    setInspectorStatus(null);
    setThemeDraftOverride(null);
    setThemeSaveStatus(null);
  });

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
  const isDraftPrototype = !enabled && Boolean(draftPrototypeUrl);
  const activeSettings = normalizedActiveTargetDir ? settingsByDir[normalizedActiveTargetDir] : undefined;
  const activeAuth = normalizedActiveTargetDir ? previewAuthByDir[normalizedActiveTargetDir] : undefined;
  const draftIframeSrc = React.useMemo(() => {
    if (!draftPrototypeUrl) return 'about:blank';
    if (!selectedActorId) return draftPrototypeUrl;
    const separator = draftPrototypeUrl.includes('?') ? '&' : '?';
    return `${draftPrototypeUrl}${separator}role=${encodeURIComponent(selectedActorId)}`;
  }, [draftPrototypeUrl, selectedActorId]);
  const iframeSrc = enabled ? frameSrc : draftIframeSrc;

  const { routeOptions, handleRoutesDiscovered } = usePreviewDiscoveredRoutes({
    enabled,
    workspaceKey,
    previewReloadNonce,
    targetDirectory: effectiveTargetDir,
    previewPath,
    filesApi: runtimeApis?.files,
  });

  const availablePresets = activeSettings?.available_presets ?? [];
  const findPreset = (id: string | null | undefined) =>
    id ? availablePresets.find((item) => item.id === id) : undefined;
  const selectedThemeId = activeSettings?.theme_preset ?? null;
  const effectiveThemeDraft: ThemeCustomizerDraft =
    themeDraftOverride ?? buildDraftFromPreset(findPreset(selectedThemeId));
  const toolbarActors = React.useMemo(() => {
    const actors = activeAuth?.actors ?? [
      { actor_id: 'guest', label: '游客（未登录）', role: 'anonymous', available: true, authenticated: false },
    ];
    return isDraftPrototype ? actors.map((actor) => ({ ...actor, available: true })) : actors;
  }, [activeAuth?.actors, isDraftPrototype]);

  const handleElementPicked = React.useCallback((inspection: PreviewPickedElementInspection) => {
    setActiveInspection(inspection);
    setInspectorStatus(null);
  }, []);

  const handleElementTextEdited = React.useCallback((edit: PreviewElementTextEdited) => {
    setInspectorStatus(null);
    setStagedEditsBySelector((prev) => {
      const existing = prev[edit.selector];
      const next: StagedVisualEdit = existing
        ? {
            ...existing,
            nextText: edit.nextText,
          }
        : {
            selector: edit.selector,
            tag: edit.tag,
            fileLine: edit.fileLine,
            originalText: edit.originalText,
            nextText: edit.nextText,
            originalStyles: {},
            nextStyles: {},
          };
      if (!hasStagedChanges(next)) {
        const { [edit.selector]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [edit.selector]: next };
    });
  }, []);

  useAppStudioRuntimeBootstrap({
    enabled: true,
    targetDirectory: enabled || isDraftPrototype ? effectiveTargetDir : null,
    previewMode: isDraftPrototype ? 'draft' : 'live',
  });
  usePreviewPostMessageBridge({
    enabled,
    iframeRef,
    targetDirectory: effectiveTargetDir,
    sessionId: currentSessionId,
    previewPath,
    onRouteSync: markRouteChangedFromIframe,
    onRoutesDiscovered: handleRoutesDiscovered,
    onElementPicked: handleElementPicked,
    onElementTextEdited: handleElementTextEdited,
  });

  const handleTogglePickMode = () => {
    const next = !previewPickMode;
    if (next) setDrawMode(false);
    setPreviewPickMode(next);
    postMessageToPreviewFrame(iframeRef.current, {
      source: 'oc-app-preview-host',
      type: 'set-pick-mode',
      payload: { enabled: next },
    });
  };

  const handleToggleDrawMode = () => {
    const next = !drawMode;
    if (next && previewPickMode) {
      setPreviewPickMode(false);
      postMessageToPreviewFrame(iframeRef.current, {
        source: 'oc-app-preview-host',
        type: 'set-pick-mode',
        payload: { enabled: false },
      });
    }
    setDrawMode(next);
  };

  const handleRefresh = () => {
    if (onRetry) return onRetry();
    setPreviewRuntimeError(null);
    setActiveInspection(null);
    setStagedEditsBySelector({});
    setInspectorStatus(null);
    bumpPreviewReload(workspaceKey);
  };

  const handleIframeLoad = () => {
    if (isDraftPrototype) {
      const currentActor = toolbarActors.find((item) => item.actor_id === selectedActorId);
      if (currentActor) {
        postMessageToPreviewFrame(
          iframeRef.current,
          {
            source: 'oc-app-preview-host',
            type: 'set-preview-actor',
            payload: {
              actorId: currentActor.actor_id,
              role: currentActor.role,
              label: currentActor.label,
              authenticated: currentActor.authenticated,
            },
          },
          '*',
        );
      }
      postMessageToPreviewFrame(
        iframeRef.current,
        {
          source: 'oc-app-preview-host',
          type: 'set-preview-route',
          payload: { path: normalizeRoutePath(previewPath) },
        },
        '*',
      );
      return;
    }
    if (!enabled) return;
    markIframeLoaded();
    if (previewPickMode) {
      postMessageToPreviewFrame(iframeRef.current, {
        source: 'oc-app-preview-host',
        type: 'set-pick-mode',
        payload: { enabled: true },
      });
    }
    if (themeDraftOverride) {
      pushThemeDraftToIframe(themeDraftOverride);
    }
  };

  const navigateToRoute = (rawPath: string) => {
    const normalized = normalizeRoutePath(rawPath);
    commitManualRouteNavigation(normalized);
    setPreviewPath(normalized);
    writePreviewPathQueryParam(normalized);
    if (isDraftPrototype) {
      postMessageToPreviewFrame(
        iframeRef.current,
        {
          source: 'oc-app-preview-host',
          type: 'set-preview-route',
          payload: { path: normalized },
        },
        '*',
      );
    }
  };

  const handleRouteSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    navigateToRoute(routeDraft);
  };

  const handleSelectActor = async (actorId: string) => {
    const request = ++actorRequest.current;
    const frame = iframeRef.current;
    const actor = toolbarActors.find((item) => item.actor_id === actorId);
    if (isDraftPrototype) {
      if (!actor) {
        setActorError(true);
        return;
      }
      setActorError(false);
      if (effectiveTargetDir) {
        setDraftPreviewActor(effectiveTargetDir, actor.actor_id);
      }
      if (frame) {
        postMessageToPreviewFrame(
          frame,
          {
            source: 'oc-app-preview-host',
            type: 'set-preview-actor',
            payload: {
              actorId: actor.actor_id,
              role: actor.role,
              label: actor.label,
              authenticated: actor.authenticated,
            },
          },
          '*',
        );
      }
      return;
    }
    if (!effectiveTargetDir || !enabled || !frame || !actor?.available) {
      setActorError(true);
      return;
    }
    setActorError(false);
    const current = () => request === actorRequest.current && frame === iframeRef.current;
    const applied = await selectPreviewActor(effectiveTargetDir, actorId, async (auth) => {
      if (!current() || auth.authenticated !== actor.authenticated) return false;
      if (auth.preview_port && auth.preview_port !== matchedTarget?.port) return false;
      const entries = extractStorageAuthEntries(auth);
      if (auth.authenticated && !entries.some((entry) => entry.value)) return false;
      return await applyPreviewIdentity(frame, entries) && current();
    });
    if (current()) setActorError(!applied);
  };

  const pushThemeDraftToIframe = (nextDraft: ThemeCustomizerDraft) => {
    const preset = findPreset(nextDraft.presetId);
    const cssText = renderUnifiedThemeCss(nextDraft, preset);
    postMessageToPreviewFrame(iframeRef.current, {
      source: 'oc-app-preview-host',
      type: 'apply-theme-css',
      payload: { cssText, colorMode: nextDraft.mode },
    });
  };

  const handleSelectTheme = async (presetId: string) => {
    const requestGen = ++themeRequestGenRef.current;
    const preset = findPreset(presetId);
    const nextDraft = buildDraftFromPreset(preset);
    setThemeDraftOverride(nextDraft);
    setThemeSaveStatus(null);
    pushThemeDraftToIframe(nextDraft);
    if (!effectiveTargetDir) return;
    setThemeSaving(true);
    try {
      const updated = await applyThemePreset(effectiveTargetDir, presetId);
      if (themeRequestGenRef.current !== requestGen) return;
      if (updated?.tokens_css) {
        postMessageToPreviewFrame(iframeRef.current, {
          source: 'oc-app-preview-host',
          type: 'apply-theme-css',
          payload: { cssText: updated.tokens_css, colorMode: nextDraft.mode },
        });
      }
      if (updated) {
        setThemeSaveStatus({
          ok: true,
          message: `已同步 ${updated.tokens_css_path || 'knowledge/ui/tokens.css'}`,
        });
      }
    } finally {
      if (themeRequestGenRef.current === requestGen) {
        setThemeSaving(false);
      }
    }
  };

  const handleUpdateThemeDraft = (patch: Partial<ThemeCustomizerDraft>) => {
    themeRequestGenRef.current += 1;
    const nextDraft: ThemeCustomizerDraft = { ...effectiveThemeDraft, ...patch };
    setThemeDraftOverride(nextDraft);
    setThemeSaveStatus(null);
    pushThemeDraftToIframe(nextDraft);
  };

  const handlePersistThemeCss = async () => {
    if (!effectiveTargetDir) return;
    setThemeSaving(true);
    setThemeSaveStatus(null);
    try {
      if (effectiveThemeDraft.presetId && effectiveTargetDir) {
        const updated = await applyThemePreset(effectiveTargetDir, effectiveThemeDraft.presetId);
        if (updated) {
          setThemeSaveStatus({
            ok: true,
            message: `已写入 ${updated.tokens_css_path || 'knowledge/ui/tokens.css'}`,
          });
          return;
        }
      }
      const tokensPath = activeSettings?.tokens_css_path?.trim();
      if (tokensPath && runtimeApis?.files?.writeFile) {
        const preset = findPreset(effectiveThemeDraft.presetId);
        const cssText = renderUnifiedThemeCss(effectiveThemeDraft, preset);
        await runtimeApis.files.writeFile(tokensPath, cssText);
        setThemeSaveStatus({ ok: true, message: `已写入 ${tokensPath}` });
        return;
      }
      setThemeSaveStatus({ ok: false, message: '请先选择主题预设或连接 FDA Studio 服务。' });
    } catch (error) {
      setThemeSaveStatus({
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setThemeSaving(false);
    }
  };

  const handleResetTheme = () => {
    themeRequestGenRef.current += 1;
    setThemeDraftOverride(null);
    setThemeSaveStatus(null);
    postMessageToPreviewFrame(iframeRef.current, {
      source: 'oc-app-preview-host',
      type: 'apply-theme-css',
      payload: { cssText: '', colorMode: null },
    });
  };

  const stagedEditsList = Object.values(stagedEditsBySelector).filter(hasStagedChanges);
  const currentStagedEdit = activeInspection
    ? (stagedEditsBySelector[activeInspection.selector] ?? null)
    : null;

  const updateActiveElementEdit = (patch: {
    text?: string;
    styleKey?: EditableStyleKey;
    styleValue?: string;
  }) => {
    if (!activeInspection) return;
    setInspectorStatus(null);
    const selector = activeInspection.selector;
    setStagedEditsBySelector((prev) => {
      const base: StagedVisualEdit = prev[selector] ?? {
        selector,
        tag: activeInspection.tag,
        fileLine: activeInspection.fileLine,
        originalText: activeInspection.text,
        originalStyles: { ...activeInspection.styles },
        nextStyles: {},
      };
      const nextStyles = { ...base.nextStyles };
      if (patch.styleKey) {
        if (patch.styleValue !== undefined && patch.styleValue !== '') {
          nextStyles[patch.styleKey] = patch.styleValue;
        } else {
          delete nextStyles[patch.styleKey];
        }
      }
      const next: StagedVisualEdit = {
        ...base,
        nextText: patch.text !== undefined ? patch.text : base.nextText,
        nextStyles,
      };
      if (!hasStagedChanges(next)) {
        const { [selector]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [selector]: next };
    });

    postMessageToPreviewFrame(iframeRef.current, {
      source: 'oc-app-preview-host',
      type: 'apply-element-preview-edit',
      payload: {
        selector,
        text: patch.text,
        styles: patch.styleKey && patch.styleValue !== undefined
          ? { [patch.styleKey]: patch.styleValue }
          : undefined,
      },
    });
  };

  const handleApplyDirectToSource = async () => {
    if (!effectiveTargetDir || !runtimeApis?.files || stagedEditsList.length === 0) return;
    setApplyingDirectEdits(true);
    setInspectorStatus(null);
    try {
      const result = await applyDirectTextEditsToSource({
        edits: stagedEditsList,
        targetDirectory: effectiveTargetDir,
        filesApi: runtimeApis.files,
      });
      const nextRecord: Record<string, StagedVisualEdit> = {};
      for (const rem of result.remainingEdits) {
        if (hasStagedChanges(rem)) nextRecord[rem.selector] = rem;
      }
      setStagedEditsBySelector(nextRecord);
      for (const [selector, committedText] of Object.entries(result.appliedTextBySelector)) {
        postMessageToPreviewFrame(iframeRef.current, {
          source: 'oc-app-preview-host',
          type: 'commit-element-text-baseline',
          payload: { selector, text: committedText },
        });
      }
      setActiveInspection((prev) =>
        prev && result.appliedTextBySelector[prev.selector] !== undefined
          ? { ...prev, text: result.appliedTextBySelector[prev.selector] }
          : prev,
      );
      if (result.appliedCount > 0) {
        const remainNote =
          result.remainingEdits.length > 0
            ? `，其余 ${result.remainingEdits.length} 处样式可点击「批量发给 AI」`
            : '';
        setInspectorStatus({
          ok: true,
          text: `已直接写入 ${result.appliedFiles.join('、')}${remainNote}`,
        });
      } else {
        setInspectorStatus({
          ok: false,
          text: result.errors[0] ?? '未匹配到可直写的文案位置，请点击「批量发给 AI」。',
        });
      }
    } finally {
      setApplyingDirectEdits(false);
    }
  };

  const handleDispatchBatchToAi = () => {
    if (stagedEditsList.length === 0) return;
    const prompt = buildVisualEditsBatchPrompt(stagedEditsList, previewPath);
    useInputStore.getState().setPendingInputText(prompt, 'append');
    setInspectorStatus({
      ok: true,
      text: `已将 ${stagedEditsList.length} 个元素的修改写入对话输入框`,
    });
  };

  const handleResetAllVisualEdits = () => {
    setStagedEditsBySelector({});
    setInspectorStatus(null);
    postMessageToPreviewFrame(iframeRef.current, {
      source: 'oc-app-preview-host',
      type: 'reset-all-preview-edits',
      payload: { clear: true },
    });
  };

  const handleAttachAnnotation = async (payload: { file: File | null; promptText: string }) => {
    const inputStore = useInputStore.getState();
    let attachedFilename: string | null = null;
    if (payload.file) {
      await inputStore.addAttachedFile(
        payload.file,
        inputStore.composerAddress?.attachments,
        (files) => {
          attachedFilename = files[0]?.filename ?? null;
        },
      );
    }
    const citationPrefix = attachedFilename ? `@${attachedFilename}\n` : '';
    inputStore.setPendingInputText(`${citationPrefix}${payload.promptText}`, 'append');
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
      drawerTarget={drawerTarget}
      compactToolbar={compactToolbar}
      previewPickMode={previewPickMode}
      previewDrawMode={drawMode}
      previewViewport={previewViewport}
      previewCustomWidth={previewCustomWidth}
      previewPath={previewPath}
      routeDraft={routeDraft}
      routeOptions={routeOptions}
      actors={toolbarActors}
      selectedActorId={selectedActorId}
      themePresets={availablePresets}
      themeDraft={effectiveThemeDraft}
      themeSaving={themeSaving}
      themeSaveStatus={themeSaveStatus}
      canPersistThemeCss={Boolean(
        (effectiveThemeDraft.presetId && effectiveTargetDir) ||
          (activeSettings?.tokens_css_path && runtimeApis?.files?.writeFile),
      )}
      matchedPort={matchedTarget?.port ?? null}
      previewPortInput={previewPortInput}
      previewTargetRegistering={previewTargetRegistering}
      iframeSrc={iframeSrc}
      onTogglePickMode={handleTogglePickMode}
      onToggleDrawMode={handleToggleDrawMode}
      onSelectViewport={setPreviewViewport}
      onRefresh={handleRefresh}
      onRouteDraftChange={setRouteDraft}
      onSelectRoute={navigateToRoute}
      onSubmitRoute={handleRouteSubmit}
      onSelectActor={(id) => void handleSelectActor(id)}
      onSelectTheme={(id) => void handleSelectTheme(id)}
      onChangeThemeMode={(mode: ThemeColorMode) => handleUpdateThemeDraft({ mode })}
      onChangeThemeAccent={(accentColor: string) => handleUpdateThemeDraft({ accentColor })}
      onChangeThemeRadius={(radiusPx: number) => handleUpdateThemeDraft({ radiusPx })}
      onChangeThemeFont={(fontPreset: ThemeFontPresetId) => handleUpdateThemeDraft({ fontPreset })}
      onPersistThemeCss={() => void handlePersistThemeCss()}
      onResetTheme={handleResetTheme}
      onPortInputChange={setPreviewPortInput}
      onConnectPort={(event) => void handleConnectPort(event)}
    />
  );

  const frameWidthStyle =
    previewViewport === 'custom' && previewCustomWidth
      ? { width: `${previewCustomWidth}px` }
      : undefined;

  return (
    <div data-live-preview-pane="true" className="relative flex h-full min-h-0 flex-col bg-background">
      {toolbarContainer ? createPortal(toolbarNode, toolbarContainer) : toolbarNode}
      {actorError && (
        <div role="alert" data-preview-role-error className="shrink-0 border-b border-edge-muted px-3 py-1 text-xs text-destructive">
          {t('studio.preview.roleFailed')}
        </div>
      )}

      {isDraftPrototype ? (
        <div
          data-draft-prototype-banner="true"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-edge-muted bg-muted/20 px-3 py-1 text-[0.6875rem] text-muted-foreground"
        >
          <span className="truncate">草稿 HTML 原型预览 · 确认页面设计后可点击右上角生成架构设计</span>
        </div>
      ) : null}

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

      <div
        ref={canvasHostRef}
        className="relative flex min-h-0 flex-1 items-stretch justify-center overflow-hidden bg-muted/30"
      >
        <div
          ref={frameBoxRef}
          data-preview-viewport-frame={previewViewport}
          style={frameWidthStyle}
          className={cn(
            'relative h-full max-w-full bg-background',
            !resizingWidth && 'transition-[width]',
            previewViewport === 'mobile' && 'w-[390px] border-x border-border shadow-xl',
            previewViewport === 'tablet' && 'w-[768px] border-x border-border shadow-xl',
            previewViewport === 'custom' && 'border-x border-border shadow-xl',
            previewViewport === 'desktop' && 'w-full',
          )}
        >
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整预览宽度（起始侧）"
            data-preview-resize-handle="start"
            onPointerDown={handleResizePointerDown('start')}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerEnd}
            onPointerCancel={handleResizePointerEnd}
            onLostPointerCapture={handleResizePointerEnd}
            className="absolute inset-y-0 inset-s-0 z-10 w-1.5 cursor-ew-resize bg-transparent transition-colors hover:bg-primary/40"
          />
          <iframe
            key={`${workspaceKey}:${previewReloadNonce}:${isDraftPrototype ? 'draft' : 'live'}`}
            ref={iframeRef}
            title="App Studio Live Preview"
            data-app-preview-iframe="true"
            src={iframeSrc}
            sandbox={isDraftPrototype ? 'allow-scripts allow-forms' : undefined}
            onLoad={handleIframeLoad}
            className={cn('h-full w-full border-0 bg-background', resizingWidth && 'pointer-events-none')}
          />
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整预览宽度（结束侧）"
            data-preview-resize-handle="end"
            onPointerDown={handleResizePointerDown('end')}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerEnd}
            onPointerCancel={handleResizePointerEnd}
            onLostPointerCapture={handleResizePointerEnd}
            className="absolute inset-y-0 inset-e-0 z-10 w-1.5 cursor-ew-resize bg-transparent transition-colors hover:bg-primary/40"
          />

          {drawMode ? (
            <PreviewDrawOverlay
              iframeRef={iframeRef}
              previewPath={previewPath}
              onAttachCapture={handleAttachAnnotation}
              onClose={() => setDrawMode(false)}
            />
          ) : null}
        </div>

        {activeInspection && !drawMode ? (
          <PreviewVisualInspector
            key={activeInspection.selector}
            inspection={activeInspection}
            targetDirectory={effectiveTargetDir}
            currentEdit={currentStagedEdit}
            stagedEdits={stagedEditsList}
            applyingDirect={applyingDirectEdits}
            statusMessage={inspectorStatus}
            onSelectAncestor={(selector) => {
              postMessageToPreviewFrame(iframeRef.current, {
                source: 'oc-app-preview-host',
                type: 'select-element-by-selector',
                payload: { selector },
              });
            }}
            onStartInlineTextEdit={(selector) => {
              postMessageToPreviewFrame(iframeRef.current, {
                source: 'oc-app-preview-host',
                type: 'start-inline-text-edit',
                payload: { selector },
              });
            }}
            onChangeText={(nextText) => updateActiveElementEdit({ text: nextText })}
            onChangeStyle={(styleKey, styleValue) =>
              updateActiveElementEdit({ styleKey, styleValue })
            }
            onOpenSourceFile={(fileLine) => {
              const filePath = fileLine.replace(/:\d+$/, '');
              openCodeDrawer({
                mode: 'file',
                filePath,
                targetDirectory: effectiveTargetDir,
              });
            }}
            onApplyDirectToSource={() => void handleApplyDirectToSource()}
            onDispatchBatchToAi={handleDispatchBatchToAi}
            onResetAll={handleResetAllVisualEdits}
            onClose={() => setActiveInspection(null)}
          />
        ) : null}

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
