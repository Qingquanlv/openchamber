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
    <div data-portal-all-apps="true" className="mx-auto flex h-full w-full max-w-5xl flex-col px-6 py-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-foreground">All apps</h1>
          <p className="text-xs text-muted-foreground">
            {apps.length} {apps.length === 1 ? 'app' : 'apps'} in your workspace
          </p>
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
          <Icon name="loader-4" className="size-4 animate-spin" />
          <span>Loading apps...</span>
        </div>
      ) : apps.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--interactive-border)] p-10 text-center">
          <Icon name="apps" className="size-8 text-muted-foreground/60" />
          <div className="text-sm font-medium text-foreground">No apps yet</div>
          <p className="max-w-xs text-xs text-muted-foreground">
            Describe your first idea to spin up a dedicated full-stack workspace.
          </p>
          <Button type="button" size="sm" onClick={onCreateNew}>
            <Icon name="add" className="size-3.5" />
            <span>Create app</span>
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {apps.map((app) => {
            const updatedLabel = formatUpdatedAt(app.updated_at ?? app.created_at);
            const isDeleting = deletingAppId === app.id;
            return (
              <article
                key={app.id}
                data-portal-app-card={app.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-4"
              >
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-semibold text-foreground">{app.name}</h2>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{app.slug}</p>
                  {updatedLabel ? (
                    <p className="mt-2 text-[11px] text-muted-foreground">Updated {updatedLabel}</p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-1.5 border-t border-[var(--interactive-border)] pt-3">
                  <Button
                    type="button"
                    size="sm"
                    data-portal-app-open={app.id}
                    onClick={() => onOpenApp(app.id)}
                  >
                    <Icon name="external-link" className="size-3.5" />
                    <span>Open</span>
                  </Button>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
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
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
