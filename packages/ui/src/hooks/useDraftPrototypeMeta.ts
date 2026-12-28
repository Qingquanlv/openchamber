import React from 'react';
import { appStudioApi } from '@/lib/app-studio/apiClient';
import type { StudioPrototypeMeta } from '@/lib/app-studio/prototypeMetaSchema';
import { normalizeRoutePath, type PreviewRouteOption } from '@/components/app-studio/preview/previewRoutes';

export interface DraftPrototypeActor {
  actor_id: string;
  label: string;
  role: string;
  available: boolean;
  authenticated: boolean;
  landing_path?: string | null;
}

export function resolveDraftActorForRoute(
  route: PreviewRouteOption | undefined,
  actors: readonly DraftPrototypeActor[],
  currentActorId: string | null,
): DraftPrototypeActor | null {
  if (!route?.roles?.length) return null;
  const current = actors.find((item) => item.actor_id === currentActorId);
  const currentKeys = new Set(
    [current?.actor_id, current?.role, currentActorId]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.toLowerCase()),
  );
  if (route.roles.some((required) => currentKeys.has(required.toLowerCase()))) {
    return null;
  }
  const preferred = route.roles[0]?.toLowerCase();
  if (!preferred) return null;
  return (
    actors.find(
      (item) => item.actor_id.toLowerCase() === preferred || item.role.toLowerCase() === preferred,
    ) ?? null
  );
}

export function resolveDraftLandingPath(
  actor: DraftPrototypeActor | undefined,
  currentPath: string,
): string | null {
  const landing = actor?.landing_path?.trim();
  if (!landing) return null;
  const normalizedLanding = normalizeRoutePath(landing);
  if (normalizedLanding === '/') return null;
  return normalizeRoutePath(currentPath) === '/' ? normalizedLanding : null;
}

export function useDraftPrototypeMeta(options: {
  enabled: boolean;
  targetDirectory: string | null;
  sliceId: string | null;
  previewReloadNonce: number;
  draftPrototypeUrl: string | null;
}) {
  const { enabled, targetDirectory, sliceId, previewReloadNonce, draftPrototypeUrl } = options;
  const [meta, setMeta] = React.useState<StudioPrototypeMeta | null>(null);
  const [reportedActorId, setReportedActorId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setReportedActorId(null);
    if (!enabled || !targetDirectory || !sliceId || !draftPrototypeUrl) {
      setMeta(null);
      return;
    }
    const controller = new AbortController();
    void appStudioApi
      .getPrototypeMeta(targetDirectory, sliceId, controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) {
          setMeta(loaded);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setMeta(null);
        }
      });
    return () => {
      controller.abort();
    };
  }, [draftPrototypeUrl, enabled, previewReloadNonce, sliceId, targetDirectory]);

  const draftActors = React.useMemo<DraftPrototypeActor[]>(
    () =>
      (meta?.roles ?? []).map((entry) => ({
        actor_id: entry.actor_id,
        label: entry.label,
        role: entry.role,
        available: true,
        authenticated: entry.authenticated,
        landing_path: entry.landing_path ?? null,
      })),
    [meta?.roles],
  );

  const draftRoutes = React.useMemo<PreviewRouteOption[]>(() => {
    const labelByRole = new Map<string, string>();
    for (const actor of draftActors) {
      labelByRole.set(actor.actor_id.toLowerCase(), actor.label);
      labelByRole.set(actor.role.toLowerCase(), actor.label);
    }
    return (meta?.routes ?? []).map((entry) => {
      const normalized = normalizeRoutePath(entry.path);
      const roleLabels = entry.roles
        .map((roleId) => labelByRole.get(roleId.toLowerCase()) ?? roleId)
        .filter(Boolean);
      return {
        path: normalized,
        label: entry.label,
        source: normalized === '/' ? 'home' : 'detected',
        roles: entry.roles.length > 0 ? entry.roles : undefined,
        roleLabel: roleLabels.length > 0 ? roleLabels.join(' / ') : undefined,
      };
    });
  }, [draftActors, meta?.routes]);

  return {
    draftActors,
    draftRoutes,
    reportedActorId,
    setReportedActorId,
  };
}
