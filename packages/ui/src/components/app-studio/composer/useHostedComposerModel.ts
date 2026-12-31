import React from 'react';
import {
  isChatActionUnavailable,
  useChatActionUnavailable,
} from '@/components/connection/connectionRecovery';
import {
  afterAppStudioComposerSubmit,
  beforeAppStudioComposerSubmit,
} from '@/components/app-studio/host/composerSubmitHooks';
import { toast } from '@/components/ui';
import {
  clearChatDraft,
  createChatDraftIdentity,
  getChatDraftIdentityKey,
  readChatDraft,
  writeChatDraft,
} from '@/lib/chatDraftPersistence';
import { formatFileSize } from '@/lib/fileSize';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { contextPayloadFromDraft, createContextPart } from '@/lib/messages/contextParts';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import {
  createMessageQueueTarget,
  type QueuedContextPart,
  useMessageQueueStore,
} from '@/stores/messageQueueStore';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useConfigStore } from '@/stores/useConfigStore';
import {
  EMPTY_INLINE_COMMENT_DRAFTS,
  getInlineCommentDraftKey,
  type InlineCommentDraft,
  type InlineCommentDraftTarget,
  useInlineCommentDraftStore,
} from '@/stores/useInlineCommentDraftStore';
import {
  MAX_SAVED_ATTACHMENT_BYTES,
  MAX_INLINE_ATTACHMENT_BYTES,
  prepareLocalAttachments,
  useInputStore,
} from '@/sync/input-store';
import type { SendMessageOptions } from '@/sync/send-message-options';
import { abortCurrentOperation } from '@/sync/session-actions';
import { useSessionUIStore } from '@/sync/session-ui-store';

const MAX_DESKTOP_TEXTAREA_HEIGHT_PX = 160;
const MAX_MOBILE_TEXTAREA_HEIGHT_PX = 128;
const EMPTY_ATTACHMENTS: AttachedFile[] = [];

function appendWithBreaks(base: string, next: string): string {
  const trimmedBase = base.replace(/\n+$/, '');
  if (!trimmedBase.trim()) return next;
  return `${trimmedBase}\n\n${next}`;
}

function appendInline(base: string, next: string): string {
  const trimmedNext = next.trim();
  if (!trimmedNext) return base;
  if (!base) return trimmedNext;
  const separator = /[\s\n]$/.test(base) ? '' : ' ';
  return `${base}${separator}${trimmedNext}`;
}

export interface HostedComposerModelInput {
  active: boolean;
  isMobile: boolean;
  sessionId: string | null;
  directory: string | undefined;
  sessionIsWorking: boolean;
  scrollToBottom: () => void;
}

