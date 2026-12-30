import React from 'react';
import { useAuthoritativeSessionCleanup } from '@/components/session/sidebar/list/useAuthoritativeSessionCleanup';
import { useGlobalSessionsPolling } from '@/hooks/useGlobalSessionsPolling';
import { useHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

export function useMobileSessionSync(isNativeMobileApp: boolean): void {
  const { isHostedStudio } = useHostCapabilities();
  useGlobalSessionsPolling(isHostedStudio && !isNativeMobileApp);

  const authoritativeSessions = useGlobalSessionsStore((state) => state.authoritativeSessions);
  const cleanupSessions = React.useMemo(() => authoritativeSessions ?? [], [authoritativeSessions]);
  useAuthoritativeSessionCleanup({
    hasAuthoritativeGlobalSessions: authoritativeSessions != null,
    sessions: cleanupSessions,
  });
}
