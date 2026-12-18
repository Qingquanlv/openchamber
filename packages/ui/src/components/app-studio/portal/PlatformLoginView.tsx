import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { usePlatformAuthProviders } from '@/hooks/usePlatformPortal';
import {
  PlatformApiError,
  platformApi,
} from '@/lib/app-studio/platformApi';

export interface PlatformLoginViewProps {
  onAuthenticated: () => void;
}

export const PlatformLoginView: React.FC<PlatformLoginViewProps> = ({ onAuthenticated }) => {
  const providers = usePlatformAuthProviders();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage('Please enter your email and password.');
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await platformApi.loginWithPassword(trimmedEmail, password);
      onAuthenticated();
    } catch (error) {
      if (error instanceof PlatformApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Sign in failed. Please check your credentials and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main
      data-portal-login="true"
      className="flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
    >
      <div className="w-full max-w-sm rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-6 shadow-sm">
        <div className="mb-6 flex flex-col gap-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Icon name="sparkling" className="size-4 text-[var(--primary-base)]" />
            <span>OpenChamber Studio</span>
          </div>
          <h1 className="text-lg font-semibold text-foreground">Sign in to your workspace</h1>
          <p className="text-xs text-muted-foreground">
            Build and preview full-stack apps in isolated cloud workspaces.
          </p>
        </div>

        {errorMessage ? (
          <div
            role="alert"
            className="mb-4 rounded-lg bg-[var(--status-error-background)] px-3 py-2 text-xs text-[var(--status-error-text)]"
          >
            {errorMessage}
          </div>
        ) : null}

        {providers.password ? (
          <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
              <span>Email</span>
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                disabled={submitting}
                className="h-9 rounded-lg border border-[var(--interactive-border)] bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-[var(--interactive-focus-ring)]"
              />
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-foreground">
              <span>Password</span>
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter your password"
                disabled={submitting}
                className="h-9 rounded-lg border border-[var(--interactive-border)] bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-[var(--interactive-focus-ring)]"
              />
            </label>

            <Button type="submit" disabled={submitting} className="mt-1 w-full">
              {submitting ? (
                <>
                  <Icon name="loader-4" className="size-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <span>Sign in</span>
              )}
            </Button>
          </form>
        ) : null}

        {providers.google ? (
          <div className="mt-4 border-t border-[var(--interactive-border)] pt-4">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => {
                window.location.assign('/api/platform/v1/login/google/start');
              }}
            >
              <Icon name="global" className="size-4" />
              <span>Continue with Google</span>
            </Button>
          </div>
        ) : null}
      </div>
    </main>
  );
};
