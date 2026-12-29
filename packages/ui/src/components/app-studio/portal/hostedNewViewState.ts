import React from 'react';
import { create } from 'zustand';
import { studioHostApi, type StudioApp } from '@/lib/app-studio/studioHostApi';
import { useUIStore } from '@/stores/useUIStore';

interface HostedNewViewStore {
  hostedNewOpen: boolean;
  hostedAppInfo: StudioApp | null;
  openHostedNewView: () => void;
  closeHostedNewView: () => void;
}

export const useHostedNewViewStore = create<HostedNewViewStore>((set) => ({
  hostedNewOpen: false,
  hostedAppInfo: null,
  openHostedNewView: () => {
    set({ hostedNewOpen: true });
    useUIStore.getState().setSidebarOpen(true);
  },
  closeHostedNewView: () => {
    set({ hostedNewOpen: false });
  },
}));

export function useHostedAppInfo(appId: string, load: 'refresh' | 'if-missing' = 'refresh'): StudioApp | null {
  const app = useHostedNewViewStore((state) =>
    state.hostedAppInfo?.id === appId ? state.hostedAppInfo : null,
  );
  const shouldLoad = load === 'refresh' || !app;
  React.useEffect(() => {
    if (!shouldLoad) return;
    let cancelled = false;
    void studioHostApi.getApp(appId).then(
      (info) => {
        if (!cancelled) useHostedNewViewStore.setState({ hostedAppInfo: info });
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [appId, shouldLoad]);
  return app;
}
