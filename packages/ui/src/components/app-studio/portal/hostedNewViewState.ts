import { create } from 'zustand';
import { getHostCapabilities } from '@/lib/app-studio/hostCapabilities';
import type { StudioApp } from '@/lib/app-studio/studioHostApi';
import { useUIStore } from '@/stores/useUIStore';

function hasExplicitSessionQueryParam(): boolean {
  const search = globalThis.window?.location?.search ?? '';
  if (!search) return false;
  try {
    return Boolean(new URLSearchParams(search).get('session')?.trim());
  } catch {
    return false;
  }
}

export function shouldDefaultHostedNewViewOpen(): boolean {
  return getHostCapabilities().isHostedStudio && !hasExplicitSessionQueryParam();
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
