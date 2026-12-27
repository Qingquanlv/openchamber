import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import {
  useEnsureStudioSettings,
  useStudioOverviewSummary,
  useStudioTestIdentities,
} from '@/hooks/useAppMgmtQueries';
import { formatDbEngineLabel, resolveDbStatusTone } from '@/lib/app-studio/urlSanitizer';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useAppStudioDiagnosticsStore } from '@/stores/useAppStudioDiagnosticsStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { statusFill, statusText, studioBadge, type BadgeTone } from '../studioStatus';
import type { DataBackendSectionId } from './dataBackendTypes';

const EMPTY_MISSING_ENV_KEYS: string[] = [];

export interface AppOverviewViewProps {
  targetDirectory: string;
  sliceId: string | null;
  showUsersLink?: boolean;
  onNavigate: (section: DataBackendSectionId) => void;
}

const OverviewCardLoading: React.FC<{ label: string }> = ({ label }) => (
  <div role="status" className="flex items-center gap-2 typography-meta text-muted-foreground">
    <Icon name="loader-4" className="size-3.5 animate-spin" />
    <span>{label}</span>
  </div>
);

const OverviewCardError: React.FC<{
  message: string;
  retryLabel: string;
  onRetry: () => void;
  identitiesError?: boolean;
}> = ({ message, retryLabel, onRetry, identitiesError }) => (
  <div
    role="alert"
    data-overview-identities-error={identitiesError ? 'true' : undefined}
    className={cn('flex items-start justify-between gap-2 typography-meta', statusText.error)}
  >
    <div className="flex min-w-0 items-start gap-2">
      <Icon name="error-warning" className="mt-0.5 size-3.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{message}</span>
    </div>
    <Button type="button" size="sm" variant="outline" onClick={onRetry} className="shrink-0">
      {retryLabel}
    </Button>
  </div>
);

const OverviewCard: React.FC<{
  cardId: string;
  title: string;
  icon: IconName;
  onOpen: () => void;
  trailing?: React.ReactNode;
  colSpanTwo?: boolean;
  children: React.ReactNode;
}> = ({ cardId, title, icon, onOpen, trailing, colSpanTwo, children }) => (
  <div
    data-overview-card={cardId}
    className={cn(
      'oc-tile oc-tile-hover flex min-w-0 flex-col gap-2 rounded-xl p-4 text-start',
      colSpanTwo && 'md:col-span-2',
    )}
  >
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full min-w-0 items-center justify-between gap-2 text-start"
    >
      <span className="flex min-w-0 items-center gap-2 typography-ui-label font-semibold text-foreground">
        <Icon name={icon} className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate">{title}</span>
      </span>
      {trailing ?? <Icon name="arrow-right" className="size-3.5 shrink-0 text-muted-foreground" />}
    </button>
    {children}
  </div>
);

