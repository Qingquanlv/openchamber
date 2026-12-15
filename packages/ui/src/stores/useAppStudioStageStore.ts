import { waitForRepairCompletion } from '@/lib/app-studio/waitForRepairCompletion';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { dispatchBoundStudioRepair } from '@/lib/app-studio/dispatchBoundStudioRepair';
import { autoRepairContextSchema, previewUrlSchema } from '@/lib/app-studio/apiSchemas';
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
  initialBuildProgress,
  markActivePreviewReady,
  verifiedPreviewTarget,
  buildAiFixPromptText,
  buildPreviewIframeSrc,
  DEFAULT_CHAT_PANEL_RATIO,
  extractStorageAuthEntries,
  findProjectDirForTarget,
  MAX_CHAT_PANEL_RATIO,
  MIN_CHAT_PANEL_RATIO,
  normalizeRevertPaths,
  parseLineNumberFromFileLine,
  reduceBuildStreamEvent,
  reduceDeepAcceptanceEvent,
  resolvePreviewWorkspaceKey,
  type AttachPickedElementInput,
  type BlockedGlobalEditState,
  type CodeDrawerMode,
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
  normalizeRevertPaths,
  reduceBuildStreamEvent,
  resolvePreviewWorkspaceKey,
  type CodeDrawerMode,
  type PreviewRuntimeErrorState,
};

const inFlightSettingsLoads = new Map<string, Promise<StudioSettingsData | null>>();
const restorableChipsByDraftId = new Map<string, PickedPreviewElementChip>();

interface AppStudioStageState {
  codeDrawerOpen: boolean;
  codeDrawerMode: CodeDrawerMode;
  codeDrawerFilePath: string | null;
  codeDrawerTargetDirectory: string | null;
  chatPanelRatio: number;
  previewViewport: PreviewViewportMode;
  previewPickMode: boolean;
  previewReloadByWorkspace: Record<string, number>;
  previewTargets: PreviewTargetEntry[];
  previewTargetsLoaded: boolean;
  previewPortInput: string;
  previewTargetRegistering: boolean;
  previewTargetError: string | null;
  previewPickedChips: PickedPreviewElementChip[];
  previewRuntimeError: PreviewRuntimeErrorState | null;
  lastAiFixPrompt: string | null;
  settingsByDir: { [dir: string]: StudioSettingsData };
  settingsLoadingByDir: { [dir: string]: boolean };
  settingsSaving: boolean;
  previewAuthByDir: { [dir: string]: PreviewAuthData };
  selectedActorIdByDir: { [dir: string]: string | null };
  buildStreamByWorkspace: { [sliceId: string]: SliceBuildProgressState };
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
  selectPreviewActor: (targetDir: string, actorId: string) => Promise<PreviewAuthData | null>;
  confirmAndStartBuild: (
    sliceId: string,
    targetDir: string,
    projectDir?: string | null,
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
  previewPickMode: false,
  previewReloadByWorkspace: {},
  previewTargets: [],
  previewTargetsLoaded: false,
  previewPortInput: '5173',
  previewTargetRegistering: false,
  previewTargetError: null,
  previewPickedChips: [],
  previewRuntimeError: null,
  lastAiFixPrompt: null,
  settingsByDir: {},
  settingsLoadingByDir: {},
  settingsSaving: false,
  previewAuthByDir: {},
  selectedActorIdByDir: {},
  buildStreamByWorkspace: {},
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
          : activeTargetDirectory ?? state.codeDrawerTargetDirectory,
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
    set({ previewViewport: viewport });
  },

  setPreviewPickMode: (enabled) => {
    set({ previewPickMode: enabled });
  },

  bumpPreviewReload: (workspaceKey) => {
    set((state) => ({ previewReloadByWorkspace: { ...state.previewReloadByWorkspace, [workspaceKey]: (state.previewReloadByWorkspace[workspaceKey] ?? 0) + 1 } }));
  },

  setPreviewPortInput: (value) => {
    set({ previewPortInput: value, previewTargetError: null });
  },

  loadPreviewTargets: async () => {
    try {
      const response = await appStudioApi.listPreviewTargets();
      set({ previewTargets: response.targets, previewTargetsLoaded: true });
    } catch {
      set({ previewTargetsLoaded: true });
    }
  },

  registerPreviewTarget: async ({ workspaceKey, port, host, protocol }) => {
    set({ previewTargetRegistering: true, previewTargetError: null });
    try {
      const res = await appStudioApi.registerPreviewTarget({ workspaceKey, port, host, protocol });
      set((state) => ({
        previewTargetRegistering: false,
        previewTargetsLoaded: true,
        previewTargets: [
          ...state.previewTargets.filter((item) => item.workspaceKey !== res.target.workspaceKey),
          res.target,
        ],
        previewReloadByWorkspace: { ...state.previewReloadByWorkspace, [workspaceKey]: (state.previewReloadByWorkspace[workspaceKey] ?? 0) + 1 },
      }));
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({ previewTargetRegistering: false, previewTargetError: message });
      return false;
    }
  },

