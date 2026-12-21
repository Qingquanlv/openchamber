import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { getAppDownloadUrl, type StudioApp } from '@/lib/app-studio/platformApi';

export interface AllAppsViewProps {
  apps: readonly StudioApp[];
  loading: boolean;
  deletingAppId: string | null;
  errorMessage: string | null;
  onCreateNew: () => void;
  onOpenApp: (appId: string) => void;
  onDownloadApp: (downloadUrl: string) => void;
  onDeleteApp: (appId: string) => Promise<void>;
}

function formatUpdatedAt(value?: string | null): string {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export const AllAppsView: React.FC<AllAppsViewProps> = ({
  apps,
  loading,
  deletingAppId,
  errorMessage,
  onCreateNew,
  onOpenApp,
  onDownloadApp,
  onDeleteApp,
}) => {
  return (
    <div data-portal-all-apps="true" className="mx-auto flex h-full w-full max-w-4xl flex-col px-6 py-6">
      <div className="mb-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="text-sm font-semibold text-foreground">All apps</h1>
          <span className="oc-tile-inset rounded px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
            {apps.length}
          </span>
        </div>
        <Button type="button" size="sm" onClick={onCreateNew}>
          <Icon name="add" className="size-3.5" />
          <span>New</span>
        </Button>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mb-4 rounded-lg bg-[var(--status-error-background)] px-3 py-2 text-xs text-[var(--status-error-text)]"
        >
          {errorMessage}
        </div>
      ) : null}

      {loading && apps.length === 0 ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground">
          <Icon name="loader-4" className="size-3.5 animate-spin" />
          <span>Loading apps</span>
        </div>
      ) : apps.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-edge-muted p-10 text-center">
          <Icon name="code-box" className="size-6 text-muted-foreground" />
          <div className="text-xs font-medium text-foreground">No apps yet</div>
          <p className="max-w-xs text-xs text-muted-foreground">
            Start a new workspace to provision a GitLab repository and container.
          </p>
          <Button type="button" size="sm" onClick={onCreateNew}>
            <Icon name="add" className="size-3.5" />
            <span>New workspace</span>
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {apps.map((app) => {
            const updatedLabel = formatUpdatedAt(app.updated_at ?? app.created_at);
            const isDeleting = deletingAppId === app.id;
            return (
              <article
                key={app.id}
                data-portal-app-card={app.id}
                className="oc-tile flex flex-wrap items-center justify-between gap-3 rounded-lg px-3.5 py-2.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Icon name="code-box" className="size-3.5 shrink-0 text-muted-foreground" />
                  <h2 className="truncate text-xs font-medium text-foreground">{app.name}</h2>
                  <span className="text-muted-foreground/50">·</span>
                  <span className="truncate font-mono text-[11px] text-muted-foreground">
                    {app.slug}
                  </span>
                  {updatedLabel ? (
                    <>
                      <span className="text-muted-foreground/50">·</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {updatedLabel}
                      </span>
                    </>
                  ) : null}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    data-portal-app-open={app.id}
                    onClick={() => onOpenApp(app.id)}
                  >
                    <Icon name="external-link" className="size-3.5" />
                    <span>Open</span>
                  </Button>

                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-portal-app-download={app.id}
                    title="Download .zip"
                    onClick={() => onDownloadApp(getAppDownloadUrl(app.id))}
                  >
                    <Icon name="download" className="size-3.5" />
                    <span>Download .zip</span>
                  </Button>

                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    data-portal-app-delete={app.id}
                    aria-label={`Delete ${app.name}`}
                    disabled={isDeleting}
                    onClick={() => void onDeleteApp(app.id)}
                    className="size-7 text-muted-foreground hover:text-[var(--status-error-text)]"
                  >
                    {isDeleting ? (
                      <Icon name="loader-4" className="size-3.5 animate-spin" />
                    ) : (
                      <Icon name="delete-bin" className="size-3.5" />
                    )}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
