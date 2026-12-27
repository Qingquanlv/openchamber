import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioAuthorization } from '@/hooks/useAppMgmtQueries';
import type {
  StudioAuthorizationCell,
  StudioAuthorizationMode,
  StudioAuthorizationRouteV1,
} from '@/lib/app-studio/appMgmtSchemas';
import { stripSourceLineSuffix } from '@/lib/app-studio/appStudioUtils';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { PreviewAuthData } from '@/stores/appStudioStageHelpers';
import { resolvePreviewWorkspaceKey, useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { diagramRoleId } from '../diagramRoles';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { studioBadge, type BadgeTone } from '../studioStatus';
import { StudioQueryBody } from './StudioQueryBody';

type PreviewActor = PreviewAuthData['actors'][number];

interface CellMeta {
  tone: BadgeTone;
  key: I18nKey;
}

const ALL_MODULES = '__all__';
const EMPTY_ACTORS: PreviewActor[] = [];
const EMPTY_ROUTES: StudioAuthorizationRouteV1[] = [];

export interface PermissionsMatrixViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

function methodTone(method: string): BadgeTone {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'info';
    case 'POST':
      return 'success';
    case 'PUT':
    case 'PATCH':
      return 'warning';
    case 'DELETE':
      return 'error';
    default:
      return 'neutral';
  }
}

function modeLabelKey(mode: StudioAuthorizationMode): I18nKey {
  switch (mode) {
    case 'public':
      return 'studio.appMgmt.permissions.mode.public';
    case 'authenticated':
      return 'studio.appMgmt.permissions.mode.authenticated';
    case 'permission':
      return 'studio.appMgmt.permissions.mode.permission';
    case 'roles':
      return 'studio.appMgmt.permissions.mode.roles';
    case 'superuser':
      return 'studio.appMgmt.permissions.mode.superuser';
    case 'unknown':
      return 'studio.appMgmt.permissions.mode.unknown';
  }
}

function cellMeta(cell: StudioAuthorizationCell): CellMeta {
  switch (cell) {
    case 'own':
      return { tone: 'info', key: 'studio.appMgmt.permissions.cellOwn' };
    case 'all':
      return { tone: 'success', key: 'studio.appMgmt.permissions.cellAll' };
    case 'deny':
      return { tone: 'error', key: 'studio.appMgmt.permissions.cellDeny' };
    case 'unknown':
      return { tone: 'neutral', key: 'studio.appMgmt.permissions.cellUnknown' };
  }
}

function findPreviewActorForRole(
  roleCode: string,
  actors: readonly PreviewActor[],
): PreviewActor | null {
  const targetRoleId = diagramRoleId(roleCode);
  const available = actors.filter((actor) => actor.available && actor.actor_id.trim().length > 0);
  const exact = available.find(
    (actor) => actor.actor_id === roleCode && diagramRoleId(actor.role) === targetRoleId,
  );
  if (exact) return exact;
  return available.find((actor) => diagramRoleId(actor.role) === targetRoleId) ?? null;
}

function formatCompactSourceLabel(sourceFile: string, line: number): string {
  const segments = sourceFile.split(/[/\\]+/).filter(Boolean);
  const basename = segments[segments.length - 1] ?? sourceFile;
  return line > 0 ? `${basename}:${line}` : basename;
}

function matchesSearch(route: StudioAuthorizationRouteV1, needle: string): boolean {
  if (!needle) return true;
  return (
    `${route.method} ${route.path}`.toLowerCase().includes(needle) ||
    route.module.toLowerCase().includes(needle) ||
    route.source_file.toLowerCase().includes(needle) ||
    (route.permission?.toLowerCase().includes(needle) ?? false) ||
    (route.source_dependency?.toLowerCase().includes(needle) ?? false)
  );
}