  attachPickedElement: (input) => {
    const trimmedText = input.text.replace(/\s+/g, ' ').trim();
    const snippet =
      trimmedText || (input.classes.trim() ? `<${input.tag} class="${input.classes.trim()}">` : `<${input.tag}>`);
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
    set((state) => ({
      settingsLoadingByDir: { ...state.settingsLoadingByDir, [norm]: true },
    }));
    const taskPromise = (async (): Promise<StudioSettingsData | null> => {
      try {
        const settings = await appStudioApi.getSettings(norm);
        set((state) => ({
          settingsByDir: { ...state.settingsByDir, [norm]: settings },
          settingsLoadingByDir: { ...state.settingsLoadingByDir, [norm]: false },
        }));
        return settings;
      } catch {
        set((state) => ({
          settingsLoadingByDir: { ...state.settingsLoadingByDir, [norm]: false },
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
    set({ settingsSaving: true });
    try {
      const updated = await appStudioApi.updateSettings({ targetDir: norm, themePreset: presetId });
      set((state) => ({
        settingsSaving: false,
        settingsByDir: { ...state.settingsByDir, [norm]: updated },
      }));
      return updated;
    } catch {
      set({ settingsSaving: false });
      return null;
    }
  },

  saveEnvUpdates: async (targetDir, envUpdates) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    if (!norm) return null;
    set({ settingsSaving: true });
    try {
      const updated = await appStudioApi.updateSettings({ targetDir: norm, envUpdates });
      set((state) => ({
        settingsSaving: false,
        settingsByDir: { ...state.settingsByDir, [norm]: updated },
      }));
      return updated;
    } catch {
      set({ settingsSaving: false });
      return null;
    }
  },

  loadPreviewActors: async (targetDir) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    if (!norm) return null;
    try {
      const auth = await appStudioApi.mintPreviewAuth({ targetDir: norm });
      set((state) => ({
        previewAuthByDir: { ...state.previewAuthByDir, [norm]: auth },
        selectedActorIdByDir: {
          ...state.selectedActorIdByDir,
          [norm]: state.selectedActorIdByDir[norm] ?? auth.selected_actor_id ?? null,
        },
      }));
      return auth;
    } catch {
      return null;
    }
  },

  selectPreviewActor: async (targetDir, actorId) => {
    const norm = normalizeStudioDirectory(targetDir) || targetDir;
    if (!norm) return null;
    try {
      const auth = await appStudioApi.mintPreviewAuth({ targetDir: norm, actorId });
      set((state) => ({
        previewAuthByDir: { ...state.previewAuthByDir, [norm]: auth },
        selectedActorIdByDir: { ...state.selectedActorIdByDir, [norm]: auth.selected_actor_id ?? actorId },
      }));
      return auth;
    } catch {
      return null;
    }
  },

  confirmAndStartBuild: async (sliceId, targetDir, projectDir) => {
    if (!sliceId || !targetDir) return;
    const workspace = resolvePreviewWorkspaceKey(sliceId, targetDir);
    const resolvedProjectDir = projectDir ?? findProjectDirForTarget(targetDir);
    set((state) => ({
      contractDriftBySlice: { ...state.contractDriftBySlice, [sliceId]: [] },
      buildStreamByWorkspace: {
        ...state.buildStreamByWorkspace,
        [workspace]: initialBuildProgress(),
      },
    }));

    const runtimeKey = getRuntimeKey();
    let repair: ReturnType<typeof autoRepairContextSchema.parse> | undefined;
    let previewUrl: string | undefined;
    let verified: SliceBuildProgressState | undefined;
    try {
      await appStudioApi.buildSliceStream(sliceId, { targetDir, confirmS0: true }, (event) => {
        if (event.event === 'build_finished') {
          const parsed = autoRepairContextSchema.safeParse(event.data.auto_repair_context);
          if (parsed.success && parsed.data.slice_id === sliceId) repair = parsed.data;
          if (event.data.preview_ready === true) previewUrl = previewUrlSchema.safeParse(event.data.preview_url).data;
        }
        const progress = reduceBuildStreamEvent(get().buildStreamByWorkspace[workspace], event);
        if (progress.status === 'preview_ready') verified = progress;
        else set((state) => ({ buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: progress } }));

      });

      if (resolvedProjectDir) {
        await useAppStudioStore.getState().loadProjectRequirements(resolvedProjectDir, { force: true });
      }
      if (repair?.next_action === 'delegate_implement' && resolvedProjectDir && runtimeKey === getRuntimeKey()) {
        await dispatchBoundStudioRepair({
          projectDir: resolvedProjectDir, targetDir, sliceId, runtimeKey,
          dispatchId: `preview/${repair.implementation_round}`,
          text: `请委派实施 Agent 修复以下失败，完成后从实施检查重跑。\n${JSON.stringify(repair)}`,
        });
        const { implementation_round: round, failed_stage: failedStage } = repair;
        const pendingRepair = { round, targetDir, runtimeKey };
        set((state) => ({
          buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: {
            ...state.buildStreamByWorkspace[workspace], pendingRepair,
            summary: `${failedStage} 失败，已派发返修，等待实施完成`,
          } },
        }));
        const pending = () => get().buildStreamByWorkspace[workspace]?.pendingRepair === pendingRepair;
        void waitForRepairCompletion(sliceId, targetDir, round, runtimeKey, pending).then((completed) => {
          if (completed && pending()) void get().confirmAndStartBuild(sliceId, targetDir, resolvedProjectDir);
        });
      }
      const ready = verified;
      if (ready) {
        if (previewUrl) {
          const ok = await get().registerPreviewTarget(verifiedPreviewTarget(workspace, previewUrl));
          if (!ok) throw new Error('预览服务注册失败');
        } else get().bumpPreviewReload(workspace);
        set((state) => ({ buildStreamByWorkspace: { ...state.buildStreamByWorkspace, [workspace]: ready } }));
        markActivePreviewReady(sliceId, targetDir, resolvedProjectDir);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      set((state) => ({
        buildStreamByWorkspace: {
          ...state.buildStreamByWorkspace,
          [workspace]: {
            status: 'failed',
            stages: state.buildStreamByWorkspace[workspace]?.stages ?? [],
            summary: msg,
            blockingStep: null,
            errors: [msg],
          },
        },
      }));
    }
  },

  runDeepAcceptance: async (sliceId, targetDir, projectDir) => {
    if (!sliceId || !targetDir) return;
    set((state) => ({
      finalizeErrorBySlice: { ...state.finalizeErrorBySlice, [sliceId]: null },
      deepAcceptanceBySlice: {
        ...state.deepAcceptanceBySlice,
        [sliceId]: {
          status: 'running',
          stages: [],
          summary: '正在执行全栈 E2E 与模糊深度验收...',
          errors: [],
        },
      },
    }));

    try {
      await appStudioApi.deepAcceptanceStream(sliceId, { targetDir }, (event) => {
        set((state) => ({
          deepAcceptanceBySlice: {
            ...state.deepAcceptanceBySlice,
            [sliceId]: reduceDeepAcceptanceEvent(state.deepAcceptanceBySlice[sliceId], event),
          },
        }));
      });

      const resolvedProjectDir = projectDir ?? findProjectDirForTarget(targetDir);
      if (resolvedProjectDir) {
        await useAppStudioStore.getState().loadProjectRequirements(resolvedProjectDir, { force: true });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      set((state) => ({
        deepAcceptanceBySlice: {
          ...state.deepAcceptanceBySlice,
          [sliceId]: {
            status: 'failed',
            stages: state.deepAcceptanceBySlice[sliceId]?.stages ?? [],
            summary: msg,
            errors: [msg],
          },
        },
      }));
    }
  },

  runFinalizeSlice: async (sliceId, targetDir, projectDir) => {
    if (!sliceId || !targetDir) return false;
    set((state) => ({
      finalizePendingBySlice: { ...state.finalizePendingBySlice, [sliceId]: true },
      finalizeErrorBySlice: { ...state.finalizeErrorBySlice, [sliceId]: null },
    }));
    try {
      await appStudioApi.finalizeSlice(sliceId, { targetDir, syncKnowledge: true, promoteGoldTraces: true });
      const resolvedProjectDir = projectDir ?? findProjectDirForTarget(targetDir);
      if (resolvedProjectDir) {
        await useAppStudioStore.getState().loadProjectRequirements(resolvedProjectDir, { force: true });
      }
      useAppStudioStore.setState({ activeRequirementStatus: 'finalized' });
      set((state) => ({
        finalizePendingBySlice: { ...state.finalizePendingBySlice, [sliceId]: false },
      }));
      return true;
    } catch (error) {
      const msg =
        error instanceof AppStudioApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : String(error);
      set((state) => ({
        finalizePendingBySlice: { ...state.finalizePendingBySlice, [sliceId]: false },
        finalizeErrorBySlice: { ...state.finalizeErrorBySlice, [sliceId]: msg },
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
      previewPickMode: false,
      previewReloadByWorkspace: {},
      previewTargets: [],
      previewTargetsLoaded: false,
      previewPortInput: '5173',
      previewTargetRegistering: false,
      previewTargetError: null,
      previewPickedChips: [],
      previewRuntimeError: null,
      lastAiFixPrompt: null,
      settingsByDir: {},
      settingsLoadingByDir: {},
      settingsSaving: false,
      previewAuthByDir: {},
      selectedActorIdByDir: {},
      buildStreamByWorkspace: {},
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
