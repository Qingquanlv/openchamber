import { useI18n } from '@/lib/i18n';
import React from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icon/Icon';
import {
  HostedAppSwitcher,
  HostedSidebarFooterNav,
} from '@/components/app-studio/portal/HostedAppSwitcher';
import { useHostedNewViewStore } from '@/components/app-studio/portal/hostedNewViewState';
import { SessionSearchInput } from '@/components/session/SessionSearchInput';
import { SidebarFooter } from '@/components/session/sidebar/shell/SidebarFooter';
import { Button } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useAppStudioSync, useProjectRequirementGroups } from '@/hooks/useAppStudioSync';
import { extractStudioAppIdFromHostname } from '@/lib/app-studio/platformApi';
import { sessionEvents } from '@/lib/sessionEvents';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import {
  resolveGlobalSessionDirectory,
  useGlobalSessionsStore,
} from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import {
  filterProjectRequirementTree,
  normalizeStudioDirectory,
  type ProjectRequirementGroup,
  type RequirementRowNode,
} from './projectRequirementModel';
import { RequirementStatusLabel } from './RequirementStatusLabel';
import { studioSidebarRow } from './studioSidebarRow';

interface RequirementTreeSidebarProps {
  isVisible?: boolean;
  mobileVariant?: boolean;
  hideDirectoryControls?: boolean;
  listControlsSlot?: HTMLElement | null;
  onSessionSelected?: (sessionId: string) => void;
  onOpenSettings?: () => void;
  onOpenUpdate?: () => void;
  showRuntimeButtons?: boolean;
  showUpdateButton?: boolean;
}

const conversationIcon = <Icon name="chat-3" className="size-4 shrink-0" />;

function RequirementRowButton({
  item,
  isSelected,
  onSelect,
}: {
  item: RequirementRowNode;
  isSelected: boolean;
  onSelect: (req: RequirementRowNode) => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      data-requirement-slice-id={item.sliceId}
      data-requirement-status={item.status}
      onClick={() => onSelect(item)}
      aria-current={isSelected ? 'page' : undefined}
      className={cn(studioSidebarRow(isSelected), item.archived && !isSelected && 'text-muted-foreground')}
    >
      {conversationIcon}
      <span dir="auto" title={item.title} className="oc-ui-start-align min-w-0 flex-1 truncate">
        {item.title}
      </span>
      <RequirementStatusLabel item={item} isSelected={isSelected} />
    </button>
  );
}

