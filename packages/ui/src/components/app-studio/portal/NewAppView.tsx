import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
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

  return (
    <div
      data-portal-new-view="true"
      className="mx-auto flex h-full w-full max-w-2xl flex-col justify-center px-6 py-10"
    >
      <div className="mb-6 flex flex-col items-center gap-2.5 text-center">
        <OpenChamberLogo width={44} height={44} isAnimated={creating} />
        <div className="flex flex-col gap-0.5">
          <h1 className="text-sm font-medium text-foreground">New workspace</h1>
          <p className="text-xs text-muted-foreground">
            Describe what you want to build to launch an isolated full-stack container
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="oc-surface-floating oc-glass-floating oc-composer-sheen rounded-xl p-3"
      >
        <textarea
          data-portal-prompt-input="true"
          rows={4}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={creating}
          placeholder="Describe the app you want to build..."
          className="w-full resize-none bg-transparent px-1 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none dark:bg-transparent"
        />

        {errorMessage ? (
          <div
            role="alert"
            className="mb-2 rounded-lg bg-[var(--status-error-background)] px-3 py-1.5 text-xs text-[var(--status-error-text)]"
          >
            {errorMessage}
          </div>
        ) : null}

        <div className="flex items-center justify-between pt-2">
          <span className="font-mono text-[11px] text-muted-foreground">
            Ctrl/Cmd + Enter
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
                <span>Creating</span>
              </>
            ) : (
              <>
                <Icon name="arrow-up" className="size-3.5" />
                <span>Start workspace</span>
              </>
            )}
          </Button>
        </div>
      </form>

      {recentApps.length > 0 ? (
        <section aria-label="Recent apps" className="mt-8">
          <div className="mb-2 flex items-center justify-between px-1">
            <h2 className="text-xs font-normal text-muted-foreground">Recent</h2>
            <button
              type="button"
              onClick={onViewAllApps}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              All apps
            </button>
          </div>
          <div className="flex flex-col gap-1">
            {recentApps.slice(0, 6).map((app) => (
              <button
                key={app.id}
                type="button"
                onClick={() => onOpenApp(app.id)}
                className="oc-tile oc-tile-hover flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon name="code-box" className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate text-xs font-medium text-foreground">{app.name}</span>
                  <span className="text-muted-foreground/50">·</span>
                  <span className="truncate font-mono text-[11px] text-muted-foreground">
                    {app.slug}
                  </span>
                </span>
                <Icon name="external-link" className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};
