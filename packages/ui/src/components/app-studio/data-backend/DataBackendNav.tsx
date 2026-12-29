import { HostedDesktop } from '../host/HostedDesktop';
import React from 'react';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { ScrollShadow, ScrollShadowBands } from '@/components/ui/ScrollShadow';
import { scrollTabsWithWheel } from '@/components/ui/tab-strip-wheel';
import { useActiveStageTabRef } from '@/hooks/useAppStudioWorkspaceHooks';
import type { StudioDatabaseStatusV1 } from '@/lib/app-studio/appMgmtSchemas';
import { formatDbEngineLabel, resolveDbStatusTone } from '@/lib/app-studio/urlSanitizer';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { studioBadge } from '../studioStatus';
import { CompactSearchInput } from './CompactSearchInput';
import type { DataBackendSectionId } from './dataBackendTypes';

export interface DataBackendNavTableEntry {
  table_name: string;
  model_name?: string | null;
  columns: ReadonlyArray<{ name: string }>;
}

export interface DataBackendNavItemDef {
  id: DataBackendSectionId;
  label: string;
  icon: IconName;
  count?: number;
}

export type DataBackendNavGroupId =
  | 'usersAccess'
  | 'data'
  | 'apis'
  | 'testing'
  | 'runtime'
  | 'settings';

export interface DataBackendNavGroupDef {
  id: DataBackendNavGroupId;
  label: string;
  items: DataBackendNavItemDef[];
}

interface MatchedTableEntry {
  tableName: string;
  matchedColumns: string[];
}

interface DataBackendNavProps {
  vertical: boolean;
  paneWidth: number;
  label: string;
  overviewItem: DataBackendNavItemDef;
  groups: readonly DataBackendNavGroupDef[];
  activeId: DataBackendSectionId;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  tables: readonly DataBackendNavTableEntry[];
  tablesExpanded: boolean;
  onToggleTablesExpanded: () => void;
  selectedTable: string | null;
  dbStatus: StudioDatabaseStatusV1 | null;
  onSelect: (id: DataBackendSectionId) => void;
  onSelectTable: (tableName: string) => void;
}

