import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { OpenChamberLogo } from '@/components/ui/OpenChamberLogo';
import { useWorkspaceWakeFlow } from '@/hooks/usePlatformPortal';

export interface WorkspaceWakeViewProps {
  appId: string;
  appName?: string;
  onBackToApps: () => void;
  onRedirect?: (url: string) => void;
}

export const WorkspaceWakeView: React.FC<WorkspaceWakeViewProps> = ({
  appId,
  appName,
  onBackToApps,
  onRedirect,
}) => {
  const [attemptNonce, setAttemptNonce] = React.useState(0);
  const { phase, statusLabel, errorMessage } = useWorkspaceWakeFlow(
    appId,
    attemptNonce,
    onRedirect,
  );

  const heading = appName?.trim() ? `Opening ${appName.trim()}` : statusLabel;

  return (
    <div
      data-portal-wake-view="true"
      data-portal-wake-app-id={appId}
      className="flex min-h-screen w-full flex-col items-center justify-center bg-background p-6 text-center text-foreground"
    >
      {phase === 'error' ? (
        <div className="oc-surface-floating oc-glass-floating flex w-full max-w-sm flex-col items-center gap-3 rounded-xl p-6">
          <div className="flex size-9 items-center justify-center rounded-full bg-[var(--status-error-background)] text-[var(--status-error-text)]">
            <Icon name="close-circle" className="size-4" />
          </div>
          <div className="text-sm font-medium text-foreground">Workspace unavailable</div>
          <p className="text-xs text-muted-foreground">{errorMessage}</p>
          <div className="mt-1 flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setAttemptNonce((prev) => prev + 1)}
            >
              <span>Retry</span>
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={onBackToApps}>
              <Icon name="apps" className="size-3.5" />
              <span>All apps</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3">
          <OpenChamberLogo width={44} height={44} isAnimated />
          <div className="flex flex-col gap-0.5">
            <div className="text-sm font-medium text-foreground">{heading}</div>
            <p className="text-xs text-muted-foreground">{statusLabel}</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onBackToApps}
            className="mt-2 text-xs text-muted-foreground hover:text-foreground"
          >
            <Icon name="apps" className="size-3.5" />
            <span>All apps</span>
          </Button>
        </div>
      )}
    </div>
  );
};
