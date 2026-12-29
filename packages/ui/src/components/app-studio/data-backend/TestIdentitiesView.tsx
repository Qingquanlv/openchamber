import { HostedDesktop } from '../host/HostedDesktop';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useStudioTestIdentities } from '@/hooks/useAppMgmtQueries';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { PreviewAuthData } from '@/stores/appStudioStageHelpers';
import { resolvePreviewWorkspaceKey, useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { diagramRoleId } from '../diagramRoles';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { statusFill, statusText, studioBadge } from '../studioStatus';

type PreviewActor = PreviewAuthData['actors'][number];

export interface TestIdentitiesViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

const TestIdentitiesContent: React.FC<TestIdentitiesViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const { t } = useI18n();
  const desktop = React.useContext(HostedDesktop);
  const identitiesQuery = useStudioTestIdentities({
    enabled: true,
    targetDirectory,
  });
  const storedSelectedActorId = useAppStudioStageStore(
    (state) => state.selectedActorIdByDir[targetDirectory] ?? null,
  );
  const setDiagramRole = useAppStudioStageStore((state) => state.setDiagramRole);
  const setActiveStageTab = useAppStudioStore((state) => state.setActiveStageTab);

  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, targetDirectory);
  const actors = identitiesQuery.actors;
  const activeActorId = storedSelectedActorId ?? identitiesQuery.selectedActorId;

  const handleSwitchIdentity = (actor: PreviewActor) => {
    const actorId = actor.actor_id.trim();
    if (!actor.available || !actorId) return;
    setDiagramRole(workspaceKey, {
      roleId: diagramRoleId(actor.role),
      pendingPreviewActorId: actorId,
    });
    setActiveStageTab('preview');
  };

  const isInitialLoading =
    actors.length === 0 && (identitiesQuery.status === 'idle' || identitiesQuery.status === 'loading');

  return (
    <div
      data-test-identities-view="true"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      <div
        data-identities-toolbar="true"
        className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted bg-background px-3 py-2"
      >
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <Icon name="user" className="size-4 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap typography-ui-label font-semibold text-foreground">
            {t('studio.appMgmt.nav.identities')}
          </span>
          {identitiesQuery.status === 'loaded' ? (
            <span className="whitespace-nowrap rounded-md bg-muted px-2 py-0.5 typography-micro text-muted-foreground tabular-nums">
              {t('studio.appMgmt.overview.identitiesCount', { count: actors.length })}
            </span>
          ) : null}
        </div>

        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={t('studio.appMgmt.identities.refreshAria')}
          onClick={identitiesQuery.refresh}
          className="oc-quiet-icon shrink-0"
        >
          <Icon
            name={identitiesQuery.status === 'loading' ? 'loader-4' : 'refresh'}
            className={cn('size-3.5', identitiesQuery.status === 'loading' && 'animate-spin')}
          />
        </Button>
      </div>

      {isInitialLoading ? (
        <div className="flex flex-1 items-center justify-center gap-2 p-6 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : identitiesQuery.status === 'error' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <div
            role="alert"
            data-identities-error="true"
            className={cn('flex max-w-md items-start gap-2 rounded-lg p-3 typography-meta', statusFill.error, statusText.error)}
          >
            <Icon name="error-warning" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{identitiesQuery.error}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={identitiesQuery.refresh}>
            {t('studio.appMgmt.permissions.retry')}
          </Button>
        </div>
      ) : actors.length === 0 ? (
        <div
          data-identities-empty="true"
          className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center typography-meta text-muted-foreground"
        >
          <Icon name="user" className="size-5" />
          <p>{t('studio.appMgmt.identities.empty')}</p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <section
            data-identities-group="test-env"
            className="mx-auto flex w-full max-w-4xl flex-col gap-3"
          >
            <h3 className="typography-ui-label text-muted-foreground">
              {t('studio.appMgmt.identities.groupLabel')}
            </h3>
            {desktop && <p className="ds-identity-help">{t('studio.desktop.identity')}</p>}

            <div className="flex flex-col gap-2">
              {actors.map((actor) => {
                const isCurrent = activeActorId === actor.actor_id;
                const roleId = diagramRoleId(actor.role);
                const authBadge = studioBadge(actor.authenticated ? 'success' : 'neutral');
                const unavailableBadge = studioBadge('warning');
                const envVarNames: string[] = [];
                if (actor.email_env) envVarNames.push(actor.email_env);
                if (actor.password_env) envVarNames.push(actor.password_env);
                const hasMetadata = envVarNames.length > 0 || Boolean(actor.login_path);

                return (
                  <article
                    key={actor.actor_id}
                    data-identity-row={actor.actor_id}
                    className="oc-tile flex flex-nowrap items-center justify-between gap-3 rounded-xl px-4 py-3"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-nowrap items-center gap-2 overflow-hidden">
                        <span className="truncate typography-ui-label font-semibold text-foreground">
                          {actor.label}
                        </span>
                        <code
                          dir="ltr"
                          className="shrink-0 font-mono typography-micro text-muted-foreground"
                        >
                          {actor.actor_id}
                        </code>
                        <span
                          dir="ltr"
                          className="oc-tile-inset shrink-0 rounded px-1.5 py-0.5 font-mono typography-micro text-muted-foreground"
                        >
                          {roleId}
                        </span>
                        <span
                          className={cn(
                            'shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 typography-micro font-medium',
                            authBadge.className,
                          )}
                        >
                          {t(
                            actor.authenticated
                              ? 'studio.appMgmt.identity.authenticated'
                              : 'studio.appMgmt.identity.guest',
                          )}
                        </span>
                        {!actor.available ? (
                          <span
                            className={cn(
                              'shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 typography-micro font-medium',
                              unavailableBadge.className,
                            )}
                          >
                            {t('studio.appMgmt.identity.unavailable')}
                          </span>
                        ) : null}
                        {isCurrent ? (
                          <span
                            className="shrink-0 whitespace-nowrap rounded bg-interactive-selection px-1.5 py-0.5 typography-micro font-medium text-interactive-selection-foreground"
                          >
                            {t('studio.appMgmt.identities.currentBadge')}
                          </span>
                        ) : null}
                      </div>

                      {hasMetadata ? (
                        <p className="truncate typography-micro text-muted-foreground">
                          {envVarNames.map((envName, index) => (
                            <React.Fragment key={envName}>
                              {index > 0 ? <span aria-hidden="true"> · </span> : null}
                              <code dir="ltr" className="font-mono">
                                {envName}
                              </code>
                            </React.Fragment>
                          ))}
                          {envVarNames.length > 0 && actor.login_path ? (
                            <span aria-hidden="true"> · </span>
                          ) : null}
                          {actor.login_path ? (
                            <span data-identity-login-path={actor.actor_id}>
                              {t('studio.appMgmt.identities.loginPathLabel', {
                                path: actor.login_path,
                              })}
                            </span>
                          ) : null}
                        </p>
                      ) : null}
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!actor.available}
                      data-identity-switch={actor.actor_id}
                      onClick={() => handleSwitchIdentity(actor)}
                      className="shrink-0"
                    >
                      <Icon name="external-link" className="size-3.5" />
                      <span>{t('studio.appMgmt.identities.switchAndPreview')}</span>
                    </Button>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export const TestIdentitiesView: React.FC<TestIdentitiesViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <TestIdentitiesContent
      key={`${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