export const DataBackendNav: React.FC<DataBackendNavProps> = ({
  vertical,
  paneWidth,
  label,
  overviewItem,
  groups,
  activeId,
  searchQuery,
  onSearchChange,
  tables,
  tablesExpanded,
  onToggleTablesExpanded,
  selectedTable,
  dbStatus,
  onSelect,
  onSelectTable,
}) => {
  const { t, locale } = useI18n();
  const desktop = React.useContext(HostedDesktop);
  const sessionId = useSessionUIStore(state => state.currentSessionId);
  const [expandedFor, setExpandedFor] = React.useState<string | null>();
  const expanded = desktop && !vertical && expandedFor === sessionId;
  const toggle = React.useRef<HTMLButtonElement>(null);
  const title = t(expanded ? 'studio.desktop.hideTabs' : 'studio.desktop.showTabs');
  if (expandedFor !== undefined && expandedFor !== sessionId) setExpandedFor(undefined);
  const collapse = (target?: HTMLElement | null) => {
    setExpandedFor(undefined);
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  const totalCount =
    1 + groups.reduce((acc, group) => acc + group.items.length, 0);
  const activeTabRef = useActiveStageTabRef(activeId, paneWidth, locale, totalCount);
  const orientation = vertical ? 'vertical' : 'horizontal';
  const needle = searchQuery.trim().toLowerCase();
  const isSearching = needle.length > 0;

  const matchingTables = React.useMemo<MatchedTableEntry[]>(() => {
    if (!isSearching) {
      return tables.map((table) => ({
        tableName: table.table_name,
        matchedColumns: [],
      }));
    }
    const matches: MatchedTableEntry[] = [];
    for (const table of tables) {
      const tableMatch =
        table.table_name.toLowerCase().includes(needle) ||
        (table.model_name?.toLowerCase().includes(needle) ?? false);
      const matchedColumns = table.columns
        .filter((col) => col.name.toLowerCase().includes(needle))
        .map((col) => col.name);
      if (tableMatch || matchedColumns.length > 0) {
        matches.push({
          tableName: table.table_name,
          matchedColumns,
        });
      }
    }
    return matches;
  }, [isSearching, needle, tables]);

  const filteredOverview =
    !isSearching || overviewItem.label.toLowerCase().includes(needle);

  const filteredGroups = React.useMemo(() => {
    if (!isSearching) return groups;
    return groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => {
          if (item.label.toLowerCase().includes(needle)) return true;
          if (item.id === 'database' && matchingTables.length > 0) return true;
          return false;
        }),
      }))
      .filter((group) => group.items.length > 0);
  }, [groups, isSearching, matchingTables.length, needle]);

  const showTableTree = isSearching ? matchingTables.length > 0 : tablesExpanded;
  const hasAnyMatches = filteredOverview || filteredGroups.length > 0;
  const dbEngineLabel = dbStatus ? formatDbEngineLabel(dbStatus.engine, t) : null;
  const dbBadge = dbStatus ? studioBadge(resolveDbStatusTone(dbStatus)) : null;

  const renderNavItem = (item: DataBackendNavItemDef) => {
    const active = item.id === activeId;
    const isDatabase = item.id === 'database';
    return (
      <div key={item.id} className={cn('flex flex-col', !vertical && 'shrink-0')}>
        <div className="flex min-w-0 items-center gap-0.5">
          <button
            ref={active ? activeTabRef : undefined}
            type="button"
            role="tab"
            aria-selected={active}
            title={item.label}
            data-data-backend-nav-item={item.id}
            onClick={(event) => {
              if (expanded) collapse(event.currentTarget);
              onSelect(item.id);
            }}
            className={cn(
              'flex min-w-0 shrink-0 items-center whitespace-nowrap rounded-lg text-start transition-colors focus-visible:bg-interactive-hover',
              vertical
                ? 'h-8 flex-1 gap-2 px-2.5 typography-ui-label'
                : 'h-7 gap-1.5 px-2 typography-meta',
              active
                ? 'bg-interactive-selection font-medium text-foreground'
                : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
            )}
          >
            <Icon name={item.icon} className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {isDatabase && dbStatus && dbEngineLabel && dbBadge ? (
              <span
                data-data-backend-db-engine={dbStatus.engine}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 typography-micro font-medium',
                  dbBadge.className,
                )}
              >
                <span className={cn('size-1.5 shrink-0 rounded-full', dbBadge.dotClassName)} />
                <span>{dbEngineLabel}</span>
              </span>
            ) : null}
            {item.count !== undefined ? (
              <span
                data-data-backend-nav-count={item.id}
                className="shrink-0 typography-micro text-muted-foreground tabular-nums"
              >
                {item.count}
              </span>
            ) : null}
          </button>

          {vertical && isDatabase && tables.length > 0 && !isSearching ? (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-expanded={tablesExpanded}
              aria-label={
                tablesExpanded
                  ? t('studio.appMgmt.nav.collapseTablesAria')
                  : t('studio.appMgmt.nav.expandTablesAria')
              }
              onClick={onToggleTablesExpanded}
              className="oc-quiet-icon shrink-0"
            >
              <Icon
                name={tablesExpanded ? 'arrow-down-s' : 'arrow-right-s'}
                className="size-3.5"
              />
            </Button>
          ) : null}
        </div>

        {vertical && isDatabase && showTableTree && matchingTables.length > 0 ? (
          <div
            data-data-backend-table-tree="true"
            className="ms-4 mt-0.5 flex flex-col gap-0.5 border-s border-edge-muted ps-2"
          >
            {matchingTables.map((entry) => {
              const tableActive = activeId === 'database' && selectedTable === entry.tableName;
              return (
                <button
                  key={entry.tableName}
                  type="button"
                  data-data-backend-table-item={entry.tableName}
                  onClick={() => onSelectTable(entry.tableName)}
                  className={cn(
                    'flex min-w-0 flex-col gap-0.5 rounded-md px-2 py-1 text-start transition-colors',
                    tableActive
                      ? 'bg-interactive-selection text-foreground'
                      : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                  )}
                >
                  <code dir="ltr" className="truncate font-mono typography-micro">
                    {entry.tableName}
                  </code>
                  {entry.matchedColumns.length > 0 ? (
                    <code
                      dir="ltr"
                      className="truncate font-mono typography-micro text-muted-foreground"
                    >
                      {entry.matchedColumns.slice(0, 3).join(', ')}
                    </code>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div
      onKeyDown={event => {
        if (!expanded || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
        if (!(event.target instanceof Element) || !event.target.closest('[data-data-backend-nav], .ds-nav-toggle')) return;
        event.preventDefault();
        collapse(activeTabRef.current);
        toggle.current?.focus({ preventScroll: true });
      }}
      className={cn(
        'relative flex shrink-0 flex-col',
        vertical ? 'min-h-0 w-60 border-e border-edge-muted' : 'min-w-0 border-b border-edge-muted',
      )}
    >
      <div className={cn('shrink-0', vertical ? 'px-2 pt-2 pb-1' : 'px-2 pt-1.5 pb-1')}>
        <CompactSearchInput
          value={searchQuery}
          onChange={onSearchChange}
          placeholder={t('studio.appMgmt.nav.searchPlaceholder')}
          aria-label={t('studio.appMgmt.nav.searchAria')}
          clearAriaLabel={t('studio.appMgmt.nav.clearSearchAria')}
          data-data-backend-nav-search="true"
          iconClassName="inset-s-2.5"
          leadingPaddingClassName="ps-8"
        />
      </div>

      {desktop && !vertical && hasAnyMatches && (
        <Button ref={toggle} size="sm" variant="ghost" className="ds-nav-toggle" title={title}
          aria-label={title} aria-expanded={expanded}
          onClick={() => expanded ? collapse(activeTabRef.current) : setExpandedFor(sessionId)}>
          <Icon name="menu-2" />
          <span>{t(expanded ? 'studio.desktop.less' : 'studio.desktop.tabs')}</span>
        </Button>
      )}
      <div className={cn('relative', vertical ? 'min-h-0 flex-1' : 'min-w-0')}>
        <ScrollShadow
          as="nav"
          role="tablist"
          aria-label={label}
          aria-orientation={orientation}
          data-data-backend-nav="true"
          data-ds-expanded={expanded || undefined}
          orientation={orientation}
          surface="var(--background)"
          onWheel={vertical ? undefined : scrollTabsWithWheel}
          className={cn(
            'scrollbar-none flex',
            vertical
              ? 'h-full flex-col gap-0.5 overflow-y-auto px-2 pb-2 pt-1'
              : 'items-center gap-1 overflow-x-auto px-2 pb-1.5 pt-0.5',
          )}
        >
          {!hasAnyMatches ? (
            <p className="px-2 py-3 typography-micro text-muted-foreground">
              {t('studio.appMgmt.nav.noMatches')}
            </p>
          ) : null}

          {filteredOverview ? renderNavItem(overviewItem) : null}

          {filteredGroups.map((group) => (
            <div
              key={group.id}
              data-data-backend-nav-group={group.id}
              className={cn(
                vertical ? 'mt-3 flex flex-col gap-0.5' : 'flex shrink-0 items-center gap-0.5',
              )}
            >
              {vertical ? (
                <div className="px-2.5 pb-0.5 typography-micro text-muted-foreground">
                  {group.label}
                </div>
              ) : null}
              {group.items.map((item) => renderNavItem(item))}
            </div>
          ))}
        </ScrollShadow>
        <ScrollShadowBands orientation={orientation} surface="var(--background)" size={16} />
      </div>

      {!vertical && isSearching && matchingTables.length > 0 ? (
        <div
          data-data-backend-table-tree="true"
          className="scrollbar-none flex shrink-0 flex-nowrap items-center gap-1 overflow-x-auto border-t border-edge-muted px-2 py-1"
        >
          {matchingTables.map((entry) => {
            const tableActive = activeId === 'database' && selectedTable === entry.tableName;
            return (
              <button
                key={entry.tableName}
                type="button"
                data-data-backend-table-item={entry.tableName}
                onClick={() => onSelectTable(entry.tableName)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-start transition-colors',
                  tableActive
                    ? 'bg-interactive-selection text-foreground'
                    : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                )}
              >
                <Icon name="database-2" className="size-3 shrink-0" />
                <code dir="ltr" className="font-mono typography-micro">
                  {entry.tableName}
                </code>
                {entry.matchedColumns.length > 0 ? (
                  <code
                    dir="ltr"
                    className="font-mono typography-micro text-muted-foreground"
                  >
                    {entry.matchedColumns.slice(0, 2).join(', ')}
                  </code>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};