const PermissionsMatrixContent: React.FC<PermissionsMatrixViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const { t } = useI18n();
  const [moduleFilter, setModuleFilter] = React.useState(ALL_MODULES);
  const [searchQuery, setSearchQuery] = React.useState('');

  const authQuery = useStudioAuthorization({
    enabled: true,
    targetDirectory,
    sliceId,
  });
  const previewActors = useAppStudioStageStore(
    (state) => state.previewAuthByDir[targetDirectory]?.actors ?? EMPTY_ACTORS,
  );
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);
  const setDiagramRole = useAppStudioStageStore((state) => state.setDiagramRole);
  const setActiveStageTab = useAppStudioStore((state) => state.setActiveStageTab);

  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, targetDirectory);
  const routes = authQuery.data?.routes ?? EMPTY_ROUTES;
  const roles = authQuery.data?.roles ?? [];

  const modules = React.useMemo(() => {
    const names = new Set<string>();
    for (const route of routes) {
      if (route.module.trim()) names.add(route.module.trim());
    }
    return Array.from(names).sort((left, right) => left.localeCompare(right));
  }, [routes]);

  const filteredRoutes = React.useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return routes.filter((route) => {
      if (moduleFilter !== ALL_MODULES && route.module !== moduleFilter) return false;
      return matchesSearch(route, needle);
    });
  }, [moduleFilter, routes, searchQuery]);

  const handleOpenSource = (sourceFile: string) => {
    const cleaned = stripSourceLineSuffix(sourceFile);
    if (!cleaned) return;
    openCodeDrawer({
      mode: 'file',
      filePath: cleaned,
      targetDirectory,
    });
  };

  const handleSwitchRole = (actor: PreviewActor) => {
    const actorId = actor.actor_id.trim();
    if (!actorId) return;
    setDiagramRole(workspaceKey, {
      roleId: diagramRoleId(actor.role),
      pendingPreviewActorId: actorId,
    });
    setActiveStageTab('preview');
  };

  const clearFilters = () => {
    setModuleFilter(ALL_MODULES);
    setSearchQuery('');
  };

  const hasFilters = moduleFilter !== ALL_MODULES || searchQuery.trim().length > 0;
  const isInitialLoading =
    !authQuery.data && (authQuery.status === 'loading' || authQuery.status === 'idle');

  return (
    <div
      data-permissions-matrix-view="true"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      <div
        data-permissions-toolbar="true"
        className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted bg-background px-3 py-2"
      >
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <Icon name="shield-keyhole" className="size-4 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap typography-ui-label font-semibold text-foreground">
            {t('studio.appMgmt.nav.permissions')}
          </span>
          {authQuery.data ? (
            <span className="whitespace-nowrap rounded-md bg-muted px-2 py-0.5 typography-micro text-muted-foreground tabular-nums">
              {t('studio.appMgmt.permissions.routeCount', { count: filteredRoutes.length })}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          {modules.length > 0 ? (
            <Select value={moduleFilter} onValueChange={setModuleFilter}>
              <SelectTrigger
                aria-label={t('studio.appMgmt.permissions.moduleFilterAria')}
                data-permissions-module-select="true"
                className="shrink-0"
              >
                <SelectValue>
                  {moduleFilter === ALL_MODULES
                    ? t('studio.appMgmt.permissions.allModules')
                    : moduleFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_MODULES}>
                  {t('studio.appMgmt.permissions.allModules')}
                </SelectItem>
                {modules.map((mod) => (
                  <SelectItem key={mod} value={mod}>
                    {mod}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <div className="relative flex w-48 shrink-0 items-center">
            <Icon
              name="search"
              className="pointer-events-none absolute inset-s-2 size-3.5 text-muted-foreground"
            />
            <Input
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t('studio.appMgmt.permissions.searchPlaceholder')}
              aria-label={t('studio.appMgmt.permissions.searchAria')}
              data-permissions-search="true"
              className="pe-8 ps-7"
            />
            {searchQuery ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t('studio.appMgmt.permissions.clearSearchAria')}
                onClick={() => setSearchQuery('')}
                className="absolute inset-e-0 text-muted-foreground"
              >
                <Icon name="close" className="size-3.5" />
              </Button>
            ) : null}
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t('studio.appMgmt.permissions.refreshAria')}
            onClick={authQuery.refresh}
            className="oc-quiet-icon shrink-0"
          >
            <Icon
              name={authQuery.status === 'loading' ? 'loader-4' : 'refresh'}
              className={cn('size-3.5', authQuery.status === 'loading' && 'animate-spin')}
            />
          </Button>
        </div>
      </div>

      <StudioQueryBody
        error={authQuery.error}
        hasData={Boolean(authQuery.data)}
        className="flex-col"
      >
        {isInitialLoading ? (
          <div className="flex flex-1 items-center justify-center gap-2 p-6 typography-meta text-muted-foreground">
            <Icon name="loader-4" className="size-4 animate-spin" />
            <span>{t('common.loading')}</span>
          </div>
        ) : routes.length === 0 ? (
          <div
            data-permissions-empty="true"
            className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center typography-meta text-muted-foreground"
          >
            <Icon name="shield-check" className="size-5 text-muted-foreground" />
            <p>{t('studio.appMgmt.permissions.empty')}</p>
          </div>
        ) : filteredRoutes.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center typography-meta text-muted-foreground">
            <p>{t('studio.appMgmt.permissions.noMatches')}</p>
            {hasFilters ? (
              <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
                {t('studio.appMgmt.permissions.clearFilters')}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto p-3">
            <div className="min-w-0 overflow-x-auto rounded-xl bg-muted/20">
              <table className="w-full border-collapse text-start text-xs">
                <thead className="bg-muted/40 typography-micro text-muted-foreground">
                  <tr>
                    <th className="border-b border-e border-edge-muted px-2 py-2 text-start font-medium">
                      {t('studio.appMgmt.permissions.colRoute')}
                    </th>
                    <th className="border-b border-e border-edge-muted px-2 py-2 text-start font-medium">
                      {t('studio.appMgmt.permissions.colMode')}
                    </th>
                    <th className="border-b border-e border-edge-muted px-2 py-2 text-start font-medium">
                      {t('studio.appMgmt.permissions.colSource')}
                    </th>
                    {roles.map((role) => {
                      const matchedActor = findPreviewActorForRole(role.code, previewActors);
                      return (
                        <th
                          key={role.code}
                          className="border-b border-e border-edge-muted px-2 py-2 text-start font-medium last:border-e-0"
                        >
                          {matchedActor ? (
                            <button
                              type="button"
                              data-permission-role-header={role.code}
                              title={t('studio.appMgmt.permissions.switchRoleTitle', {
                                role: role.name,
                              })}
                              onClick={() => handleSwitchRole(matchedActor)}
                              className="inline-flex flex-col items-start gap-0.5 rounded text-start text-foreground transition-colors hover:text-primary"
                            >
                              <span className="inline-flex items-center gap-1 whitespace-nowrap font-semibold">
                                <span>{role.name}</span>
                                <Icon name="external-link" className="size-3 shrink-0 text-muted-foreground" />
                              </span>
                              <span dir="ltr" className="font-mono typography-micro text-muted-foreground">
                                {role.code}
                              </span>
                            </button>
                          ) : (
                            <span
                              data-permission-role-header={role.code}
                              aria-disabled="true"
                              title={t('studio.appMgmt.permissions.noPreviewActor')}
                              className="inline-flex flex-col items-start gap-0.5 text-muted-foreground"
                            >
                              <span className="whitespace-nowrap font-semibold">{role.name}</span>
                              <span dir="ltr" className="font-mono typography-micro">
                                {role.code}
                              </span>
                            </span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-edge-muted">
                  {filteredRoutes.map((route) => {
                    const sourceLabel =
                      route.line > 0 ? `${route.source_file}:${route.line}` : route.source_file;
                    const compactSourceLabel = formatCompactSourceLabel(route.source_file, route.line);
                    const mBadge = studioBadge(methodTone(route.method));
                    return (
                      <tr
                        key={route.route_id}
                        data-permission-route={route.route_id}
                        className="hover:bg-interactive-hover"
                      >
                        <td className="max-w-44 border-e border-edge-muted px-2 py-2 align-top">
                          <div className="flex min-w-0 flex-col gap-1">
                            <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
                              <span
                                dir="ltr"
                                className={cn(
                                  'shrink-0 rounded px-1.5 py-0.5 font-mono typography-micro font-semibold',
                                  mBadge.className,
                                )}
                              >
                                {route.method.toUpperCase()}
                              </span>
                              <code dir="ltr" title={route.path} className="min-w-0 truncate font-mono text-foreground">
                                {route.path}
                              </code>
                            </div>
                            {route.module ? (
                              <span className="truncate typography-micro text-muted-foreground">
                                {route.module}
                              </span>
                            ) : null}
                          </div>
                        </td>

                        <td className="max-w-32 border-e border-edge-muted px-2 py-2 align-top">
                          <div className="flex min-w-0 flex-col items-start gap-1">
                            <span className="whitespace-nowrap rounded bg-muted px-1.5 py-0.5 typography-micro font-medium text-foreground">
                              {t(modeLabelKey(route.mode))}
                            </span>
                            {route.permission ? (
                              <code dir="ltr" className="max-w-full font-mono typography-micro text-muted-foreground [overflow-wrap:anywhere]">
                                {route.permission}
                              </code>
                            ) : null}
                            {route.all_records ? (
                              <span className="typography-micro text-muted-foreground">
                                {t('studio.appMgmt.permissions.allRecords')}
                              </span>
                            ) : null}
                            {route.source_dependency ? (
                              <code dir="ltr" className="max-w-full font-mono typography-micro text-muted-foreground [overflow-wrap:anywhere]">
                                {route.source_dependency}
                              </code>
                            ) : null}
                          </div>
                        </td>

                        <td className="border-e border-edge-muted px-2 py-2 align-top">
                          <button
                            type="button"
                            dir="ltr"
                            data-permission-source={sourceLabel}
                            title={t('studio.appMgmt.permissions.openSourceTitle', {
                              source: sourceLabel,
                            })}
                            onClick={() => handleOpenSource(route.source_file)}
                            className="inline-flex max-w-28 items-center gap-1 rounded font-mono typography-micro text-muted-foreground transition-colors hover:text-foreground hover:underline"
                          >
                            <Icon name="file-code" className="size-3 shrink-0" />
                            <span className="truncate">{compactSourceLabel}</span>
                          </button>
                        </td>

                        {roles.map((role) => {
                          const cell = route.cells[role.code] ?? 'unknown';
                          const meta = cellMeta(cell);
                          const badge = studioBadge(meta.tone);
                          return (
                            <td
                              key={role.code}
                              data-permission-cell={`${route.route_id}:${role.code}`}
                              className="border-e border-edge-muted px-2 py-2 align-top last:border-e-0"
                            >
                              <span
                                className={cn(
                                  'inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 typography-micro font-medium',
                                  badge.className,
                                )}
                              >
                                {t(meta.key)}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </StudioQueryBody>
    </div>
  );
};

export const PermissionsMatrixView: React.FC<PermissionsMatrixViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <PermissionsMatrixContent
      key={`${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
