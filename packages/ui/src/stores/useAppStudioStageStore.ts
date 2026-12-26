import { createStudioQualityActions, type Review } from './appStudioQualityAction';
import { captureRuntimeInstance, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { createStudioBuildAction } from './appStudioBuildAction';
import { create } from 'zustand';
import { appStudioApi, AppStudioApiError } from '@/lib/app-studio/apiClient';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import {
  useInlineCommentDraftStore,
  type InlineCommentDraftTarget,
} from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import {
  buildAiFixPromptText,
  buildPreviewIframeSrc,
  DEFAULT_CHAT_PANEL_RATIO,
  extractStorageAuthEntries,
  findProjectDirForTarget,
  formatPreviewTargetOrigin,
  MAX_CHAT_PANEL_RATIO,
  MIN_CHAT_PANEL_RATIO,
  normalizeRevertPaths,
  parseLineNumberFromFileLine,
  reduceBuildStreamEvent,
  resolveEffectivePreviewTarget,
  resolvePreviewWorkspaceKey,
  type AttachPickedElementInput,
  type BlockedGlobalEditState,
  type CodeDrawerMode,
  type DefaultPreviewTarget,
  type DeepAcceptanceProgressState,
  type PickedPreviewElementChip,
  type PreviewAuthData,
  type PreviewRuntimeErrorState,
  type PreviewTargetEntry,
  type PreviewViewportMode,
  type RevertTurnInput,
  type SliceBuildProgressState,
  type StudioSettingsData,
} from './appStudioStageHelpers';

export {
  buildPreviewIframeSrc,
  extractStorageAuthEntries,
  formatPreviewTargetOrigin,
  normalizeRevertPaths,
  reduceBuildStreamEvent,
  resolveEffectivePreviewTarget,
  resolvePreviewWorkspaceKey,
  type CodeDrawerMode,
  type DefaultPreviewTarget,
  type PreviewRuntimeErrorState,
};

const inFlightSettingsLoads = new Map<string, Promise<StudioSettingsData | null>>();
const restorableChipsByDraftId = new Map<string, PickedPreviewElementChip>();

export interface AppStudioStageState {
  codeDrawerOpen: boolean;
  codeDrawerMode: CodeDrawerMode;
  codeDrawerFilePath: string | null;
  codeDrawerTargetDirectory: string | null;
  chatPanelRatio: number;
  previewViewport: PreviewViewportMode;
  previewCustomWidth: number | null;
  previewPickMode: boolean;
  previewReloadByWorkspace: Record<string, number>;
  previewTargets: PreviewTargetEntry[];
  lastRegisteredTarget: PreviewTargetEntry | null;
  defaultPreviewTarget: DefaultPreviewTarget | null;
  previewOrigin: string | null;
  previewTargetsStatus: 'pending' | 'ready' | 'failed';
  previewPortInput: string;
  previewTargetRegistration: (() => boolean) | null;
  previewTargetError: string | null;
  previewPickedChips: PickedPreviewElementChip[];
  previewRuntimeError: PreviewRuntimeErrorState | null;
  lastAiFixPrompt: string | null;
  settingsByDir: { [dir: string]: StudioSettingsData };
  settingsLoadingByDir: { [dir: string]: boolean };
  settingsErrorByDir: { [dir: string]: string | null };
  settingsSaving: boolean;
  previewAuthByDir: { [dir: string]: PreviewAuthData };
  selectedActorIdByDir: { [dir: string]: string | null };
  draftActorIdByDir: { [dir: string]: string | null };
  buildStreamByWorkspace: { [sliceId: string]: SliceBuildProgressState };
  submitQualityReview: (input:Review)=>Promise<void>;
  qualityOpen: {workspace:string; revision:number} | null;
  openQuality: (workspace:string)=>void;
  deepAcceptanceBySlice: { [sliceId: string]: DeepAcceptanceProgressState };
  finalizePendingBySlice: { [sliceId: string]: boolean };
  finalizeErrorBySlice: { [sliceId: string]: string | null };
  blockedGlobalEdit: BlockedGlobalEditState | null;
  contractDriftBySlice: { [sliceId: string]: string[] };
  revertPendingByKey: { [key: string]: boolean };
  revertErrorByKey: { [key: string]: string | null };

  openCodeDrawer: (options?: {
    mode?: CodeDrawerMode;
    filePath?: string | null;
    targetDirectory?: string | null;
  }) => void;
  closeCodeDrawer: () => void;
  setChatPanelRatio: (ratio: number) => void;
  setPreviewViewport: (viewport: PreviewViewportMode) => void;
  setPreviewCustomWidth: (width: number | null) => void;
  setPreviewPickMode: (enabled: boolean) => void;
  bumpPreviewReload: (workspaceKey: string) => void;
  setPreviewPortInput: (value: string) => void;
  loadPreviewTargets: () => Promise<void>;
  registerPreviewTarget: (input: {
    workspaceKey: string;
    port: number;
    host?: string;
    protocol?: 'http' | 'https';
  }) => Promise<boolean>;
  attachPickedElement: (input: AttachPickedElementInput) => PickedPreviewElementChip;
  removePickedElement: (id: string) => void;
  clearPickedElements: () => void;
  clearPickedElementsForDirectory: (directory: string | null) => void;
  setPreviewRuntimeError: (error: PreviewRuntimeErrorState | null) => void;
  dispatchAiFix: (error: PreviewRuntimeErrorState) => string;
  loadSettings: (targetDir: string, options?: { force?: boolean }) => Promise<StudioSettingsData | null>;
  applyThemePreset: (targetDir: string, presetId: string) => Promise<StudioSettingsData | null>;
  saveEnvUpdates: (
    targetDir: string,
    envUpdates: { [key: string]: string },
  ) => Promise<StudioSettingsData | null>;
  loadPreviewActors: (targetDir: string) => Promise<PreviewAuthData | null>;
  setDraftPreviewActor: (targetDir: string, actorId: string | null) => void;
  selectPreviewActor: (
    targetDir: string,
    actorId: string,
    apply: (auth: PreviewAuthData) => Promise<boolean>,
  ) => Promise<boolean>;
  confirmAndStartBuild: (
    sliceId: string,
    targetDir: string,
    projectDir?: string | null,
    onPreview?: (registered: boolean) => void,
  ) => Promise<void>;
  runDeepAcceptance: (
    sliceId: string,
    targetDir: string,
    projectDir?: string | null,
  ) => Promise<void>;
  runFinalizeSlice: (
    sliceId: string,
    targetDir: string,
    projectDir?: string | null,
  ) => Promise<boolean>;
  setBlockedGlobalEdit: (blocked: BlockedGlobalEditState | null) => void;
  promoteBlockedEditToRequirement: (projectId: string, projectDirectory: string) => Promise<boolean>;
  revertTurn: (input: RevertTurnInput) => Promise<boolean>;
  resetStageStateForTests: () => void;
}

export const useAppStudioStageStore = create<AppStudioStageState>()((set, get) => ({
  codeDrawerOpen: false,
  codeDrawerMode: 'walkthrough',
  codeDrawerFilePath: null,
  codeDrawerTargetDirectory: null,
  chatPanelRatio: DEFAULT_CHAT_PANEL_RATIO,
  previewViewport: 'desktop',
  previewCustomWidth: null,
  previewPickMode: false,
  previewReloadByWorkspace: {},
  previewTargets: [],
  lastRegisteredTarget: null,
  defaultPreviewTarget: null,
  previewOrigin: null,
  previewTargetsStatus: 'pending',
  previewPortInput: '5173',
  previewTargetRegistration: null,
  previewTargetError: null,
  previewPickedChips: [],
  previewRuntimeError: null,
  lastAiFixPrompt: null,
  settingsByDir: {},
  settingsLoadingByDir: {},
  settingsErrorByDir: {},
  settingsSaving: false,
  previewAuthByDir: {},
  selectedActorIdByDir: {},
  draftActorIdByDir: {},
  buildStreamByWorkspace: {},
  qualityOpen: null,
  deepAcceptanceBySlice: {},
  finalizePendingBySlice: {},
  finalizeErrorBySlice: {},
  blockedGlobalEdit: null,
  contractDriftBySlice: {},
  revertPendingByKey: {},
  revertErrorByKey: {},

  openCodeDrawer: (options) => {
    const activeTargetDirectory = useAppStudioStore.getState().activeTargetDirectory;
    set((state) => ({
      codeDrawerOpen: true,
      codeDrawerMode: options?.mode ?? (options?.filePath ? 'file' : state.codeDrawerMode || 'walkthrough'),
      codeDrawerFilePath: options?.filePath !== undefined ? options.filePath : state.codeDrawerFilePath,
      codeDrawerTargetDirectory:
        options?.targetDirectory !== undefined
          ? options.targetDirectory
          : (activeTargetDirectory ?? state.codeDrawerTargetDirectory),
    }));
  },

  closeCodeDrawer: () => {
    set({ codeDrawerOpen: false });
  },

  setChatPanelRatio: (ratio) => {
    if (!Number.isFinite(ratio)) return;
    const clamped = Math.min(MAX_CHAT_PANEL_RATIO, Math.max(MIN_CHAT_PANEL_RATIO, ratio));
    set({ chatPanelRatio: clamped });
  },

  setPreviewViewport: (viewport) => {
    set((state) => ({
      previewViewport: viewport,
      previewCustomWidth: viewport === 'custom' ? (state.previewCustomWidth ?? 640) : null,
    }));
  },

  setPreviewCustomWidth: (width) => {
    if (width === null) {
      set({ previewCustomWidth: null, previewViewport: 'desktop' });
      return;
    }
    const clamped = Math.round(Math.max(320, Math.min(2400, width)));
    set({ previewCustomWidth: clamped, previewViewport: 'custom' });
  },

  setPreviewPickMode: (enabled) => {
    set({ previewPickMode: enabled });
  },

  bumpPreviewReload: (workspaceKey) => {
    set((state) => ({
      previewReloadByWorkspace: {
        ...state.previewReloadByWorkspace,
        [workspaceKey]: (state.previewReloadByWorkspace[workspaceKey] ?? 0) + 1,
      },
    }));
  },

  setPreviewPortInput: (value) => {
    set({ previewPortInput: value, previewTargetError: null });
  },

  loadPreviewTargets: async () => {
    const current = captureRuntimeInstance();
    try {
      const response = await appStudioApi.listPreviewTargets();
      if (!current()) return;
      const defaultTarget = response.defaultTarget ?? null;
      set((state) => ({
        previewTargets: response.targets,
        defaultPreviewTarget: defaultTarget,
        previewOrigin: response.previewOrigin ?? null,
        previewTargetsStatus: 'ready',
        previewPortInput:
          state.previewTargetsStatus !== 'ready' && defaultTarget && state.previewPortInput === '5173'
            ? String(defaultTarget.port)
            : state.previewPortInput,
      }));
    } catch {
      if (!current()) return;
      set({ previewTargetsStatus: 'failed' });
    }
  },

  registerPreviewTarget: async ({ workspaceKey, port, host, protocol }) => {
    const current = captureRuntimeInstance();
    const release = () => {
      if (get().previewTargetRegistration === current) set({ previewTargetRegistration: null });
    };
    const unsubscribe = subscribeRuntimeEndpointChanged(() => {
      if (!current()) release();
    });
    set({ previewTargetRegistration: current, previewTargetError: null });
    try {
      const res = await appStudioApi.registerPreviewTarget({ workspaceKey, port, host, protocol });
      if (!current()) return false;
      set((state) => ({
        previewTargetsStatus: 'ready',
        lastRegisteredTarget: res.target,
        previewTargets: [
          ...state.previewTargets.filter((item) => item.workspaceKey !== res.target.workspaceKey),
          res.target,
        ],
        previewReloadByWorkspace: {
          ...state.previewReloadByWorkspace,
          [workspaceKey]: (state.previewReloadByWorkspace[workspaceKey] ?? 0) + 1,
        },
      }));
      return true;
    } catch (error) {
      if (!current() || get().previewTargetRegistration !== current) return false;
      const message = error instanceof Error ? error.message : String(error);
      set({ previewTargetError: message });
      return false;
    } finally {
      unsubscribe();
      release();
    }
  },

  attachPickedElement: (input) => {
    const trimmedText = input.text.replace(/\s+/g, ' ').trim();
    const snippet =
      trimmedText ||
      (input.classes.trim() ? `<${input.tag} class="${input.classes.trim()}">` : `<${input.tag}>`);
    const fileLabel = input.fileLine || input.selector || `<${input.tag}>`;
    const lineNum = parseLineNumberFromFileLine(input.fileLine);
    const codeLines = [
      'Preview element selection:',
      `Page: ${input.previewPath || '/'}`,
      input.fileLine ? `Source: ${input.fileLine}` : null,
      `Selector: ${input.selector}`,
      `- Text: ${snippet}`,
      input.outerHTML ? `HTML: ${input.outerHTML.slice(0, 600)}` : null,
    ].filter((line): line is string => line !== null);

    const composerInline = useInputStore.getState().composerAddress?.inline ?? null;
    const inlineTarget: InlineCommentDraftTarget | null =
      composerInline ??
      (input.targetDirectory
        ? { directory: input.targetDirectory, sessionKey: input.sessionId || 'draft' }
        : null);

    let inlineDraftId: string | null = null;
    if (inlineTarget) {
      inlineDraftId = useInlineCommentDraftStore.getState().addDraft(inlineTarget, {
        source: 'preview-annotation',
        fileLabel,
        startLine: lineNum,
        endLine: lineNum,
        language: 'html',
        code: codeLines.join('\n'),
        text: '',
      });
    }

    const chip: PickedPreviewElementChip = {
      id: `pick-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      selector: input.selector,
      fileLine: input.fileLine,
      snippet,
      previewPath: input.previewPath,
      tag: input.tag,
      classes: input.classes,
      outerHTML: input.outerHTML,
      inlineDraftId,
      inlineTarget,
    };

    set((state) => ({
      previewPickedChips: [...state.previewPickedChips, chip],
    }));

    return chip;
  },

  removePickedElement: (id) => {
    const existing = get().previewPickedChips.find((chip) => chip.id === id);
    if (existing?.inlineDraftId) {
      restorableChipsByDraftId.delete(existing.inlineDraftId);
    }
    set((state) => ({
      previewPickedChips: state.previewPickedChips.filter((chip) => chip.id !== id),
    }));
    if (existing?.inlineDraftId && existing.inlineTarget) {
      useInlineCommentDraftStore.getState().removeDraft(existing.inlineTarget, existing.inlineDraftId);
    }
  },

  clearPickedElements: () => {
    restorableChipsByDraftId.clear();
    set({ previewPickedChips: [] });
  },

  clearPickedElementsForDirectory: (directory) => {
    const normTarget = normalizeStudioDirectory(directory);
    for (const [draftId, chip] of restorableChipsByDraftId.entries()) {
      const chipDir = normalizeStudioDirectory(chip.inlineTarget?.directory ?? null);
      if (!normTarget || chipDir === normTarget) {
        restorableChipsByDraftId.delete(draftId);
      }
    }
    set((state) => ({
      previewPickedChips: state.previewPickedChips.filter((chip) => {
        if (!normTarget) return false;
        const chipDir = normalizeStudioDirectory(chip.inlineTarget?.directory ?? null);
        return chipDir !== normTarget;
      }),
    }));
  },

  setPreviewRuntimeError: (error) => {
    set({ previewRuntimeError: error });
  },

  dispatchAiFix: (error) => {
    const prompt = buildAiFixPromptText(error);
    useInputStore.getState().setPendingInputText(prompt, 'replace');
    useInputStore
      .getState()
      .setPendingSyntheticParts(
        error.stack ? [{ text: `Preview runtime stack trace:\n${error.stack}`, synthetic: true }] : null,
      );

    set((state) => ({
      lastAiFixPrompt: prompt,
      previewRuntimeError: state.previewRuntimeError
        ? { ...state.previewRuntimeError, aiFixDispatched: true }
        : { ...error, aiFixDispatched: true },
    }));

    return prompt;
  },

  loadSettings: async (targetDir, options) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    if (!norm) return null;
    if (!options?.force && get().settingsByDir[norm]) {
      return get().settingsByDir[norm];
    }
    const existingLoad = inFlightSettingsLoads.get(norm);
    if (existingLoad) {
      return existingLoad;
    }
    const current = captureRuntimeInstance();
    set((state) => ({
      settingsLoadingByDir: { ...state.settingsLoadingByDir, [norm]: true },
      settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: null },
    }));
    const taskPromise = (async (): Promise<StudioSettingsData | null> => {
      try {
        const settings = await appStudioApi.getSettings(norm);
        if (!current()) return null;
        set((state) => ({
          settingsByDir: { ...state.settingsByDir, [norm]: settings },
          settingsLoadingByDir: { ...state.settingsLoadingByDir, [norm]: false },
          settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: null },
        }));
        return settings;
      } catch (error) {
        if (!current()) return null;
        const msg = error instanceof Error ? error.message : String(error);
        set((state) => ({
          settingsLoadingByDir: { ...state.settingsLoadingByDir, [norm]: false },
          settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: msg },
        }));
        return null;
      }
    })();
    const trackedPromise = taskPromise.finally(() => {
      if (inFlightSettingsLoads.get(norm) === trackedPromise) {
        inFlightSettingsLoads.delete(norm);
      }
    });
    inFlightSettingsLoads.set(norm, trackedPromise);
    return trackedPromise;
  },

  applyThemePreset: async (targetDir, presetId) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    if (!norm) return null;
    const current = captureRuntimeInstance();
    set((state) => ({
      settingsSaving: true,
      settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: null },
    }));
    try {
      const updated = await appStudioApi.updateSettings({ targetDir: norm, themePreset: presetId });
      if (!current()) return null;
      set((state) => ({
        settingsSaving: false,
        settingsByDir: { ...state.settingsByDir, [norm]: updated },
        settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: null },
      }));
      return updated;
    } catch (error) {
      if (!current()) return null;
      const msg = error instanceof Error ? error.message : String(error);
      set((state) => ({
        settingsSaving: false,
        settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: msg },
      }));
      return null;
    }
  },

  saveEnvUpdates: async (targetDir, envUpdates) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    if (!norm) return null;
    const current = captureRuntimeInstance();
    set((state) => ({
      settingsSaving: true,
      settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: null },
    }));
    try {
      const updated = await appStudioApi.updateSettings({ targetDir: norm, envUpdates });
      if (!current()) return null;
      set((state) => ({
        settingsSaving: false,
        settingsByDir: { ...state.settingsByDir, [norm]: updated },
        settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: null },
      }));
      return updated;
    } catch (error) {
      if (!current()) return null;
      const msg = error instanceof Error ? error.message : String(error);
      set((state) => ({
        settingsSaving: false,
        settingsErrorByDir: { ...state.settingsErrorByDir, [norm]: msg },
      }));
      return null;
    }
  },

  loadPreviewActors: async (targetDir) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    if (!norm) return null;
    const current = captureRuntimeInstance();
    const previous = get().previewAuthByDir[norm];
    try {
      const auth = await appStudioApi.mintPreviewAuth({ targetDir: norm });
      if (!current() || get().previewAuthByDir[norm] !== previous) return null;
      const selected = previous?.selected_actor_id;
      const retain = selected && previous.preview_port === auth.preview_port
        && auth.actors.some((actor) => actor.actor_id === selected && actor.available);
      const next = retain ? { ...previous, actors: auth.actors } : auth;
      set((state) => ({
        previewAuthByDir: { ...state.previewAuthByDir, [norm]: next },
        selectedActorIdByDir: { ...state.selectedActorIdByDir, [norm]: next.selected_actor_id ?? null },
      }));
      return auth;
    } catch {
      return null;
    }
  },

  setDraftPreviewActor: (targetDir, actorId) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    if (!norm) return;
    set((state) => ({
      draftActorIdByDir: { ...state.draftActorIdByDir, [norm]: actorId },
    }));
  },

  selectPreviewActor: async (targetDir, actorId, apply) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    const current = captureRuntimeInstance();
    try {
      const auth = await appStudioApi.mintPreviewAuth({ targetDir: norm, actorId });
      if (!current() || auth.selected_actor_id !== actorId) return false;
      if (!await apply(auth) || !current()) return false;
      set((state) => ({
        previewAuthByDir: { ...state.previewAuthByDir, [norm]: auth },
        selectedActorIdByDir: { ...state.selectedActorIdByDir, [norm]: actorId },
      }));
      return true;
    } catch {
      return false;
    }
  },

  confirmAndStartBuild: createStudioBuildAction(set, get),

  ...createStudioQualityActions(set,get),

  runFinalizeSlice: async (sliceId, targetDir, projectDir) => {
    if (!sliceId || !targetDir) return false;
    const current = captureRuntimeInstance();
    const workspace = resolvePreviewWorkspaceKey(sliceId, targetDir);
    set((state) => ({
      finalizePendingBySlice: { ...state.finalizePendingBySlice, [workspace]: true },
      finalizeErrorBySlice: { ...state.finalizeErrorBySlice, [workspace]: null },
    }));
    try {
      await appStudioApi.finalizeSlice(sliceId, { targetDir, syncKnowledge: true, promoteGoldTraces: true });
      if (!current()) return false;
      const resolvedProjectDir = projectDir ?? findProjectDirForTarget(targetDir);
      if (resolvedProjectDir) {
        await useAppStudioStore.getState().loadProjectRequirements(resolvedProjectDir, { force: true });
      }
      if (!current()) return false;
      const studio = useAppStudioStore.getState();
      if (resolvePreviewWorkspaceKey(studio.activeSliceId, studio.activeTargetDirectory) === workspace) {
        useAppStudioStore.setState({ activeRequirementStatus: 'finalized' });
      }
      set((state) => ({
        finalizePendingBySlice: { ...state.finalizePendingBySlice, [workspace]: false },
      }));
      return true;
    } catch (error) {
      if (!current()) return false;
      const msg =
        error instanceof AppStudioApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : String(error);
      set((state) => ({
        finalizePendingBySlice: { ...state.finalizePendingBySlice, [workspace]: false },
        finalizeErrorBySlice: { ...state.finalizeErrorBySlice, [workspace]: msg },
      }));
      return false;
    }
  },

  setBlockedGlobalEdit: (blocked) => {
    set({ blockedGlobalEdit: blocked });
  },

  promoteBlockedEditToRequirement: async (projectId, projectDirectory) => {
    const blocked = get().blockedGlobalEdit;
    if (!blocked) return false;
    const node = await useAppStudioStore.getState().createRequirementFromMessage({
      projectId,
      projectDirectory,
      firstMessage: blocked.prompt,
    });
    if (node) {
      useInputStore.getState().setPendingInputText(null);
      set({ blockedGlobalEdit: null });
      return true;
    }
    return false;
  },

  revertTurn: async (input) => {
    const key = input.messageId || input.turnId || input.sliceId || 'turn';
    set((state) => ({
      revertPendingByKey: { ...state.revertPendingByKey, [key]: true },
      revertErrorByKey: { ...state.revertErrorByKey, [key]: null },
    }));
    const targetDir = input.targetDir || useAppStudioStore.getState().activeTargetDirectory;
    const commitSha = input.commitSha?.trim() || undefined;
    const hasActiveSession = Boolean(
      input.sessionId &&
      (input.turnId || input.messageId) &&
      useGlobalSessionsStore.getState().entityById.has(input.sessionId),
    );
    const shouldCallRevertCheckpoint =
      Boolean(input.sliceId && targetDir) && (Boolean(commitSha) || !hasActiveSession);
    let ok = false;
    try {
      if (shouldCallRevertCheckpoint && input.sliceId && targetDir) {
        const normalizedPaths = normalizeRevertPaths(input.paths, targetDir);
        if (input.paths && input.paths.length > 0 && normalizedPaths.length === 0 && !commitSha) {
          throw new Error('仅包含受保护或超出工作区的路径，无法执行检查点回退');
        }
        const res = await appStudioApi.revertCheckpoint(input.sliceId, {
          targetDir,
          commitSha,
          paths: normalizedPaths.length > 0 ? normalizedPaths : undefined,
        });
        if (!res.ok) {
          throw new Error('检查点回退未能生效');
        }
        ok = true;
        if (res.contract_drifted && res.drift_reasons.length > 0) {
          const sliceId = input.sliceId;
          set((state) => ({
            contractDriftBySlice: { ...state.contractDriftBySlice, [sliceId]: res.drift_reasons },
          }));
        }
      }

      if (hasActiveSession && input.sessionId) {
        await useSessionUIStore
          .getState()
          .revertToMessage(input.sessionId, input.turnId || input.messageId || '');
        ok = true;
      }

      if (!shouldCallRevertCheckpoint && !hasActiveSession) {
        throw new Error('未找到可回退的检查点或活动会话');
      }

      const resolvedProjectDir = input.projectDir ?? findProjectDirForTarget(targetDir);
      if (ok && resolvedProjectDir) {
        await useAppStudioStore.getState().loadProjectRequirements(resolvedProjectDir, { force: true });
      }

      if (ok) {
        get().bumpPreviewReload(resolvePreviewWorkspaceKey(input.sliceId ?? null, targetDir));
      }
      return ok;
    } catch (error) {
      const msg =
        error instanceof AppStudioApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : String(error);
      set((state) => ({
        revertErrorByKey: { ...state.revertErrorByKey, [key]: msg || '回退失败' },
      }));
      return false;
    } finally {
      set((state) => ({
        revertPendingByKey: { ...state.revertPendingByKey, [key]: false },
      }));
    }
  },

  resetStageStateForTests: () => {
    inFlightSettingsLoads.clear();
    restorableChipsByDraftId.clear();
    set({
      codeDrawerOpen: false,
      codeDrawerMode: 'walkthrough',
      codeDrawerFilePath: null,
      codeDrawerTargetDirectory: null,
      chatPanelRatio: DEFAULT_CHAT_PANEL_RATIO,
      previewViewport: 'desktop',
      previewCustomWidth: null,
      previewPickMode: false,
      previewReloadByWorkspace: {},
      previewTargets: [],
      lastRegisteredTarget: null,
      defaultPreviewTarget: null,
      previewOrigin: null,
      previewTargetsStatus: 'pending',
      previewPortInput: '5173',
      previewTargetRegistration: null,
      previewTargetError: null,
      previewPickedChips: [],
      previewRuntimeError: null,
      lastAiFixPrompt: null,
      settingsByDir: {},
      settingsLoadingByDir: {},
      settingsErrorByDir: {},
      settingsSaving: false,
      previewAuthByDir: {},
      selectedActorIdByDir: {},
      draftActorIdByDir: {},
      buildStreamByWorkspace: {},
      qualityOpen: null,
      deepAcceptanceBySlice: {},
      finalizePendingBySlice: {},
      finalizeErrorBySlice: {},
      blockedGlobalEdit: null,
      contractDriftBySlice: {},
      revertPendingByKey: {},
      revertErrorByKey: {},
    });
  },
}));

function syncPickedChipsWithDraftStore(): void {
  const chips = useAppStudioStageStore.getState().previewPickedChips;
  const draftState = useInlineCommentDraftStore.getState();
  const remaining: PickedPreviewElementChip[] = [];
  const presentIds = new Set<string>();
  let changed = false;

  for (const chip of chips) {
    if (!chip.inlineDraftId || !chip.inlineTarget) {
      remaining.push(chip);
      continue;
    }
    const exists = draftState
      .getDrafts(chip.inlineTarget)
      .some((draft) => draft.id === chip.inlineDraftId);
    if (exists) {
      presentIds.add(chip.inlineDraftId);
      remaining.push(chip);
    } else {
      restorableChipsByDraftId.set(chip.inlineDraftId, chip);
      if (restorableChipsByDraftId.size > 20) {
        const oldestKey = restorableChipsByDraftId.keys().next().value;
        if (oldestKey) restorableChipsByDraftId.delete(oldestKey);
      }
      changed = true;
    }
  }

  for (const [draftId, stashed] of restorableChipsByDraftId.entries()) {
    if (presentIds.has(draftId) || !stashed.inlineTarget) continue;
    const restored = draftState
      .getDrafts(stashed.inlineTarget)
      .some((draft) => draft.id === draftId);
    if (restored) {
      remaining.push(stashed);
      restorableChipsByDraftId.delete(draftId);
      changed = true;
    }
  }

  if (changed) {
    useAppStudioStageStore.setState({ previewPickedChips: remaining });
  }
}

useInlineCommentDraftStore.subscribe((state, prevState) => {
  if (state.drafts !== prevState.drafts) {
    syncPickedChipsWithDraftStore();
  }
});

subscribeRuntimeEndpointChanged(() => {
  inFlightSettingsLoads.clear();
  useAppStudioStageStore.setState({
    previewTargets: [],
    lastRegisteredTarget: null,
    defaultPreviewTarget: null,
    previewOrigin: null,
    previewTargetsStatus: 'pending',
    previewPortInput: '5173',
    previewRuntimeError: null,
    settingsByDir: {},
    settingsLoadingByDir: {},
    settingsErrorByDir: {},
    settingsSaving: false,
    previewAuthByDir: {},
    selectedActorIdByDir: {},
    draftActorIdByDir: {},
    buildStreamByWorkspace: {},
    deepAcceptanceBySlice: {},
    qualityOpen: null,
    finalizePendingBySlice: {},
    finalizeErrorBySlice: {},
    blockedGlobalEdit: null,
    contractDriftBySlice: {},
  });
});
