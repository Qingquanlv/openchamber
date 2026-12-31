import React from 'react';
import { useAuthoritativeSessionCleanup } from '@/components/session/sidebar/list/useAuthoritativeSessionCleanup';
import { useActiveProjectLayoutMode } from '@/hooks/useAppStudioSync';
import { useGlobalSessionsPolling } from '@/hooks/useGlobalSessionsPolling';
import { useConsumeHostedInitialPrompt } from '@/hooks/useHostedInitialPrompt';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

export function useMobileSessionSync(isNativeMobileApp: boolean): string | null {
  const { isHostedStudio, studioAppId } = useHostCapabilities();
  const hostedMobile = isHostedStudio && !isNativeMobileApp;
  const { activeProject } = useActiveProjectLayoutMode();
  useGlobalSessionsPolling(hostedMobile);
  useConsumeHostedInitialPrompt(hostedMobile ? studioAppId : null, activeProject);

  const authoritativeSessions = useGlobalSessionsStore((state) => state.authoritativeSessions);
  const cleanupSessions = React.useMemo(() => authoritativeSessions ?? [], [authoritativeSessions]);
  useAuthoritativeSessionCleanup({
    hasAuthoritativeGlobalSessions: authoritativeSessions != null,
    sessions: cleanupSessions,
  });
  return hostedMobile && document.head.querySelector('meta[name="app-studio-mobile"][content="1"]')
    ? studioAppId : null;
}
