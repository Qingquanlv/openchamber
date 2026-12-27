import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  useStudioAdminPreviewAuth,
  useStudioAppUsers,
  useStudioTestIdentities,
} from '@/hooks/useAppMgmtQueries';
import type { StudioAppUserItem } from '@/lib/app-studio/appMgmtSchemas';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { PreviewAuthData } from '@/stores/appStudioStageHelpers';
import { resolvePreviewWorkspaceKey } from '@/stores/useAppStudioStageStore';
import { diagramRoleId } from '../diagramRoles';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { statusFill, statusText, studioBadge } from '../studioStatus';

type PreviewActor = PreviewAuthData['actors'][number];

const DEFAULT_USERS_PATH = '/api/v1/users/';
const APP_USERS_PAGE_SIZE = 20;

export interface AppUsersViewProps {
  targetDirectory: string;
  sliceId: string | null;
  usersPath?: string;
  onNotFound?: () => void;
  onOpenIdentities?: () => void;
}

function findAdminActor(actors: readonly PreviewActor[]): PreviewActor | null {
  const eligible = actors.filter((actor) => {
    if (!actor.available || !actor.authenticated) return false;
    const roleId = diagramRoleId(actor.role);
    return roleId === 'superuser' || roleId === 'admin';
  });
  return (
    eligible.find((actor) => diagramRoleId(actor.role) === 'superuser') ?? eligible[0] ?? null
  );
}

function formatUserRowKey(user: StudioAppUserItem, index: number): string {
  return user.id ?? user.email ?? user.username ?? `row-${index}`;
}

function formatUserAccount(user: StudioAppUserItem): string {
  return user.email?.trim() || user.username?.trim() || '—';
}

function formatUserName(user: StudioAppUserItem): string {
  return user.full_name?.trim() || user.display_name?.trim() || user.name?.trim() || '—';
}

function formatUserRole(user: StudioAppUserItem): string {
  const direct = user.role?.trim();
  if (direct) return direct;
  if (user.roles && user.roles.length > 0) return user.roles.join(', ');
  return '—';
}

