import { useI18n } from '@/lib/i18n';
import React from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icon/Icon';
import {
  HostedAppSwitcher,
  HostedSidebarFooterNav,
} from '@/components/app-studio/portal/HostedAppSwitcher';
import { useHostedNewViewStore } from '@/components/app-studio/portal/hostedNewViewState';
import { SidebarFooter } from '@/components/session/sidebar/shell/SidebarFooter';
import { Button } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useAppStudioSync, useProjectRequirementGroups } from '@/hooks/useAppStudioSync';
import { trackKindSchema, type TrackKind } from '@/lib/app-studio/apiSchemas';
import type { RequirementStatus } from '@/lib/app-studio/apiClient';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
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

interface StatusMetaItem {
  dotClass: string;
  badge: string;
  title: string;
}

const STATUS_META = {
  clarifying: {
    dotClass: 'bg-[var(--status-info)]',
    badge: '澄清',
    title: '需求澄清中',
  },
  building: {
    dotClass: 'bg-[var(--status-info)]',
    badge: '构建',
    title: '自动构建中',
  },
  preview_ready: {
    dotClass: 'bg-[var(--status-success)]',
    badge: '就绪',
    title: '预览已就绪',
  },
  needs_attention: {
    dotClass: 'bg-[var(--status-warning)]',
    badge: '待处理',
    title: '需要关注或修复',
  },
  finalized: {
    dotClass: 'bg-muted-foreground/50',
    badge: '已归档',
    title: '已完成验收并归档',
  },
} satisfies Record<RequirementStatus, StatusMetaItem>;

