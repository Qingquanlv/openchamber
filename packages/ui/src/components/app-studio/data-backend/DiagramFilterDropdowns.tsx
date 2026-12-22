import React from 'react';
import { Icon } from '@/components/icon/Icon';
import type { FeatureDiagramHubData } from '@/hooks/useAppStudioDataBackend';
import { cn } from '@/lib/utils';

export type DiagramActorOption = FeatureDiagramHubData['actors'][number];
export type DiagramFeatureOption = FeatureDiagramHubData['features'][number];

interface DiagramFilterDropdownsProps {
  actors: readonly DiagramActorOption[];
  selectedRoles: ReadonlySet<string>;
  onChangeSelectedRoles: (next: Set<string>) => void;
  features: readonly DiagramFeatureOption[];
  selectedFeatures: ReadonlySet<string>;
  onChangeSelectedFeatures: (next: Set<string>) => void;
}

export const DiagramFilterDropdowns: React.FC<DiagramFilterDropdownsProps> = ({
  actors,
  selectedRoles,
  onChangeSelectedRoles,
  features,
  selectedFeatures,
  onChangeSelectedFeatures,
}) => {
  const [openMenu, setOpenMenu] = React.useState<'role' | 'module' | null>(null);
  const [moduleSearch, setModuleSearch] = React.useState('');
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [openMenu]);

  const roleSummary = React.useMemo(() => {
    if (actors.length === 0) return '全部';
    const picked = actors.filter((a) => selectedRoles.has(a.actor_id));
    if (picked.length === 0 || picked.length === actors.length) return `全部 (${actors.length})`;
    if (picked.length <= 2) return picked.map((a) => a.label).join('、');
    return `${picked[0].label} 等 ${picked.length} 个`;
  }, [actors, selectedRoles]);

  const moduleSummary = React.useMemo(() => {
    if (features.length === 0) return '全部';
    const picked = features.filter((f) => selectedFeatures.has(f.feature_id));
    if (picked.length === 0 || picked.length === features.length) return `全部 (${features.length})`;
    if (picked.length <= 2) return picked.map((f) => f.title).join('、');
    return `${picked[0].title} 等 ${picked.length} 个`;
  }, [features, selectedFeatures]);

  const visibleFeatures = React.useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    if (!q) return features;
    return features.filter(
      (f) => f.title.toLowerCase().includes(q) || f.feature_id.toLowerCase().includes(q),
    );
  }, [features, moduleSearch]);

  const toggleRole = (actorId: string) => {
    const next = new Set(selectedRoles);
    if (next.has(actorId)) {
      if (next.size <= 1) return;
      next.delete(actorId);
    } else {
      next.add(actorId);
    }
    onChangeSelectedRoles(next);
  };

  const toggleFeature = (featureId: string) => {
    const next = new Set(selectedFeatures);
    if (next.has(featureId)) {
      if (next.size <= 1) return;
      next.delete(featureId);
    } else {
      next.add(featureId);
    }
    onChangeSelectedFeatures(next);
  };

  return (
    <div ref={containerRef} className="flex flex-wrap items-center gap-1.5">
      {actors.length > 0 ? (
        <div className="relative">
          <button
            type="button"
            data-diagram-role-trigger="true"
            aria-expanded={openMenu === 'role'}
            onClick={() => setOpenMenu((prev) => (prev === 'role' ? null : 'role'))}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border/70 bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/50 whitespace-nowrap"
          >
            <span className="font-mono text-[0.6875rem] text-muted-foreground">角色</span>
            <span className="max-w-[10rem] truncate font-semibold">{roleSummary}</span>
            <Icon name="arrow-down-s" className="size-3.5 shrink-0 text-muted-foreground" />
          </button>

          {openMenu === 'role' ? (
            <div
              data-diagram-role-menu="true"
              className="absolute start-0 z-40 mt-1.5 w-60 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-2 text-popover-foreground"
            >
              <div className="mb-1.5 flex items-center justify-between border-b border-border/60 px-1.5 pb-1.5 text-xs">
                <span className="font-semibold text-foreground">多选角色</span>
                <button
                  type="button"
                  data-diagram-role-select-all="true"
                  onClick={() => onChangeSelectedRoles(new Set(actors.map((a) => a.actor_id)))}
                  className="text-primary hover:underline"
                >
                  全选
                </button>
              </div>
              <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
                {actors.map((actor) => {
                  const checked = selectedRoles.has(actor.actor_id);
                  return (
                    <label
                      key={actor.actor_id}
                      data-diagram-role-option={actor.actor_id}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted/60"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRole(actor.actor_id)}
                          className="accent-[var(--primary)]"
                        />
                        <span className="truncate font-medium text-foreground">{actor.label}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[0.6875rem] text-muted-foreground">
                        {actor.role}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="relative">
        <button
          type="button"
          data-diagram-module-trigger="true"
          aria-expanded={openMenu === 'module'}
          onClick={() => setOpenMenu((prev) => (prev === 'module' ? null : 'module'))}
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border/70 bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/50 whitespace-nowrap"
        >
          <span className="font-mono text-[0.6875rem] text-muted-foreground">模块</span>
          <span className="max-w-[12rem] truncate font-semibold">{moduleSummary}</span>
          <Icon name="arrow-down-s" className="size-3.5 shrink-0 text-muted-foreground" />
        </button>

        {openMenu === 'module' ? (
          <div
            data-diagram-module-menu="true"
            className="absolute start-0 z-40 mt-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-2 text-popover-foreground"
          >
            <div className="mb-1.5">
              <input
                type="text"
                value={moduleSearch}
                onChange={(e) => setModuleSearch(e.target.value)}
                placeholder="搜索模块..."
                className="w-full rounded-md border border-border/70 bg-background px-2.5 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:border-foreground/60 focus:outline-none"
              />
            </div>
            <div className="mb-1.5 flex flex-wrap items-center gap-1 border-b border-border/60 pb-1.5 text-[0.6875rem]">
              <button
                type="button"
                data-diagram-module-preset="changed"
                onClick={() => {
                  const changed = features
                    .filter((f) => f.change !== 'existing')
                    .map((f) => f.feature_id);
                  if (changed.length > 0) onChangeSelectedFeatures(new Set(changed));
                }}
                className="rounded bg-muted/70 px-2 py-0.5 text-foreground hover:bg-muted"
              >
                仅本次改动
              </button>
              <button
                type="button"
                data-diagram-module-preset="with-cases"
                onClick={() => {
                  const withCases = features
                    .filter((f) => f.case_count > 0)
                    .map((f) => f.feature_id);
                  if (withCases.length > 0) onChangeSelectedFeatures(new Set(withCases));
                }}
                className="rounded bg-muted/70 px-2 py-0.5 text-foreground hover:bg-muted"
              >
                有用例
              </button>
              <button
                type="button"
                data-diagram-module-preset="all"
                onClick={() => onChangeSelectedFeatures(new Set(features.map((f) => f.feature_id)))}
                className="rounded bg-muted/70 px-2 py-0.5 text-foreground hover:bg-muted"
              >
                全选
              </button>
            </div>
            <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
              {visibleFeatures.length === 0 ? (
                <div className="px-2 py-3 text-center text-xs text-muted-foreground">无匹配模块</div>
              ) : (
                visibleFeatures.map((feat) => {
                  const checked = selectedFeatures.has(feat.feature_id);
                  const isChanged = feat.change !== 'existing';
                  return (
                    <label
                      key={feat.feature_id}
                      data-diagram-module-option={feat.feature_id}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted/60"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFeature(feat.feature_id)}
                          className="accent-[var(--primary)]"
                        />
                        <span
                          className={cn(
                            'size-1.5 shrink-0 rounded-full',
                            isChanged ? 'bg-amber-500' : 'bg-muted-foreground/40',
                          )}
                        />
                        <span className="truncate font-medium text-foreground">{feat.title}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                        {feat.route_ids.length} API · {feat.case_count}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
