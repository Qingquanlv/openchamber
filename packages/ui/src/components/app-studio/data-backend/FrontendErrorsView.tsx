import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { normalizePreviewSourcePath } from '@/lib/app-studio/urlSanitizer';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  buildDiagnosticsScopeKey,
  EMPTY_RUNTIME_ERRORS,
  useAppStudioDiagnosticsStore,
  type RecordedRuntimeError,
} from '@/stores/useAppStudioDiagnosticsStore';
import { useAppStudioStageStore } from '@/stores/useAppStudioStageStore';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { studioBadge } from '../studioStatus';

type TimeWindowId = 'all' | '5m' | '15m' | '1h';
type ErrorKindFilter = 'all' | 'error' | 'unhandledrejection' | 'http-error' | 'compile-error';

const TIME_WINDOWS: ReadonlyArray<{ id: TimeWindowId; ms: number | null; labelKey: I18nKey }> = [
  { id: '5m', ms: 5 * 60_000, labelKey: 'studio.appMgmt.timeFilter.last5m' },
  { id: '15m', ms: 15 * 60_000, labelKey: 'studio.appMgmt.timeFilter.last15m' },
  { id: '1h', ms: 60 * 60_000, labelKey: 'studio.appMgmt.timeFilter.last1h' },
  { id: 'all', ms: null, labelKey: 'studio.appMgmt.timeFilter.all' },
];

const ERROR_KIND_OPTIONS: ReadonlyArray<{ id: ErrorKindFilter; labelKey: I18nKey }> = [
  { id: 'all', labelKey: 'studio.quality.all' },
  { id: 'error', labelKey: 'studio.appMgmt.errorKind.error' },
  { id: 'unhandledrejection', labelKey: 'studio.appMgmt.errorKind.unhandledrejection' },
  { id: 'http-error', labelKey: 'studio.appMgmt.errorKind.httpError' },
  { id: 'compile-error', labelKey: 'studio.appMgmt.errorKind.compileError' },
];

export interface FrontendErrorsViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

function errorKindLabelKey(kind: string): I18nKey | null {
  switch (kind) {
    case 'error': return 'studio.appMgmt.errorKind.error';
    case 'unhandledrejection': return 'studio.appMgmt.errorKind.unhandledrejection';
    case 'http-error': return 'studio.appMgmt.errorKind.httpError';
    case 'compile-error': return 'studio.appMgmt.errorKind.compileError';
    default: return null;
  }
}

function isTimeWindowId(value: string): value is TimeWindowId {
  return value === 'all' || value === '5m' || value === '15m' || value === '1h';
}

function matchesRouteKeyword(err: RecordedRuntimeError, needle: string): boolean {
  if (!needle) return true;
  return (
    (err.route ?? '').toLowerCase().includes(needle) ||
    err.previewPath.toLowerCase().includes(needle) ||
    (err.url ?? '').toLowerCase().includes(needle)
  );
}

function formatOccurredAt(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(timestamp);
  }
}

