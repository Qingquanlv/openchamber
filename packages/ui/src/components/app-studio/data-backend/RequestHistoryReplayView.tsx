import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import {
  extractPreviewAppHeaders,
  extractPreviewAuthHeader,
  useSafePreviewReplay,
  useStudioTestIdentities,
} from '@/hooks/useAppMgmtQueries';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { cn } from '@/lib/utils';
import type { PreviewAuthData } from '@/stores/appStudioStageHelpers';
import {
  buildDiagnosticsScopeKey,
  EMPTY_RECORDED_REQUESTS,
  useAppStudioDiagnosticsStore,
  type RecordedHttpRequest,
} from '@/stores/useAppStudioDiagnosticsStore';
import { resolvePreviewWorkspaceKey, useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { diagramRoleId } from '../diagramRoles';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { httpMethodBadgeTone, statusFill, statusText, studioBadge } from '../studioStatus';

const MAX_REPLAY_PREVIEW_CHARS = 8000;

export interface RequestHistoryReplayViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

function isSafeRelativeReplayPath(rawPath: string): boolean {
  if (!rawPath.startsWith('/') || rawPath.startsWith('//')) return false;
  return !rawPath.includes('://') && !rawPath.includes('\\') && !rawPath.includes('#');
}

function hasRedactedQueryParam(rawPath: string): boolean {
  const queryStart = rawPath.indexOf('?');
  if (queryStart < 0) return false;
  const query = rawPath.slice(queryStart + 1).toLowerCase();
  return query.includes('[redacted]') || query.includes('%5bredacted%5d');
}

function getReplayDisabledReason(
  req: RecordedHttpRequest,
  t: (key: I18nKey, params?: { [name: string]: string | number }) => string,
): string | null {
  const upperMethod = req.method.toUpperCase();
  if (upperMethod !== 'GET' && upperMethod !== 'HEAD') {
    return t('studio.appMgmt.requests.disabledMethod', { method: upperMethod });
  }
  if (!req.sameOrigin) return t('studio.appMgmt.requests.disabledExternal');
  if (!isSafeRelativeReplayPath(req.url)) return t('studio.appMgmt.requests.disabledInvalidPath');
  if (hasRedactedQueryParam(req.url)) return t('studio.appMgmt.requests.disabledRedacted');
  return null;
}

function resolveIdentityLabel(auth: PreviewAuthData | null, t: (key: I18nKey) => string): string {
  if (!auth || !auth.authenticated) return t('studio.appMgmt.identity.guest');
  const actor = auth.actors.find((item) => item.actor_id === auth.selected_actor_id) ?? null;
  if (!actor || actor.actor_id === 'guest' || diagramRoleId(actor.role) === 'anonymous') {
    return t('studio.appMgmt.identity.guest');
  }
  return actor.label.trim() || t('studio.appMgmt.identity.authenticated');
}

function formatReplayBody(rawText: string): { text: string; truncated: boolean } {
  let formatted = rawText;
  if (rawText.trim()) {
    try {
      formatted = JSON.stringify(JSON.parse(rawText), null, 2);
    } catch {
      formatted = rawText;
    }
  }
  return formatted.length > MAX_REPLAY_PREVIEW_CHARS
    ? { text: formatted.slice(0, MAX_REPLAY_PREVIEW_CHARS), truncated: true }
    : { text: formatted, truncated: false };
}

const RequestHistoryReplayContent: React.FC<RequestHistoryReplayViewProps> = ({ targetDirectory, sliceId }) => {
  const { t } = useI18n();
  const [confirmingId, setConfirmingId] = React.useState<string | null>(null);
  const [refreshDismissedStageAuth, setRefreshDismissedStageAuth] = React.useState<PreviewAuthData | null>(null);
  const scopeKey = buildDiagnosticsScopeKey(targetDirectory, sliceId);
  const workspaceKey = resolvePreviewWorkspaceKey(sliceId, targetDirectory);
  const requests = useAppStudioDiagnosticsStore((state) =>
    scopeKey ? (state.recordedRequestsByScope[scopeKey] ?? EMPTY_RECORDED_REQUESTS) : EMPTY_RECORDED_REQUESTS,
  );
  const clearRecordedRequests = useAppStudioDiagnosticsStore((state) => state.clearRecordedRequests);
  const stagePreviewAuth = useAppStudioStageStore((state) => state.previewAuthByDir[targetDirectory] ?? null);
  const storedSelectedActorId = useAppStudioStageStore((state) => state.selectedActorIdByDir[targetDirectory] ?? null);
  const requestedActorId = storedSelectedActorId ?? stagePreviewAuth?.selected_actor_id ?? null;
  const identitiesQuery = useStudioTestIdentities({
    enabled: true,
    targetDirectory,
    actorId: requestedActorId,
  });
  const replay = useSafePreviewReplay(scopeKey);

  const stageAuthMatches =
    stagePreviewAuth && (!storedSelectedActorId || stagePreviewAuth.selected_actor_id === storedSelectedActorId)
      ? stagePreviewAuth
      : null;
  const useStageAuth = stageAuthMatches !== null && stageAuthMatches !== refreshDismissedStageAuth;
  const activeAuth = useStageAuth ? stageAuthMatches : identitiesQuery.auth;
  const identitiesLoading =
    !useStageAuth && (identitiesQuery.status === 'idle' || identitiesQuery.status === 'loading');
  const identitiesFailed = Boolean(identitiesQuery.error && !useStageAuth);
  const replayBlockedByIdentity = identitiesFailed || identitiesLoading;
  const identityLabel = identitiesFailed
    ? t('studio.appMgmt.identity.unavailable')
    : identitiesLoading
      ? t('common.loading')
      : resolveIdentityLabel(activeAuth, t);
  const orderedRequests = [...requests].sort((left, right) => right.timestamp - left.timestamp);

  const handleRefreshIdentities = () => {
    setRefreshDismissedStageAuth(stageAuthMatches);
    identitiesQuery.refresh();
  };

  const handleConfirmReplay = (req: RecordedHttpRequest) => {
    if (replayBlockedByIdentity || hasRedactedQueryParam(req.url)) return;
    setConfirmingId(null);
    replay.startReplay({
      requestId: req.id,
      workspaceKey,
      method: req.method.toUpperCase() === 'HEAD' ? 'HEAD' : 'GET',
      path: req.url,
      appAuthorization: extractPreviewAuthHeader(activeAuth) ?? undefined,
      appHeaders: extractPreviewAppHeaders(activeAuth),
      errorFallback: t('studio.appMgmt.requests.replayError'),
    });
  };

  const handleClear = () => {
    setConfirmingId(null);
    replay.cancelReplay();
    clearRecordedRequests(scopeKey);
  };

  return (
    <div data-request-history-view="true" className="@container/requests flex h-full min-h-0 min-w-0 flex-col bg-background">
      <div
        data-requests-toolbar="true"
        className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted bg-background px-3 py-2"
      >
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <Icon name="history" className="size-4 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap typography-ui-label font-semibold text-foreground">{t('studio.appMgmt.nav.requests')}</span>
          <span className="whitespace-nowrap rounded-md bg-muted px-2 py-0.5 typography-micro text-muted-foreground tabular-nums">{orderedRequests.length}</span>
          <span
            data-requests-identity="true"
            className={cn(
              'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 typography-micro',
              identitiesFailed ? `${statusFill.error} ${statusText.error}` : 'bg-muted text-muted-foreground',
            )}
          >
            <Icon name={identitiesFailed ? 'error-warning' : 'shield-user'} className="size-3 shrink-0" />
            <span>{t('studio.appMgmt.requests.identityLabel', { identity: identityLabel })}</span>
          </span>
        </div>
        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t('studio.appMgmt.requests.refreshAria')}
            onClick={handleRefreshIdentities}
            className="oc-quiet-icon shrink-0"
          >
            <Icon name={identitiesQuery.status === 'loading' ? 'loader-4' : 'refresh'} className={cn('size-3.5', identitiesQuery.status === 'loading' && 'animate-spin')} />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={orderedRequests.length === 0}
            data-requests-clear="true"
            onClick={handleClear}
            className="shrink-0"
          >
            <Icon name="delete-bin" className="size-3.5" />
            <span>{t('studio.appMgmt.requests.clearAll')}</span>
          </Button>
        </div>
      </div>

      {identitiesQuery.error ? (
        <div
          role="alert"
          data-requests-identity-error="true"
          className={cn('mx-3 mt-2 flex shrink-0 items-center gap-2 rounded-lg p-3 typography-meta', statusFill.error, statusText.error)}
        >
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{identitiesQuery.error}</span>
          <Button type="button" size="sm" variant="outline" onClick={handleRefreshIdentities}>
            {t('studio.appMgmt.permissions.retry')}
          </Button>
        </div>
      ) : null}

      {orderedRequests.length === 0 ? (
        <div data-requests-empty="true" className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center typography-meta text-muted-foreground">
          <Icon name="history" className="size-5" />
          <p>{t('studio.appMgmt.requests.empty')}</p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {orderedRequests.map((req) => {
            const disabledReason = getReplayDisabledReason(req, t);
            const active = replay.activeReplay?.requestId === req.id ? replay.activeReplay : null;
            const formattedBody = active?.result ? formatReplayBody(active.result.bodyText) : null;
            return (
              <article key={req.id} data-request-row={req.id} className="oc-tile flex flex-col gap-2 rounded-xl p-3">
                <div className="flex flex-nowrap items-center gap-2 overflow-x-auto">
                  <span dir="ltr" className={cn('shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono typography-micro font-semibold', studioBadge(httpMethodBadgeTone(req.method)).className)}>
                    {req.method.toUpperCase()}
                  </span>
                  <span dir="ltr" className={cn('shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono typography-micro font-semibold tabular-nums', studioBadge(req.ok ? 'success' : 'error').className)}>
                    {req.status > 0 ? `HTTP ${req.status}` : 'ERR'}
                  </span>
                  <code dir="ltr" className="min-w-0 flex-1 truncate font-mono typography-micro text-foreground">{req.url}</code>
                  <span dir="ltr" className="shrink-0 whitespace-nowrap font-mono typography-micro text-muted-foreground tabular-nums">{req.durationMs} ms</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={disabledReason !== null || replayBlockedByIdentity}
                    data-request-replay={req.id}
                    onClick={() => setConfirmingId(confirmingId === req.id ? null : req.id)}
                    className="shrink-0"
                  >
                    <Icon name="restart" className="size-3.5" />
                    <span>{t('studio.appMgmt.requests.replay')}</span>
                  </Button>
                </div>

                {disabledReason ? (
                  <p data-request-disabled-reason={req.id} className="typography-micro text-muted-foreground">{disabledReason}</p>
                ) : null}

                {confirmingId === req.id && disabledReason === null && !replayBlockedByIdentity ? (
                  <div
                    data-replay-confirm={req.id}
                    className={cn('flex flex-nowrap items-center justify-between gap-2 overflow-x-auto rounded-lg px-3 py-2 typography-micro', statusFill.warning, statusText.warning)}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span>{t('studio.appMgmt.requests.confirmIdentity', { identity: identityLabel })}</span>
                      <code dir="ltr" className="min-w-0 truncate font-mono font-semibold">{req.method.toUpperCase()} {req.url}</code>
                    </div>
                    <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
                      <Button type="button" size="sm" variant="ghost" data-replay-confirm-cancel={req.id} onClick={() => setConfirmingId(null)}>
                        {t('studio.appMgmt.requests.cancelAction')}
                      </Button>
                      <Button type="button" size="sm" data-replay-confirm-send={req.id} onClick={() => handleConfirmReplay(req)}>
                        {t('studio.appMgmt.requests.confirmAction')}
                      </Button>
                    </div>
                  </div>
                ) : null}

                {active ? (
                  <div data-replay-comparison={req.id} className="grid grid-cols-1 gap-2 @[560px]/requests:grid-cols-2">
                    <div className="oc-tile-inset flex min-w-0 flex-col gap-1.5 rounded-lg p-2.5">
                      <span className="typography-micro font-semibold text-foreground">{t('studio.appMgmt.requests.originalLabel')}</span>
                      <div className="flex items-center gap-2 font-mono typography-micro text-muted-foreground">
                        <span dir="ltr">{req.status > 0 ? `HTTP ${req.status}` : 'ERR'}</span>
                        <span dir="ltr" className="tabular-nums">{req.durationMs} ms</span>
                      </div>
                      <code dir="ltr" className="font-mono typography-micro text-foreground [overflow-wrap:anywhere]">{req.url}</code>
                      {req.error ? <span className={cn('typography-micro', statusText.error)}>{req.error}</span> : null}
                    </div>

                    <div className="oc-tile-inset flex min-w-0 flex-col gap-1.5 rounded-lg p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="typography-micro font-semibold text-foreground">{t('studio.appMgmt.requests.replayLabel')}</span>
                        {active.status === 'loading' ? (
                          <Button type="button" size="xs" variant="ghost" data-replay-cancel="true" onClick={replay.cancelReplay}>
                            {t('studio.appMgmt.requests.cancelAction')}
                          </Button>
                        ) : null}
                      </div>
                      {active.status === 'loading' ? (
                        <div className="flex items-center gap-2 typography-micro text-muted-foreground">
                          <Icon name="loader-4" className="size-3.5 animate-spin" />
                          <span>{t('common.loading')}</span>
                        </div>
                      ) : active.status === 'error' ? (
                        <div role="alert" className={cn('rounded p-2 typography-micro [overflow-wrap:anywhere]', statusFill.error, statusText.error)}>
                          {active.error}
                        </div>
                      ) : active.result ? (
                        <>
                          {active.result.redirected ? (
                            <div role="alert" data-replay-redirect-blocked="true" className={cn('rounded p-2 typography-micro [overflow-wrap:anywhere]', statusFill.warning, statusText.warning)}>
                              {active.result.redirectLocation
                                ? t('studio.appMgmt.requests.redirectBlockedWithLocation', { location: active.result.redirectLocation })
                                : t('studio.appMgmt.requests.redirectBlocked')}
                            </div>
                          ) : null}
                          <div className="flex items-center gap-2 font-mono typography-micro">
                            <span dir="ltr" className={active.result.ok ? statusText.success : statusText.error}>HTTP {active.result.status}</span>
                            <span dir="ltr" className="text-muted-foreground tabular-nums">{active.result.durationMs} ms</span>
                          </div>
                          {formattedBody ? (
                            <>
                              <pre dir="ltr" className="max-h-48 overflow-auto rounded bg-background p-2 font-mono typography-micro text-foreground">
                                {formattedBody.text || t('studio.appMgmt.requests.emptyBody')}
                              </pre>
                              {formattedBody.truncated ? (
                                <span className="typography-micro text-muted-foreground">{t('studio.appMgmt.requests.bodyTruncated')}</span>
                              ) : null}
                            </>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const RequestHistoryReplayView: React.FC<RequestHistoryReplayViewProps> = ({ targetDirectory, sliceId }) => {
  const runtimeKey = React.useSyncExternalStore(
    subscribeRuntimeEndpointChanged,
    getRuntimeKey,
    getRuntimeKey,
  );
  const dir = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <RequestHistoryReplayContent
      key={`${runtimeKey}::${dir}::${sliceId ?? ''}`}
      targetDirectory={dir}
      sliceId={sliceId}
    />
  );
};
