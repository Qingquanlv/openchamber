import React from 'react';
import { normalizeStudioDirectory } from '@/components/app-studio/sidebar/projectRequirementModel';
import type { RequirementSliceItemV1 } from '@/lib/app-studio/apiClient';
import { useAppStudioStore } from '@/stores/useAppStudioStore';
import { useProjectsStore } from '@/stores/useProjectsStore';

export interface EffectiveStudioScope {
  activeProjectPath: string | null;
  activeSliceId: string | null;
  normalizedTargetDirectory: string | null;
  projectActiveSlices: RequirementSliceItemV1[];
  fallbackSlice: RequirementSliceItemV1 | null;
  effectiveSliceId: string | null;
  effectiveTargetDirectory: string | null;
}

/**
 * Resolves the effective App Studio target directory and slice ID.
 * When viewing a project-root chat session (`activeSliceId === null`) while the
 * project has active FDA slice(s), automatically falls back to the active slice
 * worktree so Architecture, Insights, Data/Backend, Tests, and Code views stay
 * in sync with the live requirement instead of showing empty/stale root state.
 */
export function useEffectiveStudioScope(
  preferredFallbackSliceId?: string | null,
  fallbackProjectDir?: string | null,
): EffectiveStudioScope {
  const activeTargetDirectory = useAppStudioStore((state) => state.activeTargetDirectory);
  const activeSliceId = useAppStudioStore((state) => state.activeSliceId);
  const activeProjectId = useAppStudioStore((state) => state.activeProjectId);
  const requirementsByProject = useAppStudioStore((state) => state.requirementsByProject);
  const activeProjectPath = useProjectsStore((state) => {
    const project = activeProjectId
      ? state.projects.find((item) => item.id === activeProjectId)
      : null;
    return project?.path ? normalizeStudioDirectory(project.path) || project.path : null;
  });

  const normalizedTargetDirectory = React.useMemo(() => {
    const raw = activeTargetDirectory ?? fallbackProjectDir ?? null;
    return raw ? normalizeStudioDirectory(raw) || raw : null;
  }, [activeTargetDirectory, fallbackProjectDir]);

  const projectActiveSlices = React.useMemo(() => {
    if (!normalizedTargetDirectory) return [];
    const tree =
      requirementsByProject[normalizedTargetDirectory]
      ?? (activeProjectPath && activeProjectPath === normalizedTargetDirectory
        ? requirementsByProject[activeProjectPath]
        : undefined);
    return tree?.active ?? [];
  }, [activeProjectPath, normalizedTargetDirectory, requirementsByProject]);

  const fallbackSlice = React.useMemo(() => {
    if (!normalizedTargetDirectory || activeSliceId || projectActiveSlices.length === 0) return null;
    if (preferredFallbackSliceId) {
      const matched = projectActiveSlices.find(
        (item) => item.slice_id === preferredFallbackSliceId,
      );
      if (matched) return matched;
    }
    return projectActiveSlices[0] ?? null;
  }, [activeSliceId, normalizedTargetDirectory, preferredFallbackSliceId, projectActiveSlices]);

  const effectiveSliceId = activeSliceId ?? fallbackSlice?.slice_id ?? null;
  const effectiveTargetDirectory = activeSliceId
    ? normalizedTargetDirectory
    : fallbackSlice
      ? normalizeStudioDirectory(fallbackSlice.worktree_dir) || fallbackSlice.worktree_dir
      : normalizedTargetDirectory;

  return {
    activeProjectPath,
    activeSliceId,
    normalizedTargetDirectory,
    projectActiveSlices,
    fallbackSlice,
    effectiveSliceId,
    effectiveTargetDirectory,
  };
}
