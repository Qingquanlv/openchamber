import React from 'react';
import { Popover } from '@base-ui/react/popover';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { notifyAppStudioComposerSubmitted } from '@/components/app-studio/host/composerSubmitHooks';
import { ButtonTooltip, TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { Command, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { handleDropdownNavigationKey } from '@/components/ui/dropdown-navigation';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { commandSearchAtBottomClass, usePopupSideOnOpen } from '@/components/ui/popup-side';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { isIMECompositionEvent } from '@/lib/ime';
import { useHeightMorphRef, useWidthMorph } from '@/lib/motion/useSizeMorph';
import { formatShortcutForDisplay } from '@/lib/shortcuts';
import { RequirementStatusLabel } from '@/components/app-studio/sidebar/RequirementStatusLabel';
import { useActiveProjectLayoutMode, useProjectRequirementGroups } from '@/hooks/useAppStudioSync';
import {
  buildPortalNavigationUrl,
  platformApi,
  setCachedPortalOrigin,
  type StudioAppSummary,
} from '@/lib/app-studio/platformApi';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useHostedNewViewStore } from './hostedNewViewState';

const NEW_PROJECT_VALUE = '__new__';

interface ProjectPickerProps {
  projectOptions: readonly StudioAppSummary[];
  selectedTarget: string;
  label: string;
  disabled: boolean;
  onSelect: (target: string) => void;
}

function ProjectPicker({ projectOptions, selectedTarget, label, disabled, onSelect }: ProjectPickerProps) {
  const { t } = useI18n();
  const projectTitle = t('studio.start.destination');
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [projectSearch, setProjectSearch] = React.useState('');

  const pickerTriggerRef = React.useRef<HTMLButtonElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const morphPopupHeight = useHeightMorphRef();
  const pickerSide = usePopupSideOnOpen(pickerOpen, pickerTriggerRef, 'top');
  useWidthMorph(pickerTriggerRef);

  const isCreatingNewProject = selectedTarget === NEW_PROJECT_VALUE;
  const filteredProjects = React.useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return projectOptions;
    return projectOptions.filter(
      (item) =>
        item.name.toLowerCase().includes(q) || item.slug.toLowerCase().includes(q),
    );
  }, [projectOptions, projectSearch]);

  const handleOpenChange = (open: boolean) => {
    setPickerOpen(open);
    if (!open) setProjectSearch('');
  };

  const chooseProject = (target: string) => {
    onSelect(target);
    handleOpenChange(false);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isIMECompositionEvent(event)) {
      event.stopPropagation();
      return;
    }
    handleDropdownNavigationKey(event, (key) => {
      event.currentTarget.dispatchEvent(new KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true,
      }));
    });
  };

  return (
    <Popover.Root open={pickerOpen} onOpenChange={handleOpenChange}>
      <Popover.Trigger
        ref={pickerTriggerRef}
        render={<Button variant="ghost" size="sm" />}
        data-hosted-project-picker-trigger="true"
        disabled={disabled}
        aria-label={projectTitle + ' · ' + label}
        className={cn(
          'min-w-0 shrink gap-1.5 overflow-hidden text-foreground pointer-coarse:min-h-11',
          'data-[popup-open]:bg-interactive-hover data-[popup-open]:text-foreground',
        )}
      >
        <Icon name={isCreatingNewProject ? 'add' : 'folder'} className="hidden size-4 @sm:block" />
        <span dir="auto" className="min-w-0 truncate" title={label}>
          {label}
        </span>
        <Icon name={pickerOpen ? 'arrow-up-s' : 'arrow-down-s'} className="size-4" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side={pickerSide} align="start" sideOffset={6} className="z-50">
          <Popover.Popup
            aria-label={projectTitle}
            ref={morphPopupHeight}
            initialFocus={searchInputRef}
            data-hosted-project-picker-menu="true"
            className={cn(dropdownMenuPopupClass, 'flex w-72 max-w-[calc(100vw-2rem)] flex-col p-0')}
          >
            <Command
              label={t('chat.chatInput.draftPicker.searchProjects')}
              shouldFilter={false}
              vimBindings={false}
              className={cn('min-h-0 flex-1', pickerSide === 'top' && commandSearchAtBottomClass)}
            >
              <CommandInput
                ref={searchInputRef}
                data-hosted-project-search="true"
                value={projectSearch}
                onValueChange={setProjectSearch}
                onKeyDown={handleSearchKeyDown}
                placeholder={t('chat.chatInput.draftPicker.searchProjects')}
              />
              <CommandList label={projectTitle} className="max-h-60 scroll-pb-10 px-1 pt-1">
                {filteredProjects.length === 0 ? (
                  <div role="status" className="typography-ui-label px-2 py-4 text-center text-muted-foreground">
                    {t('chat.chatInput.draftPicker.noProjectsFound')}
                  </div>
                ) : (
                  filteredProjects.map((item) => (
                    <CommandItem
                      key={item.id}
                      value={item.id}
                      data-hosted-project-option={item.id}
                      aria-current={selectedTarget === item.id}
                      onSelect={chooseProject}
                    >
                      <Icon name="folder" />
                      <span dir="auto" className="oc-ui-start-align min-w-0 flex-1 truncate">
                        {item.name}
                      </span>
                      {selectedTarget === item.id ? <Icon name="check" /> : null}
                    </CommandItem>
                  ))
                )}
                <div className="sticky bottom-0 bg-surface-elevated py-1">
                  <CommandSeparator className="mt-0 mb-1" />
                  <CommandItem
                    value={NEW_PROJECT_VALUE}
                    data-hosted-project-option={NEW_PROJECT_VALUE}
                    aria-current={isCreatingNewProject}
                    onSelect={chooseProject}
                  >
                    <Icon name="add" />
                    <span className="flex-1">{t('studio.start.newProject')}</span>
                    {isCreatingNewProject ? <Icon name="check" /> : null}
                  </CommandItem>
                </div>
              </CommandList>
            </Command>
            <GlassRedrawGuard />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ContinueRequirements({ projectId, disabled }: { projectId: string; disabled: boolean }) {
  const { t } = useI18n();
  const groups = useProjectRequirementGroups();
  const currentGroup = groups.find((group) => group.projectId === projectId);
  const work = currentGroup?.activeRequirements.slice(0, 3);
  if (!work?.length) return null;

  return (
    <section data-hosted-resume="true" className="mt-7 min-w-0 px-1">
      <h2 className="mb-2 px-1.5 typography-ui-label font-medium text-muted-foreground">
        {t('studio.start.resume')}
      </h2>
      <div className="space-y-0.5">
        {work.map((item) => (
          <button
            key={item.sliceId}
            type="button"
            data-hosted-continue-item={item.sliceId}
            disabled={disabled}
            onClick={() => {
              useHostedNewViewStore.getState().closeHostedNewView();
              useAppStudioStore.getState().selectRequirement(item);
            }}
            className="flex min-h-10 w-full min-w-0 items-center gap-2.5 rounded-lg px-1.5 text-start typography-ui-label oc-title-rest hover:bg-interactive-hover/60 hover:text-foreground pointer-coarse:min-h-11"
          >
            <Icon name="chat-3" className="size-4 shrink-0 text-muted-foreground" />
            <span dir="auto" className="oc-ui-start-align min-w-0 flex-1 truncate" title={item.title}>
              {item.title}
            </span>
            <RequirementStatusLabel item={item} />
            <Icon name="arrow-right-s" className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
          </button>
        ))}
      </div>
    </section>
  );
}

export interface HostedNewViewProps {
  appId: string;
  onNavigateToUrl?: (url: string) => void;
}

export const HostedNewView: React.FC<HostedNewViewProps> = ({
  appId,
  onNavigateToUrl,
}) => {
  const { t } = useI18n();
  const pageTitleId = React.useId();
  const promptRef = React.useRef<HTMLTextAreaElement>(null);
  const { activeProject } = useActiveProjectLayoutMode();
  const appInfo = useHostedNewViewStore((state) =>
    state.hostedAppInfo?.id === appId ? state.hostedAppInfo : null,
  );
  const setHostedAppInfo = useHostedNewViewStore((state) => state.setHostedAppInfo);
  const closeHostedNewView = useHostedNewViewStore((state) => state.closeHostedNewView);

  const draft = useHostedNewViewStore((state) => state.draft?.appId === appId ? state.draft : null);
  const prompt = draft?.prompt ?? '';
  const submitting = Boolean(draft?.submitting);
  const errorMessage = draft?.errorMessage;
  const selectedTarget = draft?.target ?? appId;

  const updateDraft = (text: string, target = selectedTarget) => {
    useHostedNewViewStore.setState({ draft: { appId, target, prompt: text } });
  };

  React.useEffect(() => {
    if (appInfo) return;
    let cancelled = false;
    void platformApi
      .getApp(appId)
      .then((data) => {
        if (cancelled) return;
        if (data.portal_origin) {
          setCachedPortalOrigin(data.portal_origin);
        }
        setHostedAppInfo(data);
      })
      .catch(() => {
        void 0;
      });
    return () => {
      cancelled = true;
    };
  }, [appId, appInfo, setHostedAppInfo]);

  const projectOptions = React.useMemo<StudioAppSummary[]>(() => {
    const raw = appInfo?.switcher_apps ?? [];
    if (raw.some((item) => item.id === appId)) {
      return raw;
    }
    const fallback: StudioAppSummary = {
      id: appId,
      slug: appInfo?.slug ?? appId,
      name: appInfo?.name?.trim() || t('chat.chatInput.draftPicker.projectTitle'),
    };
    return [fallback, ...raw];
  }, [appId, appInfo?.name, appInfo?.slug, appInfo?.switcher_apps, t]);

  const isCreatingNewProject = selectedTarget === NEW_PROJECT_VALUE;
  const targetProject = projectOptions.find((item) => item.id === selectedTarget);
  const selectedProjectLabel = isCreatingNewProject
    ? t('studio.start.newProject')
    : targetProject?.name ?? t('chat.chatInput.draftPicker.noProjectsFound');

  const selectTarget = (target: string) => {
    updateDraft(prompt, target);
    promptRef.current?.focus();
  };

  const navigateTopLevel = React.useCallback(
    (url: string) => {
      if (onNavigateToUrl) {
        onNavigateToUrl(url);
        return;
      }
      window.location.assign(url);
    },
    [onNavigateToUrl],
  );

  const trimmedPrompt = prompt.trim();
  const canSubmit = !submitting && trimmedPrompt.length > 0 && (isCreatingNewProject || Boolean(targetProject));

  const submit = async () => {
    if (!canSubmit || !draft || useHostedNewViewStore.getState().draft !== draft) return;
    const pending = { ...draft, submitting: true };
    useHostedNewViewStore.setState({ draft: pending });

    const finishSubmission = () => {
      const view = useHostedNewViewStore.getState();
      if (view.draft !== pending) return false;
      useHostedNewViewStore.setState({ draft: null });
      return view.hostedNewOpen;
    };

    try {
      if (selectedTarget !== appId) {
        const input = { initial_prompt: trimmedPrompt };
        let destination = selectedTarget;
        if (isCreatingNewProject) {
          destination = (await platformApi.createSiblingApp(appId, input)).id;
        } else {
          await platformApi.queueSiblingAppPrompt(appId, selectedTarget, input);
        }
        if (!finishSubmission()) return;
        navigateTopLevel(buildPortalNavigationUrl(`/wake/${encodeURIComponent(destination)}`));
        return;
      }

      const studio = useAppStudioStore.getState();
      const created = activeProject?.id && activeProject.path
        ? await studio.createRequirementFromMessage({
            projectId: activeProject.id,
            projectDirectory: activeProject.path,
            firstMessage: trimmedPrompt,
            selectOnCreate: false,
          })
        : null;

      if (created) {
        if (!finishSubmission()) return;
        studio.selectRequirement(created, { initialPrompt: trimmedPrompt });
      } else {
        const view = useHostedNewViewStore.getState();
        if (view.draft !== pending) return;
        if (!view.hostedNewOpen) {
          useHostedNewViewStore.setState({ draft });
          return;
        }
        const config = useConfigStore.getState();
        const sessionUi = useSessionUIStore.getState();
        const providerId = config.currentProviderId;
        const modelId = config.currentModelId;
        if (providerId && modelId) {
          sessionUi.openNewSessionDraft({
            directoryOverride: activeProject?.path ?? null,
          });
          await sessionUi.sendMessage(
            trimmedPrompt,
            providerId,
            modelId,
            config.currentAgentName || undefined,
            undefined,
            undefined,
            undefined,
            config.currentVariant || undefined,
          );
        } else {
          sessionUi.openNewSessionDraft({
            directoryOverride: activeProject?.path ?? null,
            initialPrompt: trimmedPrompt,
          });
        }
        if (!finishSubmission()) return;
      }
      closeHostedNewView();
      notifyAppStudioComposerSubmitted();
      useUIStore.getState().setSidebarOpen(false);
    } catch (error) {
      if (useHostedNewViewStore.getState().draft !== pending) return;
      const message = error instanceof Error && error.message ? error.message : t('studio.start.failed');
      useHostedNewViewStore.setState({ draft: { ...draft, errorMessage: message } });
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submit();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isIMECompositionEvent(event) || event.repeat) return;
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submit();
    }
  };

  const submitLabel = isCreatingNewProject
    ? t('studio.start.createOpen')
    : selectedTarget === appId
      ? t('studio.start.send')
      : t('studio.start.sendOpen');
  const sendLabel = submitting ? t('studio.start.busy') : submitLabel;
  const suggestions = isCreatingNewProject
    ? [
        { icon: 'global', text: t('studio.start.site') },
        { icon: 'apps', text: t('studio.start.shop') },
        { icon: 'layout', text: t('studio.start.dashboard') },
      ] as const
    : [
        { icon: 'search', text: t('studio.start.addSearch') },
        { icon: 'smartphone', text: t('studio.start.mobile') },
        { icon: 'moon', text: t('studio.start.theme') },
      ] as const;

  return (
    <ScrollableOverlay
      data-hosted-new-view="true"
      outerClassName="min-h-0 min-w-0 flex-1"
      className="flex flex-col items-center px-4 py-8 sm:px-8"
      disableHorizontal
    >
      <div className="@container my-auto flex w-full max-w-[44rem] shrink-0 flex-col pb-[5svh]">
        <header className="mb-6 flex items-center justify-center gap-2 text-center @sm:gap-3">
          <OpenChamberLogo width={38} height={38} isAnimated={submitting} className="shrink-0" />
          <h1
            id={pageTitleId}
            className="min-w-0 text-balance text-xl @sm:text-2xl font-medium tracking-tight text-foreground @lg:text-3xl"
          >
            {isCreatingNewProject ? t('studio.start.createTitle') : t('studio.start.title')}
          </h1>
        </header>

        <form
          onSubmit={handleSubmit}
          aria-busy={submitting}
          className="oc-surface-floating oc-composer-surface oc-glass-floating oc-composer-sheen rounded-2xl p-3"
          data-theme-part="composer"
        >
          <textarea
            ref={promptRef}
            data-hosted-new-prompt-input="true"
            aria-labelledby={pageTitleId}
            aria-keyshortcuts="Control+Enter Meta+Enter"
            rows={3}
            value={prompt}
            onChange={(event) => updateDraft(event.target.value)}
            onKeyDown={handleKeyDown}
            readOnly={submitting}
            aria-invalid={Boolean(errorMessage)}
            placeholder={isCreatingNewProject ? t('studio.start.createPrompt') : t('studio.start.changePrompt')}
            className="typography-markdown block max-h-[38svh] min-h-24 w-full resize-none field-sizing-content overflow-y-auto bg-transparent px-1.5 pt-1 leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
          />

          <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              <span className="hidden shrink-0 ps-1 typography-meta text-muted-foreground @xl:inline">
                {t('studio.start.destination')}
              </span>
              <ProjectPicker
                projectOptions={projectOptions}
                selectedTarget={selectedTarget}
                label={selectedProjectLabel}
                disabled={submitting}
                onSelect={selectTarget}
              />
              {!isCreatingNewProject ? (
                <Button
                  type="button"
                  data-hosted-new-project="true"
                  variant="ghost"
                  size="sm"
                  className="hidden text-muted-foreground @xl:inline-flex"
                  disabled={submitting}
                  onClick={() => selectTarget(NEW_PROJECT_VALUE)}
                >
                  <Icon name="add" />
                  {t('studio.start.newProject')}
                </Button>
              ) : null}
            </div>
            <ButtonTooltip
              label={
                <TooltipLabelWithShortcut label={sendLabel} shortcut={formatShortcutForDisplay('mod+enter')} />
              }
            >
              <Button
                type="submit"
                data-hosted-new-submit="true"
                aria-label={sendLabel}
                disabled={!canSubmit}
                className="min-w-0 max-w-[55cqi] gap-1.5 rounded-lg @sm:max-w-[50cqi] pointer-coarse:min-h-11"
              >
                <span className="truncate">{sendLabel}</span>
                {submitting ? <Spinner aria-hidden /> : <Icon name="arrow-up" className="hidden size-4 @sm:block" />}
              </Button>
            </ButtonTooltip>
          </div>
        </form>

        <div className="mt-3 flex min-h-7 flex-wrap items-center justify-center gap-2">
          {errorMessage ? (
            <p role="alert" className="typography-meta w-full wrap-anywhere rounded-lg bg-[var(--status-error-background)] px-3 py-2 text-[var(--status-error-text)]">
              {errorMessage}
            </p>
          ) : (
            suggestions.map(({ icon, text }) => (
              <Button
                key={icon}
                type="button"
                data-hosted-example={icon}
                variant="chip"
                size="sm"
                disabled={submitting}
                className={cn(
                  'rounded-full text-muted-foreground pointer-coarse:min-h-11',
                  trimmedPrompt && 'hidden @sm:invisible @sm:inline-flex',
                )}
                onClick={() => {
                  updateDraft(text);
                  promptRef.current?.focus();
                }}
              >
                <Icon name={icon} className="size-3.5" />
                {text}
              </Button>
            ))
          )}
        </div>

        {selectedTarget === appId && activeProject ? (
          <ContinueRequirements projectId={activeProject.id} disabled={submitting} />
        ) : null}
      </div>
    </ScrollableOverlay>
  );
};