export interface HostedComposerModel {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  text: string;
  placeholder: string;
  offline: boolean;
  isDragging: boolean;
  hasContent: boolean;
  hasDraftText: boolean;
  isQueuedAction: boolean;
  canSend: boolean;
  canStop: boolean;
  attachedFiles: AttachedFile[];
  inlineDrafts: InlineCommentDraft[];
  onTextChange: (nextValue: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onPickFiles: () => void;
  onFileInputChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveAttachment: (id: string) => void;
  onRemoveInlineDraft: (draftId: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  onDragEnter: (event: React.DragEvent<HTMLDivElement>) => void;
  onDragOver: (event: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave: (event: React.DragEvent<HTMLDivElement>) => void;
  onDrop: (event: React.DragEvent<HTMLDivElement>) => void;
}

export function useHostedComposerModel({
  active,
  isMobile,
  sessionId,
  directory,
  sessionIsWorking,
  scrollToBottom,
}: HostedComposerModelInput): HostedComposerModel {
  const { t } = useI18n();
  const offline = useChatActionUnavailable();
  const configCatalogLoaded = useConfigStore(
    (state) => state.providersLoaded && state.agentsLoaded,
  );
  const currentProviderId = useConfigStore((state) => state.currentProviderId);
  const currentModelId = useConfigStore((state) => state.currentModelId);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const newSessionDraft = useSessionUIStore((state) => state.newSessionDraft);

  const pendingInputText = useInputStore((state) => state.pendingInputText);
  const pendingInputMode = useInputStore((state) => state.pendingInputMode);
  const pendingInputTarget = useInputStore((state) => state.pendingInputTarget);
  const pendingDraftSubmit = useInputStore((state) => state.pendingDraftSubmit);
  const pendingPresetSubmit = useInputStore((state) => state.pendingPresetSubmit);
  const pendingSyntheticParts = useInputStore((state) => state.pendingSyntheticParts);
  const storeAttachedFiles = useInputStore((state) => state.attachedFiles);
  const attachmentDraftKey = useInputStore((state) => state.attachmentDraftKey);
  const attachmentDrafts = useInputStore((state) => state.attachmentDrafts);

  const activeRuntimeKey = getRuntimeKey();
  const newSessionDraftOpen = !sessionId && Boolean(newSessionDraft.open);
  const effectiveDirectory =
    directory ?? currentSessionDirectory ?? newSessionDraft.directoryOverride ?? undefined;
  const draftSlotId =
    sessionId ?? (newSessionDraftOpen && newSessionDraft.draftId > 0 ? `draft:${newSessionDraft.draftId}` : null);

  const chatDraftIdentity = React.useMemo(
    () => createChatDraftIdentity(activeRuntimeKey, effectiveDirectory, draftSlotId),
    [activeRuntimeKey, effectiveDirectory, draftSlotId],
  );
  const chatDraftKey = chatDraftIdentity ? getChatDraftIdentityKey(chatDraftIdentity) : null;

  const inlineSessionKey = sessionId ?? (newSessionDraftOpen ? 'draft' : '');
  const inlineDraftTarget = React.useMemo<InlineCommentDraftTarget | null>(
    () => (inlineSessionKey && effectiveDirectory
      ? { directory: effectiveDirectory, sessionKey: inlineSessionKey }
      : null),
    [effectiveDirectory, inlineSessionKey],
  );
  const inlineDraftKey = inlineDraftTarget
    ? getInlineCommentDraftKey(activeRuntimeKey, inlineDraftTarget.directory, inlineDraftTarget.sessionKey)
    : null;

  const inlineDrafts = useInlineCommentDraftStore(
    React.useCallback(
      (state) => (inlineDraftKey ? state.drafts[inlineDraftKey] ?? EMPTY_INLINE_COMMENT_DRAFTS : EMPTY_INLINE_COMMENT_DRAFTS),
      [inlineDraftKey],
    ),
  );

  const attachedFiles = React.useMemo(() => {
    if (!chatDraftKey) return storeAttachedFiles;
    if (chatDraftKey === attachmentDraftKey) return storeAttachedFiles;
    return attachmentDrafts.get(chatDraftKey) ?? EMPTY_ATTACHMENTS;
  }, [attachmentDraftKey, attachmentDrafts, chatDraftKey, storeAttachedFiles]);

  const [text, setText] = React.useState(() => readChatDraft(chatDraftIdentity).text);
  const [isDragging, setIsDragging] = React.useState(false);

  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const dragDepthRef = React.useRef(0);
  const submitInFlightRef = React.useRef(false);
  const loadedDraftKeyRef = React.useRef<string | null>(chatDraftKey);

  const textRef = React.useRef(text);
  const attachedFilesRef = React.useRef(attachedFiles);
  const inlineDraftsRef = React.useRef(inlineDrafts);
  const chatDraftIdentityRef = React.useRef(chatDraftIdentity);
  const inlineDraftTargetRef = React.useRef(inlineDraftTarget);
  const sessionIdRef = React.useRef(sessionId);
  const effectiveDirectoryRef = React.useRef(effectiveDirectory);
  const sessionIsWorkingRef = React.useRef(sessionIsWorking);
  const scrollToBottomRef = React.useRef(scrollToBottom);

  textRef.current = text;
  attachedFilesRef.current = attachedFiles;
  inlineDraftsRef.current = inlineDrafts;
  chatDraftIdentityRef.current = chatDraftIdentity;
  inlineDraftTargetRef.current = inlineDraftTarget;
  sessionIdRef.current = sessionId;
  effectiveDirectoryRef.current = effectiveDirectory;
  sessionIsWorkingRef.current = sessionIsWorking;
  scrollToBottomRef.current = scrollToBottom;

  const setDraftText = React.useCallback((nextValue: string) => {
    textRef.current = nextValue;
    setText(nextValue);
    const identity = chatDraftIdentityRef.current;
    if (identity) {
      if (nextValue) writeChatDraft(identity, nextValue, []);
      else clearChatDraft(identity);
    }
  }, []);

  React.useLayoutEffect(() => {
    if (loadedDraftKeyRef.current !== chatDraftKey) {
      loadedDraftKeyRef.current = chatDraftKey;
      const saved = readChatDraft(chatDraftIdentity).text;
      textRef.current = saved;
      setText(saved);
    }
    if (!active) return;
    useInputStore.getState().selectAttachmentDraft(chatDraftIdentity);
    useInputStore.getState().setComposerAddress({
      inline: inlineDraftTarget,
      attachments: chatDraftIdentity,
    });
    return () => {
      useInputStore.getState().setComposerAddress(null);
    };
  }, [active, chatDraftIdentity, chatDraftKey, inlineDraftTarget]);

  React.useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxHeight = isMobile ? MAX_MOBILE_TEXTAREA_HEIGHT_PX : MAX_DESKTOP_TEXTAREA_HEIGHT_PX;
    const scrollHeight = el.scrollHeight;
    if (scrollHeight > 0) {
      el.style.height = `${Math.min(scrollHeight, maxHeight)}px`;
    }
  }, [isMobile, text]);

  React.useEffect(() => {
    if (!active || pendingInputText === null || pendingInputTarget !== null) return;
    const consumed = useInputStore.getState().consumePendingInputText(null);
    if (!consumed) return;
    const nextValue = consumed.mode === 'append-inline'
      ? appendInline(textRef.current, consumed.text)
      : appendWithBreaks(textRef.current, consumed.text);
    setDraftText(nextValue);
    textareaRef.current?.focus();
  }, [active, pendingInputMode, pendingInputTarget, pendingInputText, setDraftText]);

  const executeSubmit = React.useCallback(async (opts?: { textOverride?: string }) => {
    if (submitInFlightRef.current) return;
    if (offline || isChatActionUnavailable()) return;

    const rawText = opts?.textOverride !== undefined ? opts.textOverride : textRef.current;
    const trimmedText = rawText.trim();
    const identitySnapshot = chatDraftIdentityRef.current;
    const inlineTargetSnapshot = inlineDraftTargetRef.current;
    const runtimeKeySnapshot = getRuntimeKey();
    const isCurrentRuntime = captureRuntimeInstance();
    const sessionSnapshot = sessionIdRef.current;
    const draftSnapshot = useSessionUIStore.getState().newSessionDraft;
    const targetDirectory = effectiveDirectoryRef.current;
    const attachmentsSnapshot = [...useInputStore.getState().getAttachedFiles(identitySnapshot)];
    const inlineDraftsSnapshot = inlineTargetSnapshot
      ? [...useInlineCommentDraftStore.getState().getDrafts(inlineTargetSnapshot)]
      : [];
    const syntheticPartsSnapshot = [...(useInputStore.getState().getPendingSyntheticParts(null) ?? [])];

    const hasOutgoing =
      trimmedText.length > 0
      || attachmentsSnapshot.length > 0
      || inlineDraftsSnapshot.length > 0
      || syntheticPartsSnapshot.length > 0;
    if (!hasOutgoing) return;

    const {
      currentProviderId: providerID,
      currentModelId: modelID,
      currentAgentName: agent,
      currentVariant: variant,
    } = useConfigStore.getState();
    if (!providerID || !modelID) {
      toast.error(t('chat.chatInput.toast.noModelSelected'));
      return;
    }

    const snapshot = {
      text: rawText,
      attachments: attachmentsSnapshot,
      inlineDrafts: inlineDraftsSnapshot,
      syntheticParts: syntheticPartsSnapshot,
    };

    const restoreSnapshot = () => {
      const currentIdentity = chatDraftIdentityRef.current;
      const isSameIdentity = (currentIdentity ? getChatDraftIdentityKey(currentIdentity) : null)
        === (identitySnapshot ? getChatDraftIdentityKey(identitySnapshot) : null);
      if (isSameIdentity) {
        textRef.current = snapshot.text;
        setText(snapshot.text);
      }
      if (identitySnapshot) {
        if (snapshot.text) writeChatDraft(identitySnapshot, snapshot.text, []);
        else clearChatDraft(identitySnapshot);
        if (snapshot.attachments.length > 0) {
          useInputStore.getState().restoreAttachedFiles(snapshot.attachments, identitySnapshot);
        }
      }
      if (inlineTargetSnapshot && snapshot.inlineDrafts.length > 0) {
        useInlineCommentDraftStore.getState().restoreDrafts(
          { ...inlineTargetSnapshot, runtimeKey: runtimeKeySnapshot },
          snapshot.inlineDrafts,
        );
      }
      if (snapshot.syntheticParts.length > 0 && isSameIdentity) {
        useInputStore.getState().setPendingSyntheticParts(snapshot.syntheticParts, null);
      }
    };

    submitInFlightRef.current = true;
    const queueMode = sessionIsWorkingRef.current && Boolean(sessionSnapshot);
    try {
      const allowed = await beforeAppStudioComposerSubmit({
        primaryText: trimmedText,
        attachments: attachmentsSnapshot,
      });
      if (!allowed) {
        restoreSnapshot();
        return;
      }

      const sortedInlineDrafts = [...inlineDraftsSnapshot].sort((a, b) => a.createdAt - b.createdAt);
      const contextParts = sortedInlineDrafts.map((draft) => createContextPart(contextPayloadFromDraft(draft)));
      const additionalParts = [
        ...contextParts.map((part) => ({
          text: part.text,
          synthetic: true,
          metadata: part.metadata,
        })),
        ...syntheticPartsSnapshot.map((part) => ({
          text: part.text,
          synthetic: true,
          ...(part.id ? { id: part.id } : {}),
        })),
      ];
      const queuedContext: QueuedContextPart[] = [
        ...contextParts.map((part) => ({
          kind: 'context' as const,
          text: part.text,
          metadata: part.metadata,
        })),
        ...syntheticPartsSnapshot.map((part) => ({
          kind: 'synthetic' as const,
          text: part.text,
          ...(part.id ? { id: part.id } : {}),
        })),
      ];

      textRef.current = '';
      setText('');
      if (identitySnapshot) {
        clearChatDraft(identitySnapshot);
        if (attachmentsSnapshot.length > 0) {
          useInputStore.getState().clearAttachedFiles(identitySnapshot);
        }
      }
      if (inlineTargetSnapshot && inlineDraftsSnapshot.length > 0) {
        useInlineCommentDraftStore.getState().consumeDrafts(inlineTargetSnapshot);
      }
      if (syntheticPartsSnapshot.length > 0) {
        useInputStore.getState().consumePendingSyntheticParts(null, syntheticPartsSnapshot);
      }

      if (queueMode && sessionSnapshot) {
        const queueTarget = createMessageQueueTarget(sessionSnapshot, targetDirectory, runtimeKeySnapshot);
        if (!queueTarget) {
          restoreSnapshot();
          return;
        }
        await useMessageQueueStore.getState().addToQueue(queueTarget, {
          content: trimmedText,
          text: trimmedText,
          attachments: attachmentsSnapshot.length > 0 ? attachmentsSnapshot : undefined,
          context: queuedContext.length > 0 ? queuedContext : undefined,
          sendConfig: {
            providerID,
            modelID,
            agent: agent ?? undefined,
            variant: variant ?? undefined,
          },
        });
      } else {
        const options: SendMessageOptions = sessionSnapshot
          ? {
              userInitiated: true,
              isCurrentRuntime,
              sessionId: sessionSnapshot,
              directory: targetDirectory,
              target: targetDirectory
                ? { runtimeKey: runtimeKeySnapshot, sessionId: sessionSnapshot, directory: targetDirectory }
                : undefined,
            }
          : {
              userInitiated: true,
              isCurrentRuntime,
              draftSnapshot,
            };
        await useSessionUIStore.getState().sendMessage(
          trimmedText,
          providerID,
          modelID,
          agent,
          attachmentsSnapshot.length > 0 ? attachmentsSnapshot : undefined,
          undefined,
          additionalParts.length > 0 ? additionalParts : undefined,
          variant ?? null,
          'normal',
          options,
        );
      }

      afterAppStudioComposerSubmit(targetDirectory);
      scrollToBottomRef.current();
    } catch (error) {
      restoreSnapshot();
      console.warn('[HostedComposer] failed to submit message:', error);
      toast.error(
        queueMode
          ? t('chat.queuedMessage.toast.queueFailed')
          : t('chat.chatInput.toast.messageSendFailed'),
      );
    } finally {
      submitInFlightRef.current = false;
    }
  }, [offline, t]);

  const draftSubmitDraftId = newSessionDraftOpen ? newSessionDraft.draftId : null;

  React.useEffect(() => {
    if (!active || pendingDraftSubmit == null) return;
    if (offline || isChatActionUnavailable()) return;
    if (draftSubmitDraftId !== pendingDraftSubmit.draftId) return;
    if (!configCatalogLoaded || !currentProviderId || !currentModelId) return;
    const submittedText = useInputStore.getState().consumePendingDraftSubmit(draftSubmitDraftId);
    if (!submittedText) return;
    const unsentSyntheticCount = useInputStore.getState().getPendingSyntheticParts(null)?.length ?? 0;
    const composerHolds =
      textRef.current.trim().length > 0
      || attachedFilesRef.current.length > 0
      || inlineDraftsRef.current.length > 0
      || unsentSyntheticCount > 0;
    if (composerHolds) {
      setDraftText(appendWithBreaks(textRef.current, submittedText));
      textareaRef.current?.focus();
      return;
    }
    void executeSubmit({ textOverride: submittedText });
  }, [
    active,
    configCatalogLoaded,
    currentModelId,
    currentProviderId,
    draftSubmitDraftId,
    executeSubmit,
    offline,
    pendingDraftSubmit,
    setDraftText,
  ]);

  React.useEffect(() => {
    if (!active || pendingPresetSubmit == null) return;
    if (offline || isChatActionUnavailable()) return;
    if (!configCatalogLoaded || !currentProviderId || !currentModelId) return;
    const preset = useInputStore.getState().consumePendingPresetSubmit();
    if (!preset) return;
    const unsentSyntheticCount = useInputStore.getState().getPendingSyntheticParts(null)?.length ?? 0;
    const composerHolds =
      textRef.current.trim().length > 0
      || attachedFilesRef.current.length > 0
      || inlineDraftsRef.current.length > 0
      || unsentSyntheticCount > 0;
    if (composerHolds) {
      setDraftText(appendWithBreaks(textRef.current, preset.text));
      textareaRef.current?.focus();
      return;
    }
    void executeSubmit({ textOverride: preset.text });
  }, [
    active,
    configCatalogLoaded,
    currentModelId,
    currentProviderId,
    executeSubmit,
    offline,
    pendingPresetSubmit,
    setDraftText,
  ]);

  const attachFiles = React.useCallback(async (files: readonly File[], fromClipboard = false) => {
    if (files.length === 0) return;
    const identity = chatDraftIdentityRef.current;
    const existing = [...useInputStore.getState().getAttachedFiles(identity)];
    const reserved = existing.map((file) => file.filename);
    const added: AttachedFile[] = [];

    for (const file of files) {
      if (file.size > MAX_INLINE_ATTACHMENT_BYTES) {
        const limitBytes = file.size > MAX_SAVED_ATTACHMENT_BYTES
          ? MAX_SAVED_ATTACHMENT_BYTES
          : MAX_INLINE_ATTACHMENT_BYTES;
        toast.error(t('chat.fileAttachment.toast.overSendLimit', {
          name: file.name,
          size: formatFileSize(limitBytes),
        }));
        continue;
      }
      try {
        const prepared = await prepareLocalAttachments(file, reserved);
        if (!prepared || prepared.length === 0) {
          toast.error(
            fromClipboard
              ? t('chat.chatInput.toast.clipboardAttachFailed')
              : t('chat.chatInput.toast.attachNamedFailed', { name: file.name }),
          );
          continue;
        }
        for (const item of prepared) {
          reserved.push(item.filename);
          added.push(item);
        }
      } catch {
        toast.error(
          fromClipboard
            ? t('chat.chatInput.toast.clipboardAttachFailed')
            : t('chat.chatInput.toast.attachNamedFailed', { name: file.name }),
        );
      }
    }

    if (added.length > 0) {
      const latest = useInputStore.getState().getAttachedFiles(identity);
      useInputStore.getState().setAttachedFiles([...latest, ...added], identity);
    }
  }, [t]);

  const handleKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isIMECompositionEvent(event)) return;
    if (event.key !== 'Enter') return;
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    void executeSubmit();
  }, [executeSubmit]);

  const handlePaste = React.useCallback((event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const data = event.clipboardData;
    if (!data) return;
    const files: File[] = [];
    if (data.items && data.items.length > 0) {
      for (const item of Array.from(data.items)) {
        if (item.kind !== 'file') continue;
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    } else if (data.files && data.files.length > 0) {
      files.push(...Array.from(data.files));
    }
    if (files.length === 0) return;
    event.preventDefault();
    void attachFiles(files, true);
  }, [attachFiles]);

  const handlePickFiles = React.useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileInputChange = React.useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    void attachFiles(files);
  }, [attachFiles]);

  const handleRemoveAttachment = React.useCallback((id: string) => {
    const identity = chatDraftIdentityRef.current;
    if (!identity) {
      useInputStore.getState().removeAttachedFile(id);
      return;
    }
    const current = useInputStore.getState().getAttachedFiles(identity);
    const target = current.find((file) => file.id === id);
    const next = target?.sourceDocumentId
      ? current.filter((file) => file.sourceDocumentId !== target.sourceDocumentId)
      : current.filter((file) => file.id !== id);
    useInputStore.getState().setAttachedFiles(next, identity);
  }, []);

  const handleRemoveInlineDraft = React.useCallback((draftId: string) => {
    const target = inlineDraftTargetRef.current;
    if (!target) return;
    useInlineCommentDraftStore.getState().removeDraft(target, draftId);
  }, []);

  const handleStop = React.useCallback(() => {
    if (offline || isChatActionUnavailable() || !sessionIdRef.current) return;
    void abortCurrentOperation(sessionIdRef.current);
  }, [offline]);

  const hasDraggedFiles = (event: React.DragEvent<HTMLDivElement>): boolean =>
    Array.from(event.dataTransfer?.types ?? []).includes('Files');

  const handleDragEnter = React.useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }, []);

  const handleDragOver = React.useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDragLeave = React.useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = React.useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    void attachFiles(files);
  }, [attachFiles]);

  const hasDraftText = text.length > 0;
  const hasSyntheticParts = (pendingSyntheticParts?.length ?? 0) > 0;
  const hasContent =
    text.trim().length > 0
    || attachedFiles.length > 0
    || inlineDrafts.length > 0
    || hasSyntheticParts;
  const isQueuedAction = sessionIsWorking && Boolean(sessionId);
  const canStop = sessionIsWorking && Boolean(sessionId) && !offline;
  const canSend = !offline && hasContent && Boolean(sessionId || newSessionDraftOpen);
  const placeholder = newSessionDraftOpen
    ? t('studio.start.changePrompt')
    : t('chat.chatInput.placeholder.chatCompact');

  return {
    textareaRef,
    fileInputRef,
    text,
    placeholder,
    offline,
    isDragging,
    hasContent,
    hasDraftText,
    isQueuedAction,
    canSend,
    canStop,
    attachedFiles,
    inlineDrafts,
    onTextChange: setDraftText,
    onKeyDown: handleKeyDown,
    onPaste: handlePaste,
    onPickFiles: handlePickFiles,
    onFileInputChange: handleFileInputChange,
    onRemoveAttachment: handleRemoveAttachment,
    onRemoveInlineDraft: handleRemoveInlineDraft,
    onSubmit: () => {
      void executeSubmit();
    },
    onStop: handleStop,
    onDragEnter: handleDragEnter,
    onDragOver: handleDragOver,
    onDragLeave: handleDragLeave,
    onDrop: handleDrop,
  };
}
