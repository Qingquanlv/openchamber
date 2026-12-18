import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import type { PlatformUser, StudioApp } from '@/lib/app-studio/platformApi';

export interface NewAppViewProps {
  user: PlatformUser;
  recentApps: readonly StudioApp[];
  creating: boolean;
  errorMessage: string | null;
  onCreateApp: (prompt: string) => Promise<void>;
  onOpenApp: (appId: string) => void;
  onViewAllApps: () => void;
}

export const NewAppView: React.FC<NewAppViewProps> = ({
  user,
  recentApps,
  creating,
  errorMessage,
  onCreateApp,
  onOpenApp,
  onViewAllApps,
}) => {
  const [prompt, setPrompt] = React.useState('');

  const submitPrompt = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || creating) return;
    await onCreateApp(trimmed);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitPrompt();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submitPrompt();
    }
  };

  const firstName = user.full_name?.trim().split(/\s+/)[0];

  return (
    <div
      data-portal-new-view="true"
      className="mx-auto flex h-full w-full max-w-3xl flex-col justify-center px-6 py-10"
    >
      <div className="mb-8 text-center">
        <p className="mb-2 text-xs font-medium text-muted-foreground">
          {firstName ? `Welcome back, ${firstName}` : 'Welcome back'}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          What would you like to build today?
        </h1>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-3 shadow-sm"
      >
        <textarea
          data-portal-prompt-input="true"
          rows={4}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={creating}
          placeholder="Describe the app you want to build..."
          className="w-full resize-none bg-transparent px-1 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
        />

        {errorMessage ? (
          <div
            role="alert"
            className="mb-2 rounded-lg bg-[var(--status-error-background)] px-3 py-1.5 text-xs text-[var(--status-error-text)]"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="flex items-center justify-between border-t border-[var(--interactive-border)] pt-2.5">
          <span className="text-[11px] text-muted-foreground">
            Starts an isolated full-stack workspace automatically
          </span>
          <Button
            type="submit"
            size="sm"
            data-portal-prompt-submit="true"
            disabled={creating || !prompt.trim()}
          >
            {creating ? (
              <>
                <Icon name="loader-4" className="size-3.5 animate-spin" />
                <span>Creating...</span>
              </>
            ) : (
              <>
                <Icon name="arrow-up" className="size-3.5" />
                <span>Build app</span>
              </>
            )}
          </Button>
        </div>
      </form>

      {recentApps.length > 0 ? (
        <section aria-label="Recent apps" className="mt-10">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Recent apps
            </h2>
            <button
              type="button"
              onClick={onViewAllApps}
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              View all
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recentApps.slice(0, 6).map((app) => (
              <button
                key={app.id}
                type="button"
                onClick={() => onOpenApp(app.id)}
                className="flex flex-col items-start gap-1 rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-3 text-start hover:bg-interactive-hover"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{app.name}</span>
                  <Icon name="external-link" className="size-3.5 shrink-0 text-muted-foreground" />
                </div>
                <span className="truncate text-[11px] text-muted-foreground">{app.slug}</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};
