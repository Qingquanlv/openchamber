import { create } from 'zustand';
import type { StudioApp } from '@/lib/app-studio/studioHostApi';
import { useUIStore } from '@/stores/useUIStore';

export function shouldDefaultHostedNewViewOpen(): boolean {
  return false;
}

interface HostedNewViewStore {
  hostedNewOpen: boolean;
  hostedAppInfo: StudioApp | null;
  openHostedNewView: () => void;
  closeHostedNewView: () => void;
  setHostedAppInfo: (info: StudioApp | null) => void;
}

export const useHostedNewViewStore = create<HostedNewViewStore>((set) => ({
  hostedNewOpen: shouldDefaultHostedNewViewOpen(),
  hostedAppInfo: null,
  openHostedNewView: () => {
    set({ hostedNewOpen: true });
    useUIStore.getState().setSidebarOpen(true);
  },
  closeHostedNewView: () => {
    set({ hostedNewOpen: false });
  },
  setHostedAppInfo: (info) => {
    set({ hostedAppInfo: info });
  },
}));