const FrontendErrorsContent: React.FC<FrontendErrorsViewProps> = ({ targetDirectory, sliceId }) => {
  const { t } = useI18n();
  const [timeWindow, setTimeWindow] = React.useState<TimeWindowId>('all');
  const [kindFilter, setKindFilter] = React.useState<ErrorKindFilter>('all');
  const [routeSearch, setRouteSearch] = React.useState('');

  const scopeKey = buildDiagnosticsScopeKey(targetDirectory, sliceId);
  const errors = useAppStudioDiagnosticsStore((state) =>
    scopeKey ? (state.runtimeErrorsByScope[scopeKey] ?? EMPTY_RUNTIME_ERRORS) : EMPTY_RUNTIME_ERRORS,
  );
  const clearRuntimeErrors = useAppStudioDiagnosticsStore((state) => state.clearRuntimeErrors);
  const openCodeDrawer = useAppStudioStageStore((state) => state.openCodeDrawer);

  const selectedWindow = TIME_WINDOWS.find((item) => item.id === timeWindow) ?? TIME_WINDOWS[3];
  const needle = routeSearch.trim().toLowerCase();
  const now = Date.now();
  const filteredErrors = errors
    .filter((err) => {
      if (selectedWindow.ms !== null && err.occurredAt < now - selectedWindow.ms) return false;
      if (kindFilter !== 'all' && err.kind !== kindFilter) return false;
      return matchesRouteKeyword(err, needle);
    })
    .sort((left, right) => right.occurredAt - left.occurredAt);

  const hasFilters = timeWindow !== 'all' || kindFilter !== 'all' || needle.length > 0;
  const clearFilters = () => {
    setTimeWindow('all');
    setKindFilter('all');
    setRouteSearch('');
  };

  return (
    <div data-frontend-errors-view="true" className="flex h-full min-h-0 min-w-0 flex-col bg-background">
      <div
        data-errors-toolbar="true"
        className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted bg-background px-3 py-2"
      >
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <Icon name="bug" className="size-4 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap typography-ui-label font-semibold text-foreground">
            {t('studio.appMgmt.nav.errors')}
          </span>
          <span className="whitespace-nowrap rounded-md bg-muted px-2 py-0.5 typography-micro text-muted-foreground tabular-nums">
            {filteredErrors.length}
          </span>
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          <Select value={timeWindow} onValueChange={(next) => { if (isTimeWindowId(next)) setTimeWindow(next); }}>
            <SelectTrigger aria-label={t('studio.appMgmt.errors.timeFilterAria')} data-errors-time-filter="true" className="shrink-0">
              <SelectValue>{t(selectedWindow.labelKey)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {TIME_WINDOWS.map((option) => (
                <SelectItem key={option.id} value={option.id}>{t(option.labelKey)}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative flex w-44 shrink-0 items-center">
            <Icon name="search" className="pointer-events-none absolute inset-s-2 size-3.5 text-muted-foreground" />
            <Input
              type="text"
              value={routeSearch}
              onChange={(event) => setRouteSearch(event.target.value)}
              placeholder={t('studio.appMgmt.errors.routeSearchPlaceholder')}
              aria-label={t('studio.appMgmt.errors.routeSearchAria')}
              data-errors-route-search="true"
              className="pe-8 ps-7"
            />
            {routeSearch ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t('studio.appMgmt.errors.clearSearchAria')}
                onClick={() => setRouteSearch('')}
                className="absolute inset-e-0 text-muted-foreground"
              >
                <Icon name="close" className="size-3.5" />
              </Button>
            ) : null}
          </div>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={errors.length === 0}
            data-errors-clear="true"
            onClick={() => clearRuntimeErrors(scopeKey)}
            className="shrink-0"
          >
            <Icon name="delete-bin" className="size-3.5" />
            <span>{t('studio.appMgmt.errors.clearAll')}</span>
          </Button>
        </div>
      </div>

      <div
        data-errors-kind-strip="true"
        className="flex shrink-0 flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-edge-muted px-3 py-1.5"
      >
        {ERROR_KIND_OPTIONS.map((option) => (
          <Button
            key={option.id}
            type="button"
            size="xs"
            variant="chip"
            aria-pressed={kindFilter === option.id}
            data-errors-kind-chip={option.id}
            onClick={() => setKindFilter(option.id)}
            className="shrink-0"
          >
            {t(option.labelKey)}
          </Button>
        ))}
      </div>

      {errors.length === 0 ? (
        <div data-errors-empty="true" className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center typography-meta text-muted-foreground">
          <Icon name="bug" className="size-5" />
          <p>{t('studio.appMgmt.errors.empty')}</p>
        </div>
      ) : filteredErrors.length === 0 ? (
        <div data-errors-no-matches="true" className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center typography-meta text-muted-foreground">
          <p>{t('studio.appMgmt.errors.noMatches')}</p>
          {hasFilters ? (
            <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
              {t('studio.appMgmt.permissions.clearFilters')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {filteredErrors.map((err) => {
            const labelKey = errorKindLabelKey(err.kind);
            const badge = studioBadge(err.kind === 'http-error' ? 'warning' : 'error');
            const normalizedSource = err.filename ? normalizePreviewSourcePath(err.filename, targetDirectory) : '';
            const sourceDisplay = normalizedSource && err.lineno
              ? `${normalizedSource}:${err.lineno}${err.colno ? `:${err.colno}` : ''}`
              : normalizedSource;
            const routeDisplay = err.route || err.previewPath;
            return (
              <article key={err.id} data-error-row={err.id} className="oc-tile flex flex-col gap-1.5 rounded-xl p-3">
                <div className="flex flex-nowrap items-center gap-2 overflow-x-auto">
                  <span className={cn('shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 typography-micro font-medium', badge.className)}>
                    {labelKey ? t(labelKey) : err.kind}
                  </span>
                  {err.status ? (
                    <span dir="ltr" className={cn('shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono typography-micro font-semibold', studioBadge('error').className)}>
                      HTTP {err.status}
                    </span>
                  ) : null}
                  {routeDisplay ? (
                    <code dir="ltr" className="min-w-0 truncate font-mono typography-micro text-muted-foreground">
                      {routeDisplay}
                    </code>
                  ) : null}
                  <span dir="ltr" className="ms-auto shrink-0 whitespace-nowrap font-mono typography-micro text-muted-foreground tabular-nums">
                    {formatOccurredAt(err.occurredAt)}
                  </span>
                </div>

                <p dir="auto" className="typography-ui-label text-foreground [overflow-wrap:anywhere]">{err.message}</p>

                {normalizedSource ? (
                  <div>
                    <button
                      type="button"
                      dir="ltr"
                      data-error-source={normalizedSource}
                      title={t('studio.appMgmt.errors.openSourceTitle', { path: normalizedSource })}
                      onClick={() => openCodeDrawer({ mode: 'file', filePath: normalizedSource, targetDirectory })}
                      className="inline-flex max-w-full items-center gap-1 rounded font-mono typography-micro text-muted-foreground transition-colors hover:text-foreground hover:underline"
                    >
                      <Icon name="file-code" className="size-3 shrink-0" />
                      <span className="truncate">{sourceDisplay}</span>
                    </button>
                  </div>
                ) : null}

                {err.stack ? (
                  <details className="pt-0.5">
                    <summary className="cursor-pointer typography-micro text-muted-foreground hover:text-foreground">
                      {t('studio.appMgmt.errors.stackTrace')}
                    </summary>
                    <pre dir="ltr" className="mt-1.5 max-h-48 overflow-auto rounded-lg bg-background p-2.5 font-mono typography-micro text-foreground">
                      {err.stack}
                    </pre>
                  </details>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const FrontendErrorsView: React.FC<FrontendErrorsViewProps> = ({ targetDirectory, sliceId }) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <FrontendErrorsContent
      key={`${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
