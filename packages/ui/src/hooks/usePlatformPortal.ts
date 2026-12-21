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
import { notifyAppStudioComposerSubmitted } from '@/components/app-studio/host/composerSubmitHooks';
import { useHostedNewViewStore } from '@/components/app-studio/portal/hostedNewViewState';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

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
  const [appsLoadError, setAppsLoadError] = React.useState<string | null>(null);

  const reload = React.useCallback(async () => {
    setAppsLoading(true);
    setAppsLoadError(null);
    let me: PlatformUser;
    try {
      me = await platformApi.getMe();
    } catch {
      setUser(null);
      setAuthChecked(true);
      setAppsLoading(false);
      return;
    }

    setUser(me);
    setAuthChecked(true);

    const [appsResult, creditsResult] = await Promise.allSettled([
      platformApi.listApps(),
      platformApi.getCredits(),
    ]);
    if (appsResult.status === 'fulfilled') {
      setApps(appsResult.value.data);
    } else {
      setAppsLoadError(
        appsResult.reason instanceof Error
          ? appsResult.reason.message
          : 'Unable to load apps. Please refresh and try again.',
      );
    }
    if (creditsResult.status === 'fulfilled') {
      setCredits(creditsResult.value);
    }
    setAppsLoading(false);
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
    appsLoadError,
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
  const completedPromptAppIdRef = React.useRef<string | null>(null);
  const inFlightPromptAppIdRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!hostedAppId || !activeProject?.id || !activeProject.path) return;
    if (
      completedPromptAppIdRef.current === hostedAppId ||
      inFlightPromptAppIdRef.current === hostedAppId
    ) {
      return;
    }

    let cancelled = false;
    inFlightPromptAppIdRef.current = hostedAppId;
    void platformApi
      .getApp(hostedAppId)
      .then(async (app) => {
        if (cancelled) return;
        const promptText = app.initial_prompt?.trim() ?? '';
        if (!promptText || app.initial_prompt_consumed) {
          completedPromptAppIdRef.current = hostedAppId;
          inFlightPromptAppIdRef.current = null;
          return;
        }
        await platformApi.consumeInitialPrompt(hostedAppId);
        completedPromptAppIdRef.current = hostedAppId;
        inFlightPromptAppIdRef.current = null;
        if (cancelled) return;
        useHostedNewViewStore.getState().closeHostedNewView();
        notifyAppStudioComposerSubmitted();
        useUIStore.getState().setSidebarOpen(false);
        const createdReq = await useAppStudioStore.getState().createRequirementFromMessage({
          projectId: activeProject.id,
          projectDirectory: activeProject.path,
          firstMessage: promptText,
        });
        if (!createdReq) {
          const config = useConfigStore.getState();
          const sessionUi = useSessionUIStore.getState();
          if (config.currentProviderId && config.currentModelId) {
            sessionUi.openNewSessionDraft({ directoryOverride: activeProject.path });
            void sessionUi.sendMessage(
              promptText,
              config.currentProviderId,
              config.currentModelId,
              config.currentAgentName || undefined,
              undefined,
              undefined,
              undefined,
              config.currentVariant || undefined,
            );
          } else {
            sessionUi.openNewSessionDraft({
              directoryOverride: activeProject.path,
              initialPrompt: promptText,
            });
          }
        }
      })
      .catch(() => {
        if (inFlightPromptAppIdRef.current === hostedAppId) {
          inFlightPromptAppIdRef.current = null;
        }
      });

    return () => {
      cancelled = true;
      if (inFlightPromptAppIdRef.current === hostedAppId) {
        inFlightPromptAppIdRef.current = null;
      }
    };
  }, [activeProject?.id, activeProject?.path, hostedAppId]);
}
