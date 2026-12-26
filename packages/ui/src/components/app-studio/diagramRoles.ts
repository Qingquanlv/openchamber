import type { FeatureDiagramHubData } from '@/hooks/useAppStudioDataBackend';
import type { PreviewAuthData } from '@/stores/appStudioStageHelpers';

type DiagramActor = FeatureDiagramHubData['actors'][number];
type Account = PreviewAuthData['actors'][number];

export function diagramRoleId(role: string) {
  const id = role.trim().toLowerCase();
  if (!id || id === 'anonymous' || id === 'anon' || id === 'none') return 'guest';
  return id === 'superuser_account' ? 'superuser' : id;
}

function previewBinding(actor: DiagramActor, accounts: readonly Account[], draftMode: boolean) {
  if (draftMode) return actor.actor_id;
  if (actor.preview_available !== undefined || actor.preview_actor_id !== undefined) {
    return actor.preview_available === true ? actor.preview_actor_id || undefined : undefined;
  }
  const matches = accounts.filter((a) => a.available && diagramRoleId(a.role) === actor.actor_id);
  return matches.length === 1 ? matches[0].actor_id : undefined;
}

export function diagramRoles(
  data: FeatureDiagramHubData | null,
  accounts: readonly Account[] | null = [],
  draftMode = false,
) {
  const actors = new Map<string, DiagramActor>();
  for (const actor of data?.actors ?? []) actors.set(actor.actor_id, actor);
  for (const item of data?.cases ?? []) {
    const id = diagramRoleId(item.auth_actor);
    if (!actors.has(id)) actors.set(id, { actor_id: id, role: id, label: id });
  }
  return Array.from(actors.values(), (actor) => ({
    ...actor,
    previewActorId: accounts ? previewBinding(actor, accounts, draftMode) : undefined,
  }));
}

export type DiagramRole = ReturnType<typeof diagramRoles>[number];

export function scopeDiagram(data: FeatureDiagramHubData | null, role: DiagramRole | undefined) {
  const features = data?.features ?? [];
  const cases = data?.cases ?? [];
  const edges = data?.role_module_edges ?? [];
  if (!role) return { features, cases, edges };

  const roleCases = cases.filter((item) => diagramRoleId(item.auth_actor) === role.actor_id);
  const roleEdges = edges.filter((edge) => edge.actor_id === role.actor_id);
  const routes = new Map<string, Set<string>>();
  const counts = new Map<string, number>();
  const declared = new Map(roleEdges
    .filter((edge) => edge.declared_routes?.length)
    .map((edge) => [edge.feature_id, edge.declared_routes]));
  for (const item of [...roleEdges, ...roleCases]) {
    const paths = routes.get(item.feature_id) ?? new Set<string>();
    if (item.ui_route) paths.add(item.ui_route.replace(/^ui-route:/, ''));
    routes.set(item.feature_id, paths);
  }
  for (const item of roleCases) counts.set(item.feature_id, (counts.get(item.feature_id) ?? 0) + 1);
  return {
    features: features.flatMap((feature) => {
      const paths = routes.get(feature.feature_id);
      if (!paths) return [];
      const api = declared.get(feature.feature_id);
      return [{
        ...feature,
        route_ids: api ? api.map((route) => route.route_id) : feature.route_ids,
        ui_routes: Array.from(paths),
        case_count: counts.get(feature.feature_id) ?? 0,
      }];
    }),
    cases: roleCases,
    edges: roleEdges,
  };
}
