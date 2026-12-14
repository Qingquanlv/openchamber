import React from 'react';
import { Icon } from '@/components/icon/Icon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useActiveProjectLayoutMode, useAppStudioSync, useProjectRequirementGroups } from '@/hooks/useAppStudioSync';
import { cn } from '@/lib/utils';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useUIStore } from '@/stores/useUIStore';

export const AppStudioModeToggle: React.FC<{ className?: string }> = ({ className }) => {
  useAppStudioSync();
  const { activeProject, layoutMode, isAppStudioMode } = useActiveProjectLayoutMode();
  const toggleProjectLayoutMode = useAppStudioStore((state) => state.toggleProjectLayoutMode);

  if (!activeProject) {
    return null;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-app-studio-mode-toggle="true"
          data-workspace-layout-mode={layoutMode}
          aria-pressed={isAppStudioMode}
          aria-label={
            isAppStudioMode
              ? '当前为 App Studio 模式，点击切换为标准研发'
              : '当前为标准研发模式，点击切换为 App Studio'
          }
          onClick={() => toggleProjectLayoutMode(activeProject.id)}
          className={cn(
            'app-region-no-drag inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[0.6875rem] font-medium whitespace-nowrap transition-colors',
            isAppStudioMode
              ? 'border-primary/40 bg-primary/10 text-foreground hover:bg-primary/15'
              : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground',
            className,
          )}
        >
          <span className={cn(isAppStudioMode ? 'font-semibold text-primary' : 'text-muted-foreground')}>
            App Studio
          </span>
          <Icon name="arrow-left-right" className="size-3 shrink-0 text-muted-foreground" />
          <span className={cn(!isAppStudioMode ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
            标准研发
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {isAppStudioMode ? '切换为标准研发模式' : '切换为 App Studio 模式'}
      </TooltipContent>
    </Tooltip>
  );
};

export const AppStudioRequirementSwitcher: React.FC<{ className?: string }> = ({ className }) => {
  const { activeProject, isAppStudioMode } = useActiveProjectLayoutMode();
  const groups = useProjectRequirementGroups();
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeRequirementTitle = useAppStudioStore((state) => state.activeRequirementTitle);
  const activeChatScopeKind = useAppStudioStore((state) => state.activeChatScopeKind);
  const selectGlobalChat = useAppStudioStore((state) => state.selectGlobalChat);
  const selectRequirement = useAppStudioStore((state) => state.selectRequirement);
  const setNewRequirementProjectDir = useAppStudioStore(
    (state) => state.setNewRequirementProjectDir,
  );
  const setSidebarOpen = useUIStore((state) => state.setSidebarOpen);

  const [open, setOpen] = React.useState(false);

  if (!isAppStudioMode || !activeProject) {
    return null;
  }

  const activeGroup =
    groups.find((group) => group.projectId === activeProject.id) ?? groups[0] ?? null;
  const projectLabel = activeGroup?.projectName || activeProject.label || '项目';
  const requirementLabel =
    activeChatScopeKind === 'requirement' && (activeRequirementTitle || activeSliceId)
      ? activeRequirementTitle || activeSliceId || '需求'
      : '全局对话（快速微调）';

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-app-studio-header-switcher="true"
          className={cn(
            'app-region-no-drag inline-flex h-7 max-w-[18rem] min-w-0 shrink items-center gap-1 rounded-md border border-border/70 bg-background/70 px-2 text-xs text-foreground hover:bg-interactive-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            className,
          )}
        >
          <span className="truncate font-medium">{projectLabel}</span>
          <span className="shrink-0 text-muted-foreground">▸</span>
          <span className="truncate text-muted-foreground">{requirementLabel}</span>
          <Icon name="arrow-down-s" className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[65vh] w-72 overflow-y-auto p-1">
        {groups.length === 0 ? (
          <div className="px-2 py-3 text-center text-xs text-muted-foreground">暂无项目</div>
        ) : (
          groups.map((group, index) => (
            <React.Fragment key={group.projectId}>
              {index > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuLabel className="flex items-center gap-1.5 px-2 py-1 text-[0.6875rem] font-semibold text-muted-foreground">
                <Icon name="folder-open" className="size-3 shrink-0" />
                <span className="truncate">{group.projectName}</span>
              </DropdownMenuLabel>
              <DropdownMenuItem
                onClick={() => {
                  selectGlobalChat({
                    projectId: group.projectId,
                    projectDirectory: group.directory,
                    sessionId: group.globalChat.sessionId,
                  });
                  setOpen(false);
                }}
                className="flex items-center gap-2 text-xs"
              >
                <Icon name="chat-3" className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{group.globalChat.label}</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  setSidebarOpen(true);
                  setNewRequirementProjectDir(group.directory, { projectId: group.projectId });
                }}
                className="flex items-center gap-2 text-xs text-muted-foreground"
              >
                <Icon name="add-circle" className="size-3.5 shrink-0" />
                <span>+ 新需求</span>
              </DropdownMenuItem>
              {group.activeRequirements.map((req) => (
                <DropdownMenuItem
                  key={`${group.projectId}:${req.sliceId}`}
                  onClick={() => {
                    selectRequirement(req);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex items-center gap-2 text-xs',
                    activeSliceId === req.sliceId && 'bg-interactive-selection font-medium',
                  )}
                >
                  <Icon name="route" className="size-3.5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate">{req.title}</span>
                </DropdownMenuItem>
              ))}
              {group.archivedRequirements.length > 0 ? (
                <DropdownMenuLabel className="px-2 py-0.5 text-[0.625rem] text-muted-foreground">
                  已完成归档 ({group.archivedRequirements.length})
                </DropdownMenuLabel>
              ) : null}
              {group.archivedRequirements.map((req) => (
                <DropdownMenuItem
                  key={`${group.projectId}:arch:${req.sliceId}`}
                  onClick={() => {
                    selectRequirement(req);
                    setOpen(false);
                  }}
                  className="flex items-center gap-2 text-xs text-muted-foreground"
                >
                  <Icon name="check" className="size-3 shrink-0 text-emerald-500" />
                  <span className="min-w-0 flex-1 truncate">{req.title}</span>
                </DropdownMenuItem>
              ))}
            </React.Fragment>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
