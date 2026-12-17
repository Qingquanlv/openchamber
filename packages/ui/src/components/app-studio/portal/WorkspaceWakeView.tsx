import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useWorkspaceWakeFlow } from '@/hooks/usePlatformPortal';

export interface WorkspaceWakeViewProps {
  appId: string;
  onBackToApps: () => void;
  onRedirect?: (url: string) => void;
}

export const WorkspaceWakeView: React.FC<WorkspaceWakeViewProps> = ({
  appId,
  onBackToApps,
  onRedirect,
}) => {
  const [attemptNonce, setAttemptNonce] = React.useState(0);
  const { phase, statusLabel, errorMessage } = useWorkspaceWakeFlow(
    appId,
    attemptNonce,
    onRedirect,
  );

  return (
    <div
      data-portal-wake-view="true"
      className="flex h-full w-full flex-col items-center justify-center p-6 text-center"
    >
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] p-8">
        {phase === 'error' ? (
          <>
            <div className="flex size-10 items-center justify-center rounded-full bg-[var(--status-error-background)] text-[var(--status-error-text)]">
              <Icon name="close-circle" className="size-5" />
            </div>
            <div className="text-sm font-semibold text-foreground">Workspace unavailable</div>
            <p className="text-xs text-muted-foreground">{errorMessage}</p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => setAttemptNonce((prev) => prev + 1)}
              >
                <span>Retry</span>
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={onBackToApps}>
                <Icon name="arrow-left" className="size-3.5" />
                <span>All apps</span>
              </Button>
            </div>
          </>
        ) : (
          <>
            <Spinner className="size-6 text-[var(--primary-base)]" aria-label={statusLabel} />
            <div className="text-sm font-semibold text-foreground">{statusLabel}</div>
            <p className="text-xs text-muted-foreground">
              Your dedicated workspace container is booting. You will be redirected automatically.
            </p>
            <Button type="button" size="sm" variant="ghost" onClick={onBackToApps}>
              <Icon name="arrow-left" className="size-3.5" />
              <span>Back to All apps</span>
            </Button>
          </>
        )}
      </div>
    </div>
  );
};
