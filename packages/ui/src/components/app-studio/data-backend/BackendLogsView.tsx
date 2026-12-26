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
import { useStudioBackendLogs } from '@/hooks/useAppMgmtQueries';
import type { StudioBackendLogLevel } from '@/lib/app-studio/appMgmtSchemas';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { normalizeStudioDirectory } from '../sidebar/projectRequirementModel';
import { statusFill, statusText, studioBadge, type BadgeTone } from '../studioStatus';

type LogLevelFilter = 'all' | StudioBackendLogLevel;

const LOG_LEVEL_OPTIONS: ReadonlyArray<LogLevelFilter> = ['all', 'error', 'warn', 'info', 'debug'];
const BACKEND_LOGS_LIMIT = 200;

export interface BackendLogsViewProps {
  targetDirectory: string;
  sliceId: string | null;
}

function isLogLevelFilter(value: string): value is LogLevelFilter {
  return (
    value === 'all' ||
    value === 'error' ||
    value === 'warn' ||
    value === 'info' ||
    value === 'debug'
  );
}

function logLevelTone(level: StudioBackendLogLevel): BadgeTone {
  switch (level) {
    case 'error':
      return 'error';
    case 'warn':
      return 'warning';
    case 'info':
      return 'info';
    case 'debug':
      return 'neutral';
  }
}

