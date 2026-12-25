import React from 'react';
import { Icon } from '@/components/icon/Icon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { useI18n } from '@/lib/i18n';
import type { FeatureDiagramHubData } from '@/hooks/useAppStudioDataBackend';
import { cn } from '@/lib/utils';
import type { DiagramRole } from '../diagramRoles';

export type DiagramFeatureOption = FeatureDiagramHubData['features'][number];

interface DiagramFilterDropdownsProps {
  actors: readonly DiagramRole[];
  activeRole?: DiagramRole;
  onChangeRole: (role?: DiagramRole) => void;
  features: readonly DiagramFeatureOption[];
  selectedFeatures: ReadonlySet<string>;
  onChangeSelectedFeatures: (next: Set<string>) => void;
}

export const DiagramFilterDropdowns: React.FC<DiagramFilterDropdownsProps> = ({
  actors,
  activeRole,
  onChangeRole,
  features,
  selectedFeatures,
  onChangeSelectedFeatures,
}) => {
  const { t } = useI18n();
  const [moduleOpen, setModuleOpen] = React.useState(false);
  const [moduleSearch, setModuleSearch] = React.useState('');
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!moduleOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setModuleOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [moduleOpen]);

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
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {actors.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger
            data-diagram-role-trigger="true"
            className={cn(dropdownTriggerVariants(), 'max-w-full')}
          >
            <Icon name="user" className="size-3.5" />
            <span dir="auto" className="max-w-40 truncate">{activeRole?.label ?? t('studio.architecture.allRoles')}</span>
            {activeRole && !activeRole.previewActorId && (
              <span className="truncate typography-meta text-muted-foreground">{t('studio.architecture.designOnly')}</span>
            )}
            <Icon name="arrow-down-s" className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" data-diagram-role-menu="true" className="w-60">
            <DropdownMenuItem
              data-diagram-role-select-all="true"
              aria-current={!activeRole || undefined}
              onSelect={() => onChangeRole()}
            >
              <span className="me-auto">{t('studio.architecture.allRoles')}</span>
              {!activeRole && <Icon name="check" />}
            </DropdownMenuItem>
            {actors.map((actor) => (
              <DropdownMenuItem
                key={actor.actor_id}
                label={actor.label}
                data-diagram-role-option={actor.actor_id}
                aria-current={activeRole === actor || undefined}
                onSelect={() => onChangeRole(actor)}
              >
                <span dir="auto" className="truncate">{actor.label}</span>
                <span dir="auto" className="ms-auto max-w-1/2 truncate typography-meta text-muted-foreground">
                  {actor.previewActorId ? actor.role : t('studio.architecture.designOnly')}
                </span>
                {activeRole === actor && <Icon name="check" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <div ref={containerRef} className="relative min-w-0">
        <button
          type="button"
          data-diagram-module-trigger="true"
          disabled={!features.length}
          aria-expanded={moduleOpen}
          onClick={() => setModuleOpen((prev) => !prev)}
          className={cn(dropdownTriggerVariants(), 'max-w-full')}
        >
          <span className="font-mono typography-micro text-muted-foreground">模块</span>
          <span className="max-w-[12rem] truncate font-semibold">{moduleSummary}</span>
          <Icon name="arrow-down-s" className="size-3.5 shrink-0 text-muted-foreground" />
        </button>

        {moduleOpen ? (
          <div
            data-diagram-module-menu="true"
            className="absolute start-0 z-40 mt-1.5 w-72 max-w-[calc(100vw-2rem)] oc-glass-popover oc-glass-floating rounded-xl p-2 text-popover-foreground"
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
            <div className="mb-1.5 flex flex-wrap items-center gap-1 border-b border-edge-muted pb-1.5 typography-micro">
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
                            isChanged ? 'bg-[var(--status-warning)]' : 'bg-muted-foreground/40',
                          )}
                        />
                        <span className="truncate font-medium text-foreground">{feat.title}</span>
                      </span>
                      <span className="shrink-0 font-mono typography-micro text-muted-foreground tabular-nums">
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