const AppOverviewContent: React.FC<AppOverviewViewProps> = ({
  targetDirectory,
  sliceId,
  showUsersLink = true,
  onNavigate,
}) => {
  const { t } = useI18n();
  const studioHealthStatus = useAppStudioDiagnosticsStore((state) => state.studioHealthStatus);
  const setActiveInsightsSection = useAppStudioStore((state) => state.setActiveInsightsSection);
  const settingsStatus = useAppStudioStageStore(
    (state) => state.settingsStatusByDir[targetDirectory] ?? 'idle',
  );
  const missingEnvKeys = useAppStudioStageStore(
    (state) => state.settingsByDir[targetDirectory]?.missing_env_keys ?? EMPTY_MISSING_ENV_KEYS,
  );
  useEnsureStudioSettings(true, targetDirectory);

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
    void useAppStudioStageStore.getState().loadSettings(targetDirectory, { force: true });
  };

  const { databaseStatus, tablesList, baselines, authorization, verification } = summary;
  const dbEngineLabel = databaseStatus.data
    ? formatDbEngineLabel(databaseStatus.data.engine, t)
    : null;
  const loadingLabel = t('common.loading');
  const retryLabel = t('studio.appMgmt.permissions.retry');

  const isBusy =
    databaseStatus.status === 'loading' ||
    tablesList.status === 'loading' ||
    baselines.status === 'loading' ||
    authorization.status === 'loading' ||
    verification.status === 'loading' ||
    settingsStatus === 'loading' ||
    identitiesQuery.status === 'loading';

  const dbTone: BadgeTone =
    databaseStatus.status === 'error' || tablesList.status === 'error'
      ? 'error'
      : databaseStatus.status !== 'loaded'
        ? 'neutral'
        : resolveDbStatusTone(databaseStatus.data);

  const renderDatabaseBody = () => {
    if (databaseStatus.status === 'error') {
      return (
        <OverviewCardError
          message={databaseStatus.error ?? t('studio.appMgmt.error.databaseStatus')}
          retryLabel={retryLabel}
          onRetry={databaseStatus.refresh}
        />
      );
    }
    if (tablesList.status === 'error') {
      return (
        <OverviewCardError
          message={tablesList.error ?? t('studio.appMgmt.error.tables')}
          retryLabel={retryLabel}
          onRetry={tablesList.refresh}
        />
      );
    }
    if (databaseStatus.status !== 'loaded' || !databaseStatus.data) {
      return <OverviewCardLoading label={loadingLabel} />;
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
        <div role="alert" className={cn('flex flex-col gap-1 typography-meta [overflow-wrap:anywhere]', statusText.error)}>
          <p>{base}</p>
          {databaseStatus.data.error ? (
            <code dir="ltr" className="font-mono typography-micro">
              {databaseStatus.data.error}
            </code>
          ) : null}
        </div>
      );
    }
    if (tablesList.status !== 'loaded') {
      return <OverviewCardLoading label={loadingLabel} />;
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
        <OverviewCardError
          message={identitiesQuery.error ?? t('studio.appMgmt.error.identities')}
          retryLabel={retryLabel}
          onRetry={identitiesQuery.refresh}
          identitiesError
        />
      );
    }
    if (identitiesQuery.status !== 'loaded') {
      return <OverviewCardLoading label={loadingLabel} />;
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
          size="sm"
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
          <OverviewCard
            cardId="database"
            title={t('studio.appMgmt.overview.databaseTitle')}
            icon="database-2"
            onOpen={() => onNavigate('database')}
            trailing={
              dbEngineLabel && dbBadge ? (
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-0.5 typography-micro font-medium',
                    dbBadge.className,
                  )}
                >
                  <span className={cn('size-1.5 shrink-0 rounded-full', dbBadge.dotClassName)} />
                  <span>{dbEngineLabel}</span>
                </span>
              ) : null
            }
          >
            {renderDatabaseBody()}
          </OverviewCard>

          <OverviewCard
            cardId="identities"
            title={t('studio.appMgmt.overview.identitiesTitle')}
            icon="key"
            onOpen={() => onNavigate('identities')}
          >
            {renderIdentitiesBody()}
            {showUsersLink ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-overview-open-users="true"
                  onClick={() => onNavigate('users')}
                >
                  <Icon name="group" className="size-3.5" />
                  <span>{t('studio.appMgmt.overview.openUsers')}</span>
                </Button>
              </div>
            ) : null}
          </OverviewCard>

          <OverviewCard
            cardId="permissions"
            title={t('studio.appMgmt.overview.permissionsTitle')}
            icon="shield-keyhole"
            onOpen={() => onNavigate('permissions')}
          >
            {authorization.status === 'error' ? (
              <OverviewCardError
                message={authorization.error ?? t('studio.appMgmt.error.authorization')}
                retryLabel={retryLabel}
                onRetry={authorization.refresh}
              />
            ) : authorization.status !== 'loaded' ? (
              <OverviewCardLoading label={loadingLabel} />
            ) : (
              <p className="typography-meta text-muted-foreground tabular-nums">
                {t('studio.appMgmt.permissions.routeCount', { count: authorization.data?.routes.length ?? 0 })}
              </p>
            )}
          </OverviewCard>

          <OverviewCard
            cardId="baselines"
            title={t('studio.appMgmt.overview.baselinesTitle')}
            icon="archive-stack"
            onOpen={() => onNavigate('baselines')}
          >
            {baselines.status === 'error' ? (
              <OverviewCardError
                message={baselines.error ?? t('studio.appMgmt.error.baselines')}
                retryLabel={retryLabel}
                onRetry={baselines.refresh}
              />
            ) : baselines.status !== 'loaded' ? (
              <OverviewCardLoading label={loadingLabel} />
            ) : (
              <p className="typography-meta text-muted-foreground tabular-nums">
                {t('studio.appMgmt.overview.baselinesCount', { count: baselines.data?.baselines.length ?? 0 })}
              </p>
            )}
          </OverviewCard>

          <OverviewCard
            cardId="missing-config"
            title={t('studio.appMgmt.overview.missingConfigTitle')}
            icon="lock"
            onOpen={() => onNavigate('env')}
          >
            {settingsStatus === 'error' ? (
              <OverviewCardError
                message={t('studio.appMgmt.error.settings')}
                retryLabel={retryLabel}
                onRetry={() =>
                  void useAppStudioStageStore.getState().loadSettings(targetDirectory, { force: true })
                }
              />
            ) : settingsStatus !== 'loaded' ? (
              <OverviewCardLoading label={loadingLabel} />
            ) : missingEnvKeys.length === 0 ? (
              <p className="typography-meta text-muted-foreground">
                {t('studio.appMgmt.overview.missingConfigAllSet')}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                <p className={cn('typography-meta tabular-nums', statusText.warning)}>
                  {missingEnvKeys.length === 1
                    ? t('studio.appMgmt.overview.missingConfigCountSingle')
                    : t('studio.appMgmt.overview.missingConfigCount', { count: missingEnvKeys.length })}
                </p>
                <div className="flex flex-wrap items-center gap-1">
                  {missingEnvKeys.slice(0, 4).map((key) => (
                    <code
                      key={key}
                      dir="ltr"
                      className="oc-tile-inset rounded px-1.5 py-0.5 font-mono typography-micro text-foreground"
                    >
                      {key}
                    </code>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => onNavigate('env')}>
                <Icon name="settings-3" className="size-3.5" />
                <span>{t('studio.appMgmt.overview.openEnv')}</span>
              </Button>
            </div>
          </OverviewCard>

          <OverviewCard
            cardId="verification"
            title={t('studio.appMgmt.overview.verificationTitle')}
            icon="shield-check"
            onOpen={() => setActiveInsightsSection('tests')}
          >
            {verification.status === 'error' ? (
              <OverviewCardError
                message={verification.error ?? t('studio.appMgmt.error.verification')}
                retryLabel={retryLabel}
                onRetry={verification.refresh}
              />
            ) : verification.status !== 'loaded' ? (
              <OverviewCardLoading label={loadingLabel} />
            ) : (verification.data?.total_count ?? 0) === 0 ? (
              <p className="typography-meta text-muted-foreground">
                {t('studio.appMgmt.overview.verificationEmpty')}
              </p>
            ) : (
              <p className="typography-meta text-muted-foreground tabular-nums">
                {t('studio.appMgmt.overview.verificationSummary', {
                  passed: verification.data?.counts_by_outcome.passed ?? 0,
                  failed: verification.data?.counts_by_outcome.failed ?? 0,
                  total: verification.data?.total_count ?? 0,
                })}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" size="sm" variant="ghost" onClick={() => setActiveInsightsSection('tests')}>
                <Icon name="check" className="size-3.5" />
                <span>{t('studio.appMgmt.overview.openVerification')}</span>
              </Button>
            </div>
          </OverviewCard>

          <OverviewCard
            cardId="diagnostics"
            title={t('studio.appMgmt.overview.diagnosticsTitle')}
            icon="bug"
            onOpen={() => onNavigate('errors')}
            colSpanTwo
          >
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
          </OverviewCard>
        </div>
      </div>
    </div>
  );
};

export const AppOverviewView: React.FC<AppOverviewViewProps> = ({
  targetDirectory,
  sliceId,
  showUsersLink,
  onNavigate,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <AppOverviewContent
      key={`${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
      showUsersLink={showUsersLink}
      onNavigate={onNavigate}
    />
  );
};