const BackendLogsContent: React.FC<BackendLogsViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const { t } = useI18n();
  const [level, setLevel] = React.useState<LogLevelFilter>('all');
  const [search, setSearch] = React.useState('');
  const [polling, setPolling] = React.useState(true);

  const logsQuery = useStudioBackendLogs({
    enabled: true,
    targetDirectory,
    sliceId,
    limit: BACKEND_LOGS_LIMIT,
    level,
    search,
    polling,
  });

  const data = logsQuery.data;
  const entries = data?.entries ?? [];
  const hasFilters = level !== 'all' || search.trim().length > 0;
  const isInitialLoading =
    !data && (logsQuery.status === 'idle' || logsQuery.status === 'loading');

  const clearFilters = () => {
    setLevel('all');
    setSearch('');
  };

  return (
    <div
      data-backend-logs-view="true"
      className="flex h-full min-h-0 min-w-0 flex-col bg-background"
    >
      <div
        data-logs-toolbar="true"
        className="flex shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto border-b border-edge-muted bg-background px-3 py-2"
      >
        <div className="flex shrink-0 flex-nowrap items-center gap-2">
          <Icon name="terminal" className="size-4 shrink-0 text-muted-foreground" />
          <span className="whitespace-nowrap typography-ui-label font-semibold text-foreground">
            {t('studio.appMgmt.nav.logs')}
          </span>
          {data?.exists ? (
            <span className="whitespace-nowrap rounded-md bg-muted px-2 py-0.5 typography-micro text-muted-foreground tabular-nums">
              {entries.length}
            </span>
          ) : null}
          {data?.truncated ? (
            <span className="whitespace-nowrap rounded-md bg-muted px-2 py-0.5 typography-micro text-muted-foreground">
              {t('studio.appMgmt.logs.truncatedBadge')}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
          <Select
            value={level}
            onValueChange={(next) => {
              if (isLogLevelFilter(next)) setLevel(next);
            }}
          >
            <SelectTrigger
              aria-label={t('studio.appMgmt.logs.levelFilterAria')}
              data-logs-level-select="true"
              className="shrink-0"
            >
              <SelectValue>
                {level === 'all' ? t('studio.appMgmt.logs.levelAll') : level.toUpperCase()}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {LOG_LEVEL_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {option === 'all' ? t('studio.appMgmt.logs.levelAll') : option.toUpperCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative flex w-48 shrink-0 items-center">
            <Icon
              name="search"
              className="pointer-events-none absolute inset-s-2 size-3.5 text-muted-foreground"
            />
            <Input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('studio.appMgmt.logs.searchPlaceholder')}
              aria-label={t('studio.appMgmt.logs.searchAria')}
              data-logs-search="true"
              className="pe-8 ps-7"
            />
            {search ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t('studio.appMgmt.logs.clearSearchAria')}
                onClick={() => setSearch('')}
                className="absolute inset-e-0 text-muted-foreground"
              >
                <Icon name="close" className="size-3.5" />
              </Button>
            ) : null}
          </div>

          <Button
            type="button"
            size="sm"
            variant="chip"
            aria-pressed={!polling}
            data-logs-poll-toggle="true"
            onClick={() => setPolling((prev) => !prev)}
            className="shrink-0"
          >
            <Icon name={polling ? 'pause' : 'play'} className="size-3.5" />
            <span>{t(polling ? 'studio.appMgmt.logs.pause' : 'studio.appMgmt.logs.resume')}</span>
          </Button>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t('studio.appMgmt.logs.refreshAria')}
            onClick={logsQuery.refresh}
            className="oc-quiet-icon shrink-0"
          >
            <Icon
              name={logsQuery.status === 'loading' ? 'loader-4' : 'refresh'}
              className={cn('size-3.5', logsQuery.status === 'loading' && 'animate-spin')}
            />
          </Button>
        </div>
      </div>

      {logsQuery.error ? (
        <div
          role="alert"
          className={cn(
            'm-3 flex shrink-0 items-center gap-2 rounded-lg p-3 typography-meta',
            statusFill.error,
            statusText.error,
          )}
        >
          <Icon name="error-warning" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{logsQuery.error}</span>
          <Button type="button" size="sm" variant="outline" onClick={logsQuery.refresh}>
            {t('studio.appMgmt.permissions.retry')}
          </Button>
        </div>
      ) : null}

      {isInitialLoading ? (
        <div className="flex flex-1 items-center justify-center gap-2 p-6 typography-meta text-muted-foreground">
          <Icon name="loader-4" className="size-4 animate-spin" />
          <span>{t('common.loading')}</span>
        </div>
      ) : logsQuery.error && !data ? null : data && !data.exists ? (
        <div
          data-logs-missing="true"
          className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center typography-meta text-muted-foreground"
        >
          <Icon name="file-forbid" className="size-5" />
          <p className="max-w-md">{t('studio.appMgmt.logs.missingFile')}</p>
        </div>
      ) : entries.length === 0 ? (
        <div
          data-logs-empty="true"
          className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center typography-meta text-muted-foreground"
        >
          <p>{t(hasFilters ? 'studio.appMgmt.logs.noMatches' : 'studio.appMgmt.logs.empty')}</p>
          {hasFilters ? (
            <Button type="button" size="sm" variant="outline" onClick={clearFilters}>
              {t('studio.appMgmt.permissions.clearFilters')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div role="log" className="min-h-0 flex-1 overflow-auto p-3">
          <div className="flex flex-col divide-y divide-edge-muted rounded-xl bg-muted/20">
            {entries.map((entry) => {
              const badge = studioBadge(logLevelTone(entry.level));
              return (
                <div
                  key={entry.id}
                  data-log-entry={entry.id}
                  className="flex items-start gap-2 px-3 py-1.5 font-mono typography-micro"
                >
                  <span
                    dir="ltr"
                    className={cn(
                      'shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-semibold uppercase',
                      badge.className,
                    )}
                  >
                    {entry.level}
                  </span>
                  {entry.timestamp ? (
                    <span
                      dir="ltr"
                      className="shrink-0 whitespace-nowrap text-muted-foreground tabular-nums"
                    >
                      {entry.timestamp}
                    </span>
                  ) : null}
                  <span dir="ltr" className="min-w-0 flex-1 text-foreground [overflow-wrap:anywhere]">
                    {entry.raw}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const BackendLogsView: React.FC<BackendLogsViewProps> = ({
  targetDirectory,
  sliceId,
}) => {
  const normalizedTargetDirectory = normalizeStudioDirectory(targetDirectory) || targetDirectory;
  return (
    <BackendLogsContent
      key={`${normalizedTargetDirectory}::${sliceId ?? ''}`}
      targetDirectory={normalizedTargetDirectory}
      sliceId={sliceId}
    />
  );
};
