import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  useStudioOverviewSummary,
  useStudioTestIdentities,
} from '@/hooks/useAppMgmtQueries';
import { formatDbEngineLabel } from '@/lib/app-studio/urlSanitizer';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioDiagnosticsStore } from '@/stores/useAppStudioDiagnosticsStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { statusFill, statusText, studioBadge, type BadgeTone } from '../studioStatus';
import type { DataBackendSectionId } from './dataBackendTypes';

export interface AppOverviewViewProps {
  targetDirectory: string;
  sliceId: string | null;
  onNavigate: (section: DataBackendSectionId) => void;
}

const AppOverviewContent: React.FC<AppOverviewViewProps> = ({
  targetDirectory,
  sliceId,
  onNavigate,
}) => {
  const { t } = useI18n();
  const studioHealthStatus = useAppStudioDiagnosticsStore((state) => state.studioHealthStatus);
  const summary = useStudioOverviewSummary({
    enabled: true,
    targetDirectory,
    sliceId,
  });
  const identitiesQuery = useStudioTestIdentities({
    enabled: true,
    targetDirectory,
  });

  const handleRefresh = () => {
    summary.refreshAll();
    identitiesQuery.refresh();
  };

  const { databaseStatus, tablesList, baselines, authorization } = summary;
  const dbEngineLabel = databaseStatus.data
    ? formatDbEngineLabel(databaseStatus.data.engine, t)
    : null;

  const isBusy =
    databaseStatus.status === 'loading' ||
    tablesList.status === 'loading' ||
    baselines.status === 'loading' ||
    authorization.status === 'loading' ||
    identitiesQuery.status === 'loading';

  const dbTone: BadgeTone =
    databaseStatus.status === 'error' || tablesList.status === 'error'
      ? 'error'
      : databaseStatus.status !== 'loaded' || !databaseStatus.data
        ? 'neutral'
        : !databaseStatus.data.configured || databaseStatus.data.engine === 'unsupported'
          ? 'warning'
          : !databaseStatus.data.reachable
            ? 'error'
            : 'success';

  const renderDatabaseBody = () => {
    if (databaseStatus.status === 'error') {
      return (
        <div role="alert" className={cn('flex items-start gap-2 typography-meta', statusText.error)}>
          <Icon name="error-warning" className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {databaseStatus.error ?? t('studio.appMgmt.error.databaseStatus')}
          </span>
        </div>
      );
    }
    if (tablesList.status === 'error') {
      return (
        <div role="alert" className={cn('flex items-start gap-2 typography-meta', statusText.error)}>
          <Icon name="error-warning" className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {tablesList.error ?? t('studio.appMgmt.error.tables')}
          </span>
        </div>
      );
    }
    if (databaseStatus.status !== 'loaded' || !databaseStatus.data) {
      return (
        <div role="status" className="flex items-center gap-2 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-3.5 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      );
    }
    if (!databaseStatus.data.configured) {
      return (
        <p className={cn('typography-meta', statusText.warning)}>
          {t('studio.appMgmt.overview.dbUnconfigured')}
        </p>
      );
    }
    if (databaseStatus.data.engine === 'unsupported') {
      return (
        <p className={cn('typography-meta', statusText.warning)}>
          {t('studio.appMgmt.overview.dbUnsupported', { engine: dbEngineLabel ?? '' })}
        </p>
      );
    }
    if (!databaseStatus.data.reachable) {
      const base = t('studio.appMgmt.overview.dbUnreachable', { engine: dbEngineLabel ?? '' });
      return (
        <p role="alert" className={cn('typography-meta [overflow-wrap:anywhere]', statusText.error)}>
          {databaseStatus.data.error ? `${base} ${databaseStatus.data.error}` : base}
        </p>
      );
    }
    if (tablesList.status !== 'loaded') {
      return (
        <div role="status" className="flex items-center gap-2 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-3.5 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      );
    }
    const tableCount = tablesList.tables.length;
    return (
      <p className="typography-meta text-muted-foreground">
        {tableCount === 1
          ? t('studio.appMgmt.overview.dbReadySingle', { engine: dbEngineLabel ?? '', count: tableCount })
          : t('studio.appMgmt.overview.dbReadyPlural', { engine: dbEngineLabel ?? '', count: tableCount })}
      </p>
    );
  };

  const renderIdentitiesBody = () => {
    if (identitiesQuery.status === 'error') {
      return (
        <div
          role="alert"
          data-overview-identities-error="true"
          className={cn('flex items-start justify-between gap-2 typography-meta', statusText.error)}
        >
          <div className="flex min-w-0 items-start gap-2">
            <Icon name="error-warning" className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {identitiesQuery.error ?? t('studio.appMgmt.error.identities')}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => identitiesQuery.refresh()}
            className="shrink-0"
          >
            {t('studio.appMgmt.permissions.retry')}
          </Button>
        </div>
      );
    }
    if (identitiesQuery.status !== 'loaded') {
      return (
        <div role="status" className="flex items-center gap-2 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-3.5 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      );
    }
    if (identitiesQuery.actors.length === 0) {
      return (
        <p data-overview-identities-empty="true" className="typography-meta text-muted-foreground">
          {t('studio.appMgmt.identities.empty')}
        </p>
      );
    }
    return (
      <p className="typography-meta text-muted-foreground tabular-nums">
        {t('studio.appMgmt.overview.identitiesCount', { count: identitiesQuery.actors.length })}
      </p>
    );
  };

  const dbBadge = dbEngineLabel ? studioBadge(dbTone) : null;
  const healthBannerKind =
    studioHealthStatus === 'error'
      ? 'error'
      : studioHealthStatus === 'loaded' && summary.readOnly
        ? 'readonly'
        : null;

  return (
    <div
      data-app-overview-view="true"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted bg-background px-3 py-2">
        <div className="flex min-w-0 shrink-0 flex-nowrap items-center gap-2">
          <Icon name="server" className="size-4 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap typography-ui-label font-semibold text-foreground">
            {t('studio.appMgmt.nav.overview')}
          </span>
        </div>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={t('studio.appMgmt.overview.refreshAria')}
          onClick={handleRefresh}
          className="oc-quiet-icon shrink-0"
        >
          <Icon name={isBusy ? 'loader-4' : 'refresh'} className={cn('size-3.5', isBusy && 'animate-spin')} />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 [overflow-wrap:anywhere]">
        {healthBannerKind ? (
          <div
            role="status"
            data-overview-health-banner={healthBannerKind}
            className={cn(
              'flex items-start gap-2 rounded-lg px-3 py-2 typography-meta',
              statusFill.warning,
              statusText.warning,
            )}
          >
            <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
            <span>
              {healthBannerKind === 'error'
                ? t('studio.appMgmt.overview.healthUnknownBanner')
                : t('studio.appMgmt.overview.readOnlyBanner')}
            </span>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div
            data-overview-card="database"
            className="oc-tile oc-tile-hover flex min-w-0 flex-col gap-2 rounded-xl p-4 text-start"
          >
            <button
              type="button"
              onClick={() => onNavigate('database')}
              className="flex w-full min-w-0 items-center justify-between gap-2 text-start"
            >
              <span className="flex min-w-0 items-center gap-2 typography-ui-label font-semibold text-foreground">
                <Icon name="database-2" className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{t('studio.appMgmt.overview.databaseTitle')}</span>
              </span>
              {dbEngineLabel && dbBadge ? (
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 typography-micro font-medium',
                    dbBadge.className,
                  )}
                >
                  <span className={cn('size-1.5 shrink-0 rounded-full', dbBadge.dotClassName)} />
                  <span>{dbEngineLabel}</span>
                </span>
              ) : null}
            </button>
            {renderDatabaseBody()}
          </div>

          <div
            data-overview-card="identities"
            className="oc-tile oc-tile-hover flex min-w-0 flex-col gap-2 rounded-xl p-4 text-start"
          >
            <button
              type="button"
              onClick={() => onNavigate('identities')}
              className="flex w-full min-w-0 items-center justify-between gap-2 text-start"
            >
              <span className="flex min-w-0 items-center gap-2 typography-ui-label font-semibold text-foreground">
                <Icon name="key" className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{t('studio.appMgmt.overview.identitiesTitle')}</span>
              </span>
              <Icon name="arrow-right" className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            {renderIdentitiesBody()}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onNavigate('users')}
              >
                <Icon name="group" className="size-3.5" />
                <span>{t('studio.appMgmt.overview.openUsers')}</span>
              </Button>
            </div>
          </div>

          <div
            data-overview-card="permissions"
            className="oc-tile oc-tile-hover flex min-w-0 flex-col gap-2 rounded-xl p-4 text-start"
          >
            <button
              type="button"
              onClick={() => onNavigate('permissions')}
              className="flex w-full min-w-0 items-center justify-between gap-2 text-start"
            >
              <span className="flex min-w-0 items-center gap-2 typography-ui-label font-semibold text-foreground">
                <Icon name="shield-keyhole" className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{t('studio.appMgmt.overview.permissionsTitle')}</span>
              </span>
              <Icon name="arrow-right" className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            {authorization.status === 'error' ? (
              <div role="alert" className={cn('flex items-start justify-between gap-2 typography-meta', statusText.error)}>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {authorization.error ?? t('studio.appMgmt.error.authorization')}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={() => authorization.refresh()} className="shrink-0">
                  {t('studio.appMgmt.permissions.retry')}
                </Button>
              </div>
            ) : authorization.status !== 'loaded' ? (
              <div role="status" className="flex items-center gap-2 typography-meta text-muted-foreground">
                <Icon name="loader-4" className="size-3.5 animate-spin" />
                <span>{t('common.loading')}</span>
              </div>
            ) : (
              <p className="typography-meta text-muted-foreground tabular-nums">
                {t('studio.appMgmt.permissions.routeCount', { count: authorization.data?.routes.length ?? 0 })}
              </p>
            )}
          </div>

          <div
            data-overview-card="baselines"
            className="oc-tile oc-tile-hover flex min-w-0 flex-col gap-2 rounded-xl p-4 text-start"
          >
            <button
              type="button"
              onClick={() => onNavigate('baselines')}
              className="flex w-full min-w-0 items-center justify-between gap-2 text-start"
            >
              <span className="flex min-w-0 items-center gap-2 typography-ui-label font-semibold text-foreground">
                <Icon name="archive-stack" className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{t('studio.appMgmt.overview.baselinesTitle')}</span>
              </span>
              <Icon name="arrow-right" className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            {baselines.status === 'error' ? (
              <div role="alert" className={cn('flex items-start justify-between gap-2 typography-meta', statusText.error)}>
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {baselines.error ?? t('studio.appMgmt.error.baselines')}
                </span>
                <Button type="button" size="sm" variant="outline" onClick={() => baselines.refresh()} className="shrink-0">
                  {t('studio.appMgmt.permissions.retry')}
                </Button>
              </div>
            ) : baselines.status !== 'loaded' ? (
              <div role="status" className="flex items-center gap-2 typography-meta text-muted-foreground">
                <Icon name="loader-4" className="size-3.5 animate-spin" />
                <span>{t('common.loading')}</span>
              </div>
            ) : (
              <p className="typography-meta text-muted-foreground tabular-nums">
                {t('studio.appMgmt.overview.baselinesCount', { count: baselines.data?.baselines.length ?? 0 })}
              </p>
            )}
          </div>

          <div
            data-overview-card="diagnostics"
            className="oc-tile oc-tile-hover flex min-w-0 flex-col gap-2 rounded-xl p-4 text-start md:col-span-2"
          >
            <button
              type="button"
              onClick={() => onNavigate('errors')}
              className="flex w-full min-w-0 items-center justify-between gap-2 text-start"
            >
              <span className="flex min-w-0 items-center gap-2 typography-ui-label font-semibold text-foreground">
                <Icon name="bug" className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{t('studio.appMgmt.overview.diagnosticsTitle')}</span>
              </span>
              <Icon name="arrow-right" className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
            <p className="typography-meta text-muted-foreground tabular-nums">
              {t('studio.appMgmt.overview.diagnosticsSummary', {
                errors: summary.runtimeErrorCount,
                requests: summary.recordedRequestCount,
              })}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('requests')}>
                <Icon name="arrow-left-right" className="size-3.5" />
                <span>{t('studio.appMgmt.overview.openRequests')}</span>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const AppOverviewView: React.FC<AppOverviewViewProps> = ({
  targetDirectory,
  sliceId,
  onNavigate,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <AppOverviewContent
      key={`${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
      onNavigate={onNavigate}
    />
  );
};
