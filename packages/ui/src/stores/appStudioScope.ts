import { normalizeStudioRoutePath } from '@/lib/app-studio/appStudioUtils';
import { normalizeStudioDirectory, type ProjectRequirementGroup } from '@/components/app-studio/sidebar/projectRequirementModel';

export type StudioRequirementSelection = { projectId: string; sessionId: string; scope: string };

export function scopeKeyFor(targetDirectory: string | null, sliceId: string | null): string {
  const normalizedDir = targetDirectory ? normalizeStudioDirectory(targetDirectory) || targetDirectory : '';
  if (sliceId) {
    return normalizedDir ? `${normalizedDir}::slice:${sliceId}` : `slice:${sliceId}`;
  }
  return normalizedDir ? `dir:${normalizedDir}` : 'global';
}

export function normalizePreviewPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return '/';
  return trimmed.startsWith('/') ? trimmed : normalizeStudioRoutePath(trimmed);
}

export function findSelectedRequirement(
  selection: StudioRequirementSelection | null,
  currentSessionId: string | null | undefined,
  groups: readonly ProjectRequirementGroup[],
) {
  if (!selection || selection.sessionId !== currentSessionId) return;
  const group = groups.find((item) => item.projectId === selection.projectId);
  return group && [...group.activeRequirements, ...group.archivedRequirements].find((item) =>
    item.sessionId === currentSessionId && scopeKeyFor(item.worktreeDir, item.sliceId) === selection.scope,
  );
}
