import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { notifyAppStudioComposerSubmitted } from '@/components/app-studio/host/composerSubmitHooks';
import { useDismissOnOutsideOrEscape } from '@/hooks/useAppStudioUiUtils';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import {
  buildPortalNavigationUrl,
  setCachedPortalOrigin,
} from '@/lib/app-studio/hostCapabilities';
import {
  studioHostApi,
  type StudioAppSummary,
} from '@/lib/app-studio/studioHostApi';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useHostedNewViewStore } from './hostedNewViewState';

const NEW_PROJECT_VALUE = '__new__';

export interface HostedNewViewProps {
  appId: string;
  onNavigateToUrl?: (url: string) => void;
}

export const HostedNewView: React.FC<HostedNewViewProps> = ({
  appId,
  onNavigateToUrl,
}) => {
  const { activeProject } = useActiveProjectLayoutMode();
  const appInfo = useHostedNewViewStore((state) => state.hostedAppInfo);
  const setHostedAppInfo = useHostedNewViewStore((state) => state.setHostedAppInfo);
  const closeHostedNewView = useHostedNewViewStore((state) => state.closeHostedNewView);

  const [prompt, setPrompt] = React.useState('');
  const [selectedTarget, setSelectedTarget] = React.useState<string>(appId);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [projectSearch, setProjectSearch] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const pickerContainerRef = React.useRef<HTMLDivElement | null>(null);
  const searchInputRef = React.useRef<HTMLInputElement | null>(null);

  useDismissOnOutsideOrEscape(pickerOpen, pickerContainerRef, () => setPickerOpen(false));

  React.useEffect(() => {
    if (pickerOpen) {
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    setProjectSearch('');
  }, [pickerOpen]);

  React.useEffect(() => {
    if (appInfo && appInfo.id === appId) return;
    let cancelled = false;
    void studioHostApi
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
      name: appInfo?.name?.trim() || '当前项目',
    };
    return [fallback, ...raw];
  }, [appId, appInfo?.name, appInfo?.slug, appInfo?.switcher_apps]);

  const filteredProjects = React.useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return projectOptions;
    return projectOptions.filter(
      (item) =>
        item.name.toLowerCase().includes(q) || item.slug.toLowerCase().includes(q),
    );
  }, [projectOptions, projectSearch]);

  const isCreatingNewProject = selectedTarget === NEW_PROJECT_VALUE;
  const selectedProjectLabel = isCreatingNewProject
    ? '新建项目'
    : projectOptions.find((item) => item.id === selectedTarget)?.name ??
      appInfo?.name?.trim() ??
      '当前项目';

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

  const submit = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      if (selectedTarget === NEW_PROJECT_VALUE) {
        const created = await studioHostApi.createSiblingApp(appId, {
          initial_prompt: trimmed,
        });
        navigateTopLevel(buildPortalNavigationUrl(`/wake/${encodeURIComponent(created.id)}`));
        return;
      }

      if (selectedTarget !== appId) {
        await studioHostApi.queueSiblingAppPrompt(appId, selectedTarget, {
          initial_prompt: trimmed,
        });
        navigateTopLevel(buildPortalNavigationUrl(`/wake/${encodeURIComponent(selectedTarget)}`));
        return;
      }

      // Target is the current project: enter split chat + preview mode and start generating
      closeHostedNewView();
      notifyAppStudioComposerSubmitted();
      useUIStore.getState().setSidebarOpen(false);

      const studio = useAppStudioStore.getState();
      let handledByRequirement = false;
      if (activeProject?.id && activeProject.path) {
        const createdReq = await studio.createRequirementFromMessage({
          projectId: activeProject.id,
          projectDirectory: activeProject.path,
          firstMessage: trimmed,
        });
        handledByRequirement = Boolean(createdReq);
      }

      if (!handledByRequirement) {
        const config = useConfigStore.getState();
        const sessionUi = useSessionUIStore.getState();
        const providerId = config.currentProviderId;
        const modelId = config.currentModelId;
        if (providerId && modelId) {
          sessionUi.openNewSessionDraft({
            directoryOverride: activeProject?.path ?? null,
          });
          void sessionUi.sendMessage(
            trimmed,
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
            initialPrompt: trimmed,
          });
        }
      }
      setPrompt('');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : '提交失败，请稍后重试。',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submit();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <div
      data-hosted-new-view="true"
      className="mx-auto flex h-full w-full max-w-2xl flex-col items-center justify-center px-6 py-10"
    >
      <div className="mb-6 flex flex-col items-center gap-2.5 text-center">
        <OpenChamberLogo width={40} height={40} isAnimated={submitting} />
        <div className="flex flex-col gap-0.5">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            今天想构建点什么？
          </h1>
          <p className="text-xs text-muted-foreground">
            选择已有项目继续迭代，或直接新建一个独立应用工作区
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="oc-surface-floating oc-glass-floating oc-composer-sheen w-full rounded-xl p-3"
      >
        <textarea
          data-hosted-new-prompt-input="true"
          rows={4}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={submitting}
          placeholder={
            isCreatingNewProject
              ? '描述你想新建的应用...'
              : `描述你想在 ${selectedProjectLabel} 里构建的功能...`
          }
          className="w-full resize-none bg-transparent px-1 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none dark:bg-transparent"
        />

        {errorMessage ? (
          <div
            role="alert"
            className="mb-2 rounded-lg bg-[var(--status-error-background)] px-3 py-1.5 text-xs text-[var(--status-error-text)]"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2 pt-2">
          <div ref={pickerContainerRef} className="relative">
            <button
              type="button"
              data-hosted-project-picker-trigger="true"
              aria-expanded={pickerOpen}
              aria-haspopup="listbox"
              disabled={submitting}
              onClick={() => setPickerOpen((prev) => !prev)}
              className={cn(
                'inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors',
                pickerOpen
                  ? 'bg-interactive-selection text-interactive-selection-foreground'
                  : 'oc-tile oc-tile-hover text-foreground',
              )}
            >
              <Icon
                name={isCreatingNewProject ? 'add' : 'folder'}
                className="size-3.5 shrink-0 text-muted-foreground"
              />
              <span className="truncate">{selectedProjectLabel}</span>
              <Icon
                name={pickerOpen ? 'arrow-up-s' : 'arrow-down-s'}
                className="size-3.5 shrink-0 text-muted-foreground"
              />
            </button>

            {pickerOpen ? (
              <div
                role="listbox"
                data-hosted-project-picker-menu="true"
                className="oc-glass-popover oc-glass-floating absolute start-0 top-full z-50 mt-1.5 w-64 overflow-hidden rounded-xl p-1.5 text-xs text-foreground"
              >
                <div className="relative mb-1 flex items-center border-b border-edge-muted pb-1.5">
                  <Icon
                    name="search"
                    className="pointer-events-none absolute start-2 size-3.5 text-muted-foreground"
                  />
                  <input
                    ref={searchInputRef}
                    type="search"
                    data-hosted-project-search="true"
                    value={projectSearch}
                    onChange={(event) => setProjectSearch(event.target.value)}
                    placeholder="搜索项目"
                    className="w-full rounded-md bg-transparent py-1 ps-7 pe-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />
                </div>

                <div className="max-h-48 space-y-0.5 overflow-y-auto">
                  {filteredProjects.length === 0 ? (
                    <div className="px-2 py-2 text-center text-[11px] text-muted-foreground">
                      未找到匹配的项目
                    </div>
                  ) : (
                    filteredProjects.map((item) => {
                      const active = selectedTarget === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          data-hosted-project-option={item.id}
                          onClick={() => {
                            setSelectedTarget(item.id);
                            setPickerOpen(false);
                          }}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start transition-colors',
                            active
                              ? 'bg-interactive-selection font-medium text-interactive-selection-foreground'
                              : 'text-foreground/85 hover:bg-interactive-hover hover:text-foreground',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Icon
                              name="folder"
                              className="size-3.5 shrink-0 text-muted-foreground"
                            />
                            <span className="truncate">{item.name}</span>
                          </span>
                          {active ? <Icon name="check" className="size-3.5 shrink-0" /> : null}
                        </button>
                      );
                    })
                  )}
                </div>

                <div className="my-1 border-t border-edge-muted" />

                <button
                  type="button"
                  role="option"
                  aria-selected={isCreatingNewProject}
                  data-hosted-project-option={NEW_PROJECT_VALUE}
                  onClick={() => {
                    setSelectedTarget(NEW_PROJECT_VALUE);
                    setPickerOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start transition-colors',
                    isCreatingNewProject
                      ? 'bg-interactive-selection font-medium text-interactive-selection-foreground'
                      : 'text-foreground/85 hover:bg-interactive-hover hover:text-foreground',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <Icon name="add" className="size-3.5 shrink-0 text-muted-foreground" />
                    <span>新建项目</span>
                  </span>
                  {isCreatingNewProject ? (
                    <Icon name="check" className="size-3.5 shrink-0" />
                  ) : null}
                </button>
              </div>
            ) : null}
          </div>

          <Button
            type="submit"
            size="sm"
            data-hosted-new-submit="true"
            disabled={submitting || !prompt.trim()}
          >
            {submitting ? (
              <>
                <Icon name="loader-4" className="size-3.5 animate-spin" />
                <span>{isCreatingNewProject ? '创建中' : '启动中'}</span>
              </>
            ) : (
              <>
                <Icon name="arrow-up" className="size-3.5" />
                <span>{isCreatingNewProject ? '创建并打开' : '发送'}</span>
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
};
