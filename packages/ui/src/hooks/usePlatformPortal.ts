import React from 'react';
import {
  PlatformApiError,
  platformApi,
  type AccountCredits,
  type PlatformAuthProviders,
  type PlatformUser,
  type StudioApp,
} from '@/lib/app-studio/platformApi';
import { afterDelay } from '@/lib/timing/afterDelay';
import { useAppStudioStore } from '@/stores/useAppStudioStore';

const POLL_INTERVAL_MS = 1500;
const MAX_POLL_ATTEMPTS = 80;

export function usePlatformAuthProviders(): PlatformAuthProviders {
  const [providers, setProviders] = React.useState<PlatformAuthProviders>({
    password: true,
    google: false,
  });

  React.useEffect(() => {
    let cancelled = false;
    void platformApi
      .getProviders()
      .then((res) => {
        if (!cancelled) setProviders(res);
      })
      .catch(() => {
        void 0;
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return providers;
}

export function usePortalPopstateSync(onPathnameChange: (pathname: string) => void): void {
  const callbackRef = React.useRef(onPathnameChange);
  callbackRef.current = onPathnameChange;

  React.useEffect(() => {
    const handlePopState = () => {
      callbackRef.current(window.location.pathname);
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);
}

export function usePortalWorkspaceData() {
  const [user, setUser] = React.useState<PlatformUser | null>(null);
  const [authChecked, setAuthChecked] = React.useState(false);
  const [credits, setCredits] = React.useState<AccountCredits | null>(null);
  const [apps, setApps] = React.useState<StudioApp[]>([]);
  const [appsLoading, setAppsLoading] = React.useState(false);

  const reload = React.useCallback(async () => {
    setAppsLoading(true);
    try {
      const [me, appsRes, creditsRes] = await Promise.all([
        platformApi.getMe(),
        platformApi.listApps(),
        platformApi.getCredits().catch(() => null),
      ]);
      setUser(me);
      setApps(appsRes.data);
      setCredits(creditsRes);
      setAuthChecked(true);
    } catch {
      setUser(null);
      setAuthChecked(true);
    } finally {
      setAppsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  return {
    user,
    authChecked,
    credits,
    apps,
    appsLoading,
    setUser,
    setCredits,
    setApps,
    reload,
  };
}

export function useWorkspaceWakeFlow(
  appId: string,
  attemptNonce: number,
  onRedirect?: (url: string) => void,
) {
  const [phase, setPhase] = React.useState<'starting' | 'polling' | 'redirecting' | 'error'>('starting');
  const [statusLabel, setStatusLabel] = React.useState('Starting your workspace...');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const onRedirectRef = React.useRef(onRedirect);
  onRedirectRef.current = onRedirect;

  React.useEffect(() => {
    let cancelled = false;
    let cancelTimer: (() => void) | null = null;

    const redirectToStudio = async () => {
      setPhase('redirecting');
      setStatusLabel('Issuing studio session...');
      const ticket = await platformApi.mintTicket(appId, 'studio');
      if (cancelled) return;
      if (onRedirectRef.current) {
        onRedirectRef.current(ticket.redirect_url);
      } else {
        window.location.assign(ticket.redirect_url);
      }
    };

    const pollStatus = async (attempt: number) => {
      if (cancelled) return;
      if (attempt >= MAX_POLL_ATTEMPTS) {
        setPhase('error');
        setErrorMessage('Workspace startup timed out. Please retry.');
        return;
      }
      try {
        const ws = await platformApi.getWorkspaceStatus(appId);
        if (cancelled) return;
        if (ws.status === 'running') {
          await redirectToStudio();
          return;
        }
        if (ws.status === 'failed' || ws.status === 'error') {
          setPhase('error');
          setErrorMessage(ws.sync_error || 'Workspace failed to start.');
          return;
        }
        setPhase('polling');
        setStatusLabel(`Preparing workspace (${ws.status})...`);
        cancelTimer = afterDelay(POLL_INTERVAL_MS, () => {
          void pollStatus(attempt + 1);
        });
      } catch (error) {
        if (cancelled) return;
        if (error instanceof PlatformApiError && error.status === 404) {
          cancelTimer = afterDelay(POLL_INTERVAL_MS, () => {
            void pollStatus(attempt + 1);
          });
          return;
        }
        setPhase('error');
        setErrorMessage(
          error instanceof Error ? error.message : 'Unable to check workspace status.',
        );
      }
    };

    const boot = async () => {
      setPhase('starting');
      setErrorMessage(null);
      setStatusLabel('Starting your workspace...');
      try {
        const started = await platformApi.startWorkspace(appId);
        if (cancelled) return;
        if (started.status === 'running') {
          await redirectToStudio();
          return;
        }
        setPhase('polling');
        setStatusLabel('Waiting for workspace to become ready...');
        cancelTimer = afterDelay(POLL_INTERVAL_MS, () => {
          void pollStatus(0);
        });
      } catch (error) {
        if (cancelled) return;
        setPhase('error');
        setErrorMessage(
          error instanceof Error ? error.message : 'Failed to start workspace.',
        );
      }
    };

    void boot();

    return () => {
      cancelled = true;
      cancelTimer?.();
    };
  }, [appId, attemptNonce]);

  return { phase, statusLabel, errorMessage };
}

export function useConsumeHostedInitialPrompt(
  hostedAppId: string | null,
  activeProject: { id: string; path: string } | null | undefined,
): void {
  const consumedPromptAppIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!hostedAppId || !activeProject?.id || !activeProject.path) return;
    if (consumedPromptAppIdRef.current === hostedAppId) return;
    consumedPromptAppIdRef.current = hostedAppId;

    let cancelled = false;
    void platformApi
      .getApp(hostedAppId)
      .then(async (app) => {
        if (cancelled || !app.initial_prompt || app.initial_prompt_consumed) return;
        const promptText = app.initial_prompt.trim();
        if (!promptText) return;
        await platformApi.consumeInitialPrompt(hostedAppId);
        if (cancelled) return;
        await useAppStudioStore.getState().createRequirementFromMessage({
          projectId: activeProject.id,
          projectDirectory: activeProject.path,
          firstMessage: promptText,
        });
      })
      .catch(() => {
        void 0;
      });

    return () => {
      cancelled = true;
    };
  }, [activeProject?.id, activeProject?.path, hostedAppId]);
}