function ProjectRequirementSection({
  group,
  isActiveProject,
  flattenProjectHeader = false,
  suppressSelectionHighlight = false,
  isCollapsed,
  isArchivedExpanded,
  isDraftOpen,
  creatingRequirement,
  createRequirementError,
  draftInputText,
  onDraftInputChange,
  onToggleCollapse,
  onToggleArchived,
  onOpenNewRequirement,
  onCancelNewRequirement,
  onSubmitNewRequirement,
  onSelectGlobalChat,
  onSelectRequirement,
  activeTargetDirectory,
  activeSliceId,
  activeChatScopeKind,
}: {
  group: ProjectRequirementGroup;
  isActiveProject: boolean;
  flattenProjectHeader?: boolean;
  suppressSelectionHighlight?: boolean;
  isCollapsed: boolean;
  isArchivedExpanded: boolean;
  isDraftOpen: boolean;
  creatingRequirement: boolean;
  createRequirementError: string | null;
  draftInputText: string;
  onDraftInputChange: (value: string) => void;
  onToggleCollapse: () => void;
  onToggleArchived: () => void;
  onOpenNewRequirement: () => void;
  onCancelNewRequirement: () => void;
  onSubmitNewRequirement: () => void;
  onSelectGlobalChat: () => void;
  onSelectRequirement: (req: RequirementRowNode) => void;
  activeTargetDirectory: string | null;
  activeSliceId: string | null;
  activeChatScopeKind: 'global-chat' | 'requirement' | null;
}): React.ReactElement {
  const { t } = useI18n();
  const isGlobalSelected =
    !suppressSelectionHighlight &&
    activeChatScopeKind === 'global-chat' &&
    activeTargetDirectory === group.directory;

  return (
    <div data-project-requirement-group={group.projectId} className="space-y-0.5">
      {!flattenProjectHeader ? (
        <div className="group flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-interactive-hover/60">
          <button
            type="button"
            data-project-collapse-toggle={group.projectId}
            onClick={onToggleCollapse}
            aria-expanded={!isCollapsed}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-start"
          >
            <Icon
              name={isCollapsed ? 'arrow-right-s' : 'arrow-down-s'}
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <Icon
              name={isCollapsed ? 'folder' : 'folder-open'}
              className={cn(
                'size-3.5 shrink-0',
                isActiveProject ? 'text-foreground' : 'text-muted-foreground',
              )}
            />
            <span
              dir="auto"
              className={cn(
                'min-w-0 flex-1 oc-ui-start-align truncate typography-ui-label font-medium',
                isActiveProject ? 'text-foreground' : 'oc-group-label',
              )}
            >
              {group.projectName}
            </span>
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                data-project-add-requirement={group.projectId}
                onClick={onOpenNewRequirement}
                aria-label={`在 ${group.projectName} 中新建需求`}
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground pointer-coarse:size-9"
              >
                <Icon name="add" className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">新建需求</TooltipContent>
          </Tooltip>
        </div>
      ) : null}

      {flattenProjectHeader || !isCollapsed ? (
        <div className={cn('space-y-0.5', !flattenProjectHeader && 'ps-3')}>
          {!flattenProjectHeader ? (
            <button
              type="button"
              data-global-chat-project={group.projectId}
              onClick={onSelectGlobalChat}
              aria-current={isGlobalSelected ? 'page' : undefined}
              className={studioSidebarRow(isGlobalSelected)}
            >
              {conversationIcon}
              <span className="oc-ui-start-align min-w-0 flex-1 truncate">{group.globalChat.label}</span>
            </button>
          ) : null}

          {!flattenProjectHeader ? (
            <>
              <button
                type="button"
                data-new-requirement-trigger={group.projectId}
                onClick={onOpenNewRequirement}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-start typography-ui-label text-muted-foreground hover:bg-interactive-hover/60 hover:text-foreground"
              >
                <Icon name="add-circle" className="size-3.5 shrink-0" />
                <span>+ 新需求</span>
              </button>

              {isDraftOpen ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    onSubmitNewRequirement();
                  }}
                  className="oc-tile space-y-1.5 rounded-lg p-2"
                >
                  <input
                    type="text"
                    autoFocus
                    disabled={creatingRequirement}
                    value={draftInputText}
                    onChange={(event) => onDraftInputChange(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        onCancelNewRequirement();
                      }
                    }}
                    placeholder="一句话描述新需求，回车创建…"
                    className="oc-raised oc-field h-8 w-full rounded-md bg-[var(--surface-background)] px-2 typography-ui-label text-foreground outline-none dark:bg-surface-elevated"
                  />
                  {createRequirementError ? (
                    <p className="typography-meta text-destructive">{createRequirementError}</p>
                  ) : null}
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={creatingRequirement}
                      onClick={onCancelNewRequirement}
                    >
                      取消
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      disabled={creatingRequirement || !draftInputText.trim()}
                    >
                      {creatingRequirement ? '创建中…' : '创建'}
                    </Button>
                  </div>
                </form>
              ) : null}
            </>
          ) : null}

          {flattenProjectHeader && (group.activeRequirements.length > 0 || group.archivedRequirements.length > 0) ? (
            <h2 className="px-2 pb-1 pt-4 typography-meta font-medium text-muted-foreground">
              {t('studio.start.requirements')}
            </h2>
          ) : null}
          {group.activeRequirements.map((req) => (
            <RequirementRowButton
              key={`${req.projectId}:${req.sliceId}`}
              item={req}
              isSelected={
                !suppressSelectionHighlight &&
                activeSliceId === req.sliceId &&
                (activeTargetDirectory === req.worktreeDir || activeTargetDirectory === null)
              }
              onSelect={onSelectRequirement}
            />
          ))}

          {group.archivedRequirements.length > 0 ? (
            <div className="pt-1">
              <button
                type="button"
                data-archived-toggle={group.projectId}
                onClick={onToggleArchived}
                aria-expanded={isArchivedExpanded}
                className="flex min-h-7 w-full items-center gap-2 rounded-md px-2 text-start typography-meta text-muted-foreground hover:bg-interactive-hover/60 hover:text-foreground pointer-coarse:min-h-11"
              >
                <Icon name="archive" className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{t('studio.start.archive')} ({group.archivedRequirements.length})</span>
                <Icon
                  name={isArchivedExpanded ? 'arrow-down-s' : 'arrow-right-s'}
                  className="size-3.5 shrink-0"
                />
              </button>
              {isArchivedExpanded ? (
                <div className="mt-0.5 space-y-0.5 ps-3">
                  {group.archivedRequirements.map((req) => (
                    <RequirementRowButton
                      key={`${req.projectId}:archived:${req.sliceId}`}
                      item={req}
                      isSelected={
                        !suppressSelectionHighlight &&
                        activeSliceId === req.sliceId &&
                        activeTargetDirectory === req.worktreeDir
                      }
                      onSelect={onSelectRequirement}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export const RequirementTreeSidebar: React.FC<RequirementTreeSidebarProps> = ({
  isVisible = true,
  mobileVariant = false,
  hideDirectoryControls = false,
  listControlsSlot = null,
  onSessionSelected,
  onOpenSettings,
  onOpenUpdate,
  showRuntimeButtons = true,
  showUpdateButton = false,
}) => {
  const { t } = useI18n();
  const hostedAppId = extractStudioAppIdFromHostname();
  const hostedNewOpen = useHostedNewViewStore((state) => state.hostedNewOpen);
  const closeHostedNewView = useHostedNewViewStore((state) => state.closeHostedNewView);
  const effectiveHideDirectoryControls =
    hideDirectoryControls || hostedAppId !== null;
  useAppStudioSync({ enabled: isVisible });
  const groups = useProjectRequirementGroups();
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const setSessionSwitcherOpen = useUIStore((state) => state.setSessionSwitcherOpen);

  const activeTargetDirectory = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeChatScopeKind = useAppStudioStore((state) => state.activeChatScopeKind);
  const collapsedProjectIds = useAppStudioStore((state) => state.collapsedProjectIds);
  const archivedExpandedByProject = useAppStudioStore((state) => state.archivedExpandedByProject);
  const newRequirementProjectDir = useAppStudioStore((state) => state.newRequirementProjectDir);
  const creatingRequirement = useAppStudioStore((state) => state.creatingRequirement);
  const createRequirementError = useAppStudioStore((state) => state.createRequirementError);
  const loadProjectRequirements = useAppStudioStore((state) => state.loadProjectRequirements);
  const selectGlobalChat = useAppStudioStore((state) => state.selectGlobalChat);
  const selectRequirement = useAppStudioStore((state) => state.selectRequirement);
  const createRequirementFromMessage = useAppStudioStore(
    (state) => state.createRequirementFromMessage,
  );
  const toggleProjectCollapsed = useAppStudioStore((state) => state.toggleProjectCollapsed);
  const toggleArchivedExpanded = useAppStudioStore((state) => state.toggleArchivedExpanded);
  const setNewRequirementProjectDir = useAppStudioStore(
    (state) => state.setNewRequirementProjectDir,
  );

  const [searchText, setSearchText] = React.useState('');
  const [draftInputText, setDraftInputText] = React.useState('');

  const activeSessions = useGlobalSessionsStore((state) => state.activeSessions);
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);

  const filteredGroups = React.useMemo(() => {
    const matches = filterProjectRequirementTree(groups, searchText);
    if (!hostedAppId || !searchText.trim()) return matches;
    return matches.map((group) => ({
      ...group,
      activeRequirements: [...group.activeRequirements, ...group.archivedRequirements],
      archivedRequirements: [],
    }));
  }, [groups, hostedAppId, searchText]);

  const hostedSessions = React.useMemo(() => {
    if (!hostedAppId) return [];
    const reqSessionIds = new Set<string>();
    const projectDirs = new Set<string>();
    for (const group of groups) {
      if (group.directory) projectDirs.add(normalizeStudioDirectory(group.directory));
      for (const req of [...group.activeRequirements, ...group.archivedRequirements]) {
        if (req.sessionId) reqSessionIds.add(req.sessionId);
      }
    }
    const query = searchText.trim().toLowerCase();
    return activeSessions
      .filter((session) => {
        if (!session.id || reqSessionIds.has(session.id)) return false;
        const record = session as typeof session & { parentID?: string; parentId?: string };
        if (record.parentID || record.parentId) return false;
        const sessionDir = normalizeStudioDirectory(resolveGlobalSessionDirectory(session) ?? '');
        if (projectDirs.size > 0 && sessionDir && !projectDirs.has(sessionDir)) return false;
        if (!query) return true;
        return (session.title || t('sessions.sidebar.session.untitled')).toLowerCase().includes(query);
      })
      .sort((a, b) => (b.time?.updated ?? b.time?.created ?? 0) - (a.time?.updated ?? a.time?.created ?? 0));
  }, [activeSessions, groups, hostedAppId, searchText, t]);

  const handleRefreshAll = React.useCallback(() => {
    for (const group of groups) {
      void loadProjectRequirements(group.directory, { force: true });
    }
  }, [groups, loadProjectRequirements]);

  const headerActions = (
    <div className="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={handleRefreshAll}
            aria-label={t('walkthrough.action.refresh')}
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground pointer-coarse:size-9"
          >
            <Icon name="refresh" className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t('walkthrough.action.refresh')}</TooltipContent>
      </Tooltip>
      {!effectiveHideDirectoryControls ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => sessionEvents.requestDirectoryDialog()}
              aria-label="添加项目"
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground pointer-coarse:size-9"
            >
              <Icon name="folder-add" className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">添加项目</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );

  return (
    <TooltipProvider delay={400} closeDelay={0} timeout={300}>
      <div
        data-requirement-tree-sidebar="true"
        className={cn(
          'relative flex h-full flex-col overflow-x-hidden text-foreground',
          mobileVariant ? '' : 'bg-transparent',
        )}
      >
        {hostedAppId ? <HostedAppSwitcher appId={hostedAppId} /> : null}
        <div className="shrink-0 px-2.5 py-1">
          <div className="flex min-h-8 items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <SessionSearchInput
                value={searchText}
                onSearch={setSearchText}
                placeholder={hostedAppId ? t('studio.start.search') : '搜索项目或需求…'}
                clearLabel={t('sessions.sidebar.header.search.clear')}
                debounceMs={0}
                mobile={mobileVariant}
                quiet
              />
            </div>
            {listControlsSlot ? null : headerActions}
          </div>
          {listControlsSlot
            ? createPortal(<div className="flex items-center gap-1 pe-2.5">{headerActions}</div>, listControlsSlot)
            : null}
        </div>

        <ScrollableOverlay outerClassName="min-h-0 flex-1 py-1" disableHorizontal>
          {filteredGroups.length === 0 && hostedSessions.length === 0 ? (
            <div className="flex flex-col items-center px-3 py-8 text-center text-muted-foreground">
              <p className="typography-ui-label font-medium">
                {groups.length === 0
                  ? effectiveHideDirectoryControls
                    ? t('common.loading')
                    : '尚未添加项目'
                  : t('sessions.sidebar.empty.noMatches.title')}
              </p>
              {groups.length === 0 && !effectiveHideDirectoryControls ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => sessionEvents.requestDirectoryDialog()}
                >
                  <Icon name="folder-add" className="size-4" />
                  添加项目
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-0.5 px-2.5 pb-3">
              {hostedAppId && hostedSessions.length > 0 ? (
                <div className="space-y-0.5" data-hosted-session-list="true">
                  <h2 className="px-2 pb-1 pt-2 typography-meta font-medium text-muted-foreground">
                    {t('header.sessions.title')}
                  </h2>
                  {hostedSessions.map((session) => {
                    const isSelected = !hostedNewOpen && currentSessionId === session.id;
                    const sessionDir =
                      resolveGlobalSessionDirectory(session) ?? filteredGroups[0]?.directory ?? undefined;
                    return (
                      <button
                        key={session.id}
                        type="button"
                        data-hosted-session-item={session.id}
                        onClick={() => {
                          closeHostedNewView();
                          void useSessionUIStore
                            .getState()
                            .setCurrentSession(session.id, sessionDir);
                          if (mobileVariant) setSessionSwitcherOpen(false);
                          onSessionSelected?.(session.id);
                        }}
                        aria-current={isSelected ? 'page' : undefined}
                        className={studioSidebarRow(isSelected)}
                      >
                        {conversationIcon}
                        <span dir="auto" title={session.title} className="oc-ui-start-align min-w-0 flex-1 truncate">
                          {session.title?.trim() || t('sessions.sidebar.session.untitled')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {filteredGroups.map((group) => (
                <ProjectRequirementSection
                  key={group.projectId}
                  group={group}
                  isActiveProject={activeProjectId === group.projectId}
                  flattenProjectHeader={hostedAppId !== null}
                  suppressSelectionHighlight={hostedAppId !== null && hostedNewOpen}
                  isCollapsed={Boolean(collapsedProjectIds[group.projectId])}
                  isArchivedExpanded={Boolean(archivedExpandedByProject[group.projectId])}
                  isDraftOpen={newRequirementProjectDir === group.directory}
                  creatingRequirement={creatingRequirement}
                  createRequirementError={createRequirementError}
                  draftInputText={draftInputText}
                  onDraftInputChange={setDraftInputText}
                  onToggleCollapse={() => toggleProjectCollapsed(group.projectId)}
                  onToggleArchived={() => toggleArchivedExpanded(group.projectId)}
                  onOpenNewRequirement={() => {
                    setDraftInputText('');
                    setNewRequirementProjectDir(group.directory, { projectId: group.projectId });
                  }}
                  onCancelNewRequirement={() => {
                    setDraftInputText('');
                    setNewRequirementProjectDir(null);
                  }}
                  onSubmitNewRequirement={() => {
                    const text = draftInputText.trim();
                    if (!text) return;
                    void createRequirementFromMessage({
                      projectId: group.projectId,
                      projectDirectory: group.directory,
                      firstMessage: text,
                    }).then((created) => {
                      if (created) {
                        setDraftInputText('');
                        if (mobileVariant) setSessionSwitcherOpen(false);
                        if (created.sessionId) onSessionSelected?.(created.sessionId);
                      }
                    });
                  }}
                  onSelectGlobalChat={() => {
                    closeHostedNewView();
                    selectGlobalChat({
                      projectId: group.projectId,
                      projectDirectory: group.directory,
                      sessionId: group.globalChat.sessionId,
                    });
                    if (mobileVariant) setSessionSwitcherOpen(false);
                    if (group.globalChat.sessionId) {
                      onSessionSelected?.(group.globalChat.sessionId);
                    }
                  }}
                  onSelectRequirement={(req) => {
                    closeHostedNewView();
                    selectRequirement(req);
                    if (mobileVariant) setSessionSwitcherOpen(false);
                    if (req.sessionId) onSessionSelected?.(req.sessionId);
                  }}
                  activeTargetDirectory={activeTargetDirectory}
                  activeSliceId={activeSliceId}
                  activeChatScopeKind={activeChatScopeKind}
                />
              ))}
            </div>
          )}
        </ScrollableOverlay>

        {hostedAppId ? <HostedSidebarFooterNav /> : null}

        {!hostedAppId && onOpenSettings && onOpenUpdate ? (
          <SidebarFooter
            onOpenSettings={onOpenSettings}
            onOpenUpdate={onOpenUpdate}
            showRuntimeButtons={showRuntimeButtons}
            showUpdateButton={showUpdateButton}
          />
        ) : null}
      </div>
    </TooltipProvider>
  );
};