const AppUsersContent: React.FC<AppUsersViewProps> = ({
  targetDirectory,
  sliceId,
  usersPath = DEFAULT_USERS_PATH,
  onNotFound,
  onOpenIdentities,
}) => {
  const { t } = useI18n();
  const [offset, setOffset] = React.useState(0);
  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, targetDirectory);

  const identitiesQuery = useStudioTestIdentities({
    enabled: true,
    targetDirectory,
  });

  const adminActor = React.useMemo(
    () => findAdminActor(identitiesQuery.actors),
    [identitiesQuery.actors],
  );

  const adminAuth = useStudioAdminPreviewAuth({
    enabled: Boolean(adminActor),
    targetDirectory,
    defaultAuth: identitiesQuery.auth,
    adminActorId: adminActor?.actor_id ?? null,
  });

  const usersQuery = useStudioAppUsers({
    enabled: Boolean(adminActor && adminAuth.authorization),
    workspaceKey,
    path: usersPath,
    limit: APP_USERS_PAGE_SIZE,
    offset,
    appAuthorization: adminAuth.authorization ?? undefined,
    onNotFound,
  });

  const handleRefresh = () => {
    if (identitiesQuery.status !== 'loaded') {
      identitiesQuery.refresh();
      return;
    }
    if (!adminActor) {
      identitiesQuery.refresh();
      return;
    }
    if (!adminAuth.authorization) {
      adminAuth.refresh();
      return;
    }
    usersQuery.refresh();
  };

  const page = usersQuery.page;
  const users = usersQuery.users;
  const canPrev = offset > 0;
  const canNext = page
    ? page.has_more !== undefined
      ? page.has_more
      : page.total !== null
        ? offset + users.length < page.total
        : users.length >= page.limit
    : false;
  const startIndex = users.length === 0 ? 0 : offset + 1;
  const endIndex = offset + users.length;
  const pageSummary =
    page && page.total !== null
      ? t('studio.appMgmt.users.pageSummary', {
          start: startIndex,
          end: endIndex,
          total: page.total,
        })
      : t('studio.appMgmt.users.pageSummaryUnknownTotal', {
          start: startIndex,
          end: endIndex,
        });

  const isBusy =
    identitiesQuery.status === 'loading' ||
    adminAuth.status === 'loading' ||
    usersQuery.status === 'loading';

  const isMissingAdmin =
    (identitiesQuery.status === 'loaded' && !adminActor) ||
    (adminActor !== null && adminAuth.status === 'loaded' && !adminAuth.authorization);

  return (
    <div
      data-app-users-view="true"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      <div
        data-app-users-toolbar="true"
        className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted bg-background px-3 py-2"
      >
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <Icon name="group" className="size-4 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap typography-ui-label font-semibold text-foreground">
            {t('studio.appMgmt.nav.users')}
          </span>
          <code
            dir="ltr"
            className="whitespace-nowrap rounded-md bg-muted px-2 py-0.5 font-mono typography-micro text-muted-foreground"
          >
            GET {usersPath}
          </code>
        </div>

        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={t('studio.appMgmt.users.refreshAria')}
          onClick={handleRefresh}
          className="oc-quiet-icon shrink-0"
        >
          <Icon name={isBusy ? 'loader-4' : 'refresh'} className={cn('size-3.5', isBusy && 'animate-spin')} />
        </Button>
      </div>

      {adminActor && adminAuth.authorization ? (
        <div
          data-app-users-admin-banner="true"
          className="oc-tile-inset mx-3 mt-2 flex shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 typography-micro text-muted-foreground"
        >
          <Icon name="shield-user" className="size-3.5 shrink-0" />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {t('studio.appMgmt.users.adminBanner', {
              actor: adminActor.label,
              id: adminActor.actor_id,
            })}
          </span>
        </div>
      ) : null}

      {identitiesQuery.status === 'idle' || identitiesQuery.status === 'loading' ? (
        <div className="flex flex-1 items-center justify-center gap-2 p-6 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : identitiesQuery.status === 'error' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div
            role="alert"
            className={cn('flex max-w-md items-start gap-2 rounded-lg p-3 typography-meta', statusFill.error, statusText.error)}
          >
            <Icon name="error-warning" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{identitiesQuery.error}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={identitiesQuery.refresh}>
            {t('studio.appMgmt.permissions.retry')}
          </Button>
        </div>
      ) : isMissingAdmin ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div
            role="alert"
            data-app-users-blocked="true"
            className={cn('flex max-w-md flex-col items-center gap-2 rounded-xl p-4', statusFill.warning, statusText.warning)}
          >
            <Icon name="shield-keyhole" className="size-5 shrink-0" />
            <p className="typography-ui-label font-semibold">
              {t('studio.appMgmt.users.blockedTitle')}
            </p>
            <p className="typography-meta">
              {t('studio.appMgmt.users.blockedDescription')}
            </p>
          </div>
          {onOpenIdentities ? (
            <Button type="button" size="sm" variant="outline" onClick={onOpenIdentities}>
              {t('studio.appMgmt.users.openIdentities')}
            </Button>
          ) : null}
        </div>
      ) : adminAuth.status === 'error' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div
            role="alert"
            className={cn('flex max-w-md items-start gap-2 rounded-lg p-3 typography-meta', statusFill.error, statusText.error)}
          >
            <Icon name="error-warning" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{adminAuth.error}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={adminAuth.refresh}>
            {t('studio.appMgmt.permissions.retry')}
          </Button>
        </div>
      ) : adminAuth.status === 'loading' || adminAuth.status === 'idle' ? (
        <div className="flex flex-1 items-center justify-center gap-2 p-6 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : usersQuery.notFound ? (
        <div
          role="status"
          data-app-users-not-found="true"
          className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center typography-meta text-muted-foreground"
        >
          <Icon name="search" className="size-5" />
          <p className="max-w-md">{t('studio.appMgmt.users.notFound')}</p>
        </div>
      ) : usersQuery.status === 'error' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div
            role="alert"
            className={cn('flex max-w-md items-start gap-2 rounded-lg p-3 typography-meta', statusFill.error, statusText.error)}
          >
            <Icon name="error-warning" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{usersQuery.error}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={usersQuery.refresh}>
            {t('studio.appMgmt.permissions.retry')}
          </Button>
        </div>
      ) : usersQuery.status === 'loading' && !page ? (
        <div className="flex flex-1 items-center justify-center gap-2 p-6 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-auto p-3">
            {users.length === 0 ? (
              <div className="flex h-full items-center justify-center p-6 typography-meta text-muted-foreground">
                {t('studio.appMgmt.users.empty')}
              </div>
            ) : (
              <div className="min-w-0 overflow-x-auto rounded-xl bg-muted/20">
                <table className="w-full border-collapse text-start text-xs">
                  <thead className="bg-muted/40 typography-micro text-muted-foreground">
                    <tr>
                      <th className="border-b border-e border-edge-muted px-3 py-2 text-start font-medium">
                        {t('studio.appMgmt.users.colId')}
                      </th>
                      <th className="border-b border-e border-edge-muted px-3 py-2 text-start font-medium">
                        {t('studio.appMgmt.users.colAccount')}
                      </th>
                      <th className="border-b border-e border-edge-muted px-3 py-2 text-start font-medium">
                        {t('studio.appMgmt.users.colName')}
                      </th>
                      <th className="border-b border-e border-edge-muted px-3 py-2 text-start font-medium">
                        {t('studio.appMgmt.users.colRole')}
                      </th>
                      <th className="border-b border-e border-edge-muted px-3 py-2 text-start font-medium">
                        {t('studio.appMgmt.users.colStatus')}
                      </th>
                      <th className="border-b border-edge-muted px-3 py-2 text-start font-medium">
                        {t('studio.appMgmt.users.colCreated')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-edge-muted">
                    {users.map((user, index) => {
                      const activeBadge =
                        user.is_active === true
                          ? { tone: 'success' as const, label: t('studio.appMgmt.users.statusActive') }
                          : user.is_active === false
                            ? { tone: 'neutral' as const, label: t('studio.appMgmt.users.statusInactive') }
                            : user.status
                              ? { tone: 'neutral' as const, label: user.status }
                              : null;
                      return (
                        <tr
                          key={formatUserRowKey(user, index)}
                          data-app-user-row={formatUserRowKey(user, index)}
                          className="hover:bg-interactive-hover"
                        >
                          <td dir="ltr" className="border-e border-edge-muted px-3 py-2 font-mono typography-micro text-muted-foreground tabular-nums">
                            {user.id ?? '—'}
                          </td>
                          <td dir="ltr" className="border-e border-edge-muted px-3 py-2 font-mono text-foreground">
                            {formatUserAccount(user)}
                          </td>
                          <td className="border-e border-edge-muted px-3 py-2 text-foreground">
                            {formatUserName(user)}
                          </td>
                          <td className="border-e border-edge-muted px-3 py-2">
                            <div className="flex flex-nowrap items-center gap-1.5">
                              <span dir="ltr" className="font-mono typography-micro text-foreground">
                                {formatUserRole(user)}
                              </span>
                              {user.is_superuser ? (
                                <span
                                  className={cn(
                                    'whitespace-nowrap rounded px-1.5 py-0.5 typography-micro font-medium',
                                    studioBadge('neutral').className,
                                  )}
                                >
                                  {t('studio.appMgmt.users.superuserBadge')}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="border-e border-edge-muted px-3 py-2">
                            <div className="flex flex-nowrap items-center gap-1.5">
                              {activeBadge ? (
                                <span
                                  className={cn(
                                    'whitespace-nowrap rounded px-1.5 py-0.5 typography-micro font-medium',
                                    studioBadge(activeBadge.tone).className,
                                  )}
                                >
                                  {activeBadge.label}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                              {user.is_verified ? (
                                <span
                                  className={cn(
                                    'whitespace-nowrap rounded px-1.5 py-0.5 typography-micro font-medium',
                                    studioBadge('neutral').className,
                                  )}
                                >
                                  {t('studio.appMgmt.users.statusVerified')}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td dir="ltr" className="px-3 py-2 font-mono typography-micro text-muted-foreground tabular-nums">
                            {user.created_at ?? '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-t border-edge-muted bg-muted/10 px-3 py-1.5 typography-micro text-muted-foreground">
            <span className="whitespace-nowrap tabular-nums">{pageSummary}</span>
            <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canPrev || usersQuery.status === 'loading'}
                aria-label={t('studio.appMgmt.users.prevPageAria')}
                onClick={() => setOffset((prev) => Math.max(0, prev - APP_USERS_PAGE_SIZE))}
                className="shrink-0 px-1.5"
              >
                <Icon name="arrow-left-s" className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!canNext || usersQuery.status === 'loading'}
                aria-label={t('studio.appMgmt.users.nextPageAria')}
                onClick={() => setOffset((prev) => prev + APP_USERS_PAGE_SIZE)}
                className="shrink-0 px-1.5"
              >
                <Icon name="arrow-right-s" className="size-3.5" />
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export const AppUsersView: React.FC<AppUsersViewProps> = ({
  targetDirectory,
  sliceId,
  usersPath = DEFAULT_USERS_PATH,
  onNotFound,
  onOpenIdentities,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <AppUsersContent
      key={`${normalizedTargetDirectory}::${sliceId ?? ''}::${usersPath}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
      usersPath={usersPath}
      onNotFound={onNotFound}
      onOpenIdentities={onOpenIdentities}
    />
  );
};