function RequirementRowButton({
  item,
  isSelected,
  onSelect,
}: {
  item: RequirementRowNode;
  isSelected: boolean;
  onSelect: (req: RequirementRowNode) => void;
}): React.ReactElement {
  const { t } = useI18n();
  const meta = STATUS_META[item.status];
  const merging = item.status === 'finalized' && !item.archived;
  const dirty = item.previewDirty && !item.archived;
  const badge = dirty ? '待重验' : merging ? t('studio.quality.merge') : meta.badge;
  return (
    <button
      type="button"
      data-requirement-slice-id={item.sliceId}
      data-requirement-status={item.status}
      title={item.title}
      aria-current={isSelected || undefined}
      onClick={() => onSelect(item)}
      className={cn(
        'group flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-start typography-ui-label transition-colors',
        isSelected
          ? 'bg-interactive-selection text-interactive-selection-foreground font-medium'
          : item.archived
            ? 'text-muted-foreground hover:bg-interactive-hover/70 hover:text-foreground'
            : 'text-foreground/85 hover:bg-interactive-hover hover:text-foreground',
      )}
    >
      <span
        className={cn(
          'flex size-4 shrink-0 items-center justify-center',
          isSelected ? 'text-interactive-selection-foreground' : 'text-muted-foreground',
        )}
      >
        <Icon name={item.archived ? 'check' : 'chat-3'} className="size-4" />
      </span>
      <span dir="auto" className="min-w-0 flex-1 truncate leading-none">
        {item.title}
      </span>
      <span
        title={dirty || merging ? badge : meta.title}
        className={cn(
          'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 typography-micro font-medium',
          isSelected
            ? 'bg-background/25 text-interactive-selection-foreground'
            : 'bg-muted/60 text-muted-foreground',
        )}
      >
        {!item.archived ? (
          <span
            className={cn(
              'size-1.5 shrink-0 rounded-full',
              dirty ? 'bg-[var(--status-warning)]' : meta.dotClass,
            )}
          />
        ) : null}
        <span>{badge}</span>
      </span>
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
  onSubmitNewRequirement: (track?: TrackKind) => void;
  onSelectGlobalChat: () => void;
  onSelectRequirement: (req: RequirementRowNode) => void;
  activeTargetDirectory: string | null;
  activeSliceId: string | null;
  activeChatScopeKind: 'global-chat' | 'requirement' | null;
}): React.ReactElement {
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
                'min-w-0 flex-1 truncate text-xs font-medium',
                isActiveProject ? 'text-foreground' : 'text-foreground/90',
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
                className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
              >
                <Icon name="add" className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">新建需求</TooltipContent>
          </Tooltip>
        </div>
      ) : null}

      {flattenProjectHeader || !isCollapsed ? (
        <div className={cn('space-y-1', !flattenProjectHeader && 'ps-3')}>
          {!flattenProjectHeader ? (
            <button
              type="button"
              data-global-chat-project={group.projectId}
              onClick={onSelectGlobalChat}
              className={cn(
                'flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-start typography-ui-label transition-colors',
                isGlobalSelected
                  ? 'bg-interactive-selection text-interactive-selection-foreground font-medium'
                  : 'text-foreground/85 hover:bg-interactive-hover hover:text-foreground',
              )}
            >
              <span
                className={cn(
                  'flex size-4 shrink-0 items-center justify-center',
                  isGlobalSelected ? 'text-interactive-selection-foreground' : 'text-muted-foreground',
                )}
              >
                <Icon name="chat-3" className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate leading-none">{group.globalChat.label}</span>
            </button>
          ) : null}

          {!flattenProjectHeader ? (
            <>
              <button
                type="button"
                data-new-requirement-trigger={group.projectId}
                onClick={onOpenNewRequirement}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-start text-xs text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground"
              >
                <Icon name="add-circle" className="size-3.5 shrink-0" />
                <span>+ 新需求</span>
              </button>

              {isDraftOpen ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    const track = event.currentTarget.querySelector<HTMLSelectElement>('select[name="track"]')?.value;
                    onSubmitNewRequirement(track ? trackKindSchema.parse(track) : undefined);
                  }}
                  className="space-y-1.5 rounded-md border border-border bg-muted/30 p-2"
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
                    className="w-full rounded border border-border/70 bg-background px-2 py-1 text-xs text-foreground outline-none focus:border-ring"
                  />
                  {createRequirementError ? (
                    <p className="typography-micro text-[var(--status-error-text)]">{createRequirementError}</p>
                  ) : null}
                  <div className="flex items-center justify-end gap-1.5">
                    <select
                      name="track"
                      aria-label="需求类型"
                      disabled={creatingRequirement}
                      className="me-auto min-w-0 rounded border border-border/70 bg-background py-1 text-xs"
                    >
                      <option value="">AI 判断</option>
                      <option value="feature">新功能</option>
                      <option value="bugfix">修复故障</option>
                      <option value="refactor">重构</option>
                    </select>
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
            <div className="mt-1.5 border-t border-edge-muted pt-1.5">
              <button
                type="button"
                data-archived-toggle={group.projectId}
                onClick={onToggleArchived}
                aria-expanded={isArchivedExpanded}
                className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1 text-start typography-micro text-muted-foreground transition-colors hover:bg-interactive-hover/60 hover:text-foreground"
              >
                <Icon
                  name={isArchivedExpanded ? 'arrow-down-s' : 'arrow-right-s'}
                  className="size-3.5 shrink-0"
                />
                <Icon name="archive" className="size-3.5 shrink-0" />
                <span>已完成归档 ({group.archivedRequirements.length})</span>
              </button>
              {isArchivedExpanded ? (
                <div className="mt-1 space-y-1">
                  {group.archivedRequirements.map((req) => (
                    <RequirementRowButton
                      key={`${req.projectId}:archived:${req.sliceId}`}
                      item={req}
                      isSelected={
                        activeSliceId === req.sliceId && activeTargetDirectory === req.worktreeDir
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
  const { studioAppId: hostedAppId, allowDirectoryControls } = useHostCapabilities();
  const hostedNewOpen = useHostedNewViewStore((state) => state.hostedNewOpen);
  const closeHostedNewView = useHostedNewViewStore((state) => state.closeHostedNewView);
  const effectiveHideDirectoryControls =
    hideDirectoryControls || !allowDirectoryControls;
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

  const filteredGroups = React.useMemo(
    () => filterProjectRequirementTree(groups, searchText),
    [groups, searchText],
  );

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
        return (session.title || 'Untitled Session').toLowerCase().includes(query);
      })
      .sort((a, b) => (b.time?.updated ?? b.time?.created ?? 0) - (a.time?.updated ?? a.time?.created ?? 0));
  }, [activeSessions, groups, hostedAppId, searchText]);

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
            aria-label="刷新需求树"
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
          >
            <Icon name="refresh" className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">刷新需求树</TooltipContent>
      </Tooltip>
      {!effectiveHideDirectoryControls ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => sessionEvents.requestDirectoryDialog()}
              aria-label="添加项目"
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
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
        {hostedAppId ? (
          <>
            <HostedAppSwitcher appId={hostedAppId} />
            <div className="mx-2.5 my-1 h-px shrink-0 bg-border/50" />
          </>
        ) : null}
        <div className="shrink-0 px-2.5 py-1.5">
          <div className="flex items-center gap-1.5">
            <div className="oc-recessed flex h-8 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 transition-colors focus-within:bg-background/85 focus-within:ring-1 focus-within:ring-ring/40">
              <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
                <Icon name="search" className="size-4" />
              </span>
              <input
                type="text"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder={hostedAppId ? '搜索需求…' : '搜索项目或需求…'}
                className="min-w-0 flex-1 bg-transparent typography-ui-label leading-none text-foreground outline-none placeholder:text-muted-foreground"
              />
              {searchText ? (
                <button
                  type="button"
                  onClick={() => setSearchText('')}
                  aria-label="清空搜索"
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  <Icon name="close" className="size-3.5" />
                </button>
              ) : null}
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
              <p className="text-xs font-medium">
                {groups.length === 0
                  ? effectiveHideDirectoryControls
                    ? '正在加载工作区…'
                    : '尚未添加项目'
                  : '未找到匹配的会话'}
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
            <div className="space-y-1 px-2.5 pb-3">
              {hostedAppId && hostedSessions.length > 0 ? (
                <div className="space-y-1" data-hosted-session-list="true">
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
                        className={cn(
                          'flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-start typography-ui-label transition-colors',
                          isSelected
                            ? 'bg-interactive-selection text-interactive-selection-foreground font-medium'
                            : 'text-foreground/85 hover:bg-interactive-hover hover:text-foreground',
                        )}
                      >
                        <span
                          className={cn(
                            'flex size-4 shrink-0 items-center justify-center',
                            isSelected ? 'text-interactive-selection-foreground' : 'text-muted-foreground',
                          )}
                        >
                          <Icon name="chat-3" className="size-4" />
                        </span>
                        <span dir="auto" className="min-w-0 flex-1 truncate leading-none">
                          {session.title?.trim() || 'Untitled Session'}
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
                  onSubmitNewRequirement={(track) => {
                    const text = draftInputText.trim();
                    if (!text) return;
                    void createRequirementFromMessage({
                      projectId: group.projectId,
                      projectDirectory: group.directory,
                      firstMessage: text,
                      track,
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

        {hostedAppId ? <HostedSidebarFooterNav appId={hostedAppId} /> : null}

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
