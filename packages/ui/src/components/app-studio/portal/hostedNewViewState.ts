import { create } from 'zustand';
import {
  extractStudioAppIdFromHostname,
  type StudioApp,
} from '@/lib/app-studio/platformApi';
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
  return extractStudioAppIdFromHostname() !== null && !hasExplicitSessionQueryParam();
}

interface HostedNewViewStore {
  hostedNewOpen: boolean;
  draft: {
    appId: string;
    target: string;
    prompt: string;
    submitting?: boolean;
    errorMessage?: string;
  } | null;
  hostedAppInfo: StudioApp | null;
  openHostedNewView: () => void;
  closeHostedNewView: () => void;
  setHostedAppInfo: (info: StudioApp | null) => void;
}

export const useHostedNewViewStore = create<HostedNewViewStore>((set) => ({
  hostedNewOpen: shouldDefaultHostedNewViewOpen(),
  hostedAppInfo: null,
  draft: null,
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
