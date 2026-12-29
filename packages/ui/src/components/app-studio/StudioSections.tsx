import type { ReactNode, Ref } from 'react';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { ScrollShadow, ScrollShadowBands } from '@/components/ui/ScrollShadow';
import { scrollTabsWithWheel } from '@/components/ui/tab-strip-wheel';
import { useActiveStageTabRef, useElementWidth } from '@/hooks/useAppStudioWorkspaceHooks';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface StudioSectionsProps<Id extends string> {
  kind: 'insights' | 'data-backend';
  label: string;
  items: readonly { id: Id; label: string; icon: IconName; count?: number; inactiveRef?: Ref<HTMLButtonElement> }[];
  activeId: Id;
  onSelect: (id: Id) => void;
  children: ReactNode;
}

export function StudioSections<Id extends string>({
  kind, label, items, activeId, onSelect, children,
}: StudioSectionsProps<Id>) {
  const { locale } = useI18n();
  const [ref, width] = useElementWidth<HTMLDivElement>();
  const vertical = width >= (kind === 'data-backend' ? 880 : 720);
  const orientation = vertical ? 'vertical' : 'horizontal';
  const activeTabRef = useActiveStageTabRef(activeId, width, locale, items.length);
  const insights = kind === 'insights';

  return (
    <div
      ref={ref}
      data-run-insights-pane={insights || undefined}
      data-data-backend-pane={!insights || undefined}
      className={cn(
        'flex h-full min-h-0 w-full min-w-0 overflow-hidden bg-background',
        insights ? '@container/insights' : '@container/data-backend',
        !vertical && 'flex-col',
      )}
    >
      <div className={cn('relative shrink-0', vertical ? 'min-h-0 border-e border-edge-muted' : 'min-w-0 border-b border-edge-muted')}>
        <ScrollShadow
          as="nav"
          role="tablist"
          aria-label={label}
          aria-orientation={orientation}
          data-run-insights-nav={insights || undefined}
          data-data-backend-nav={!insights || undefined}
          orientation={orientation}
          surface="var(--background)"
          onWheel={vertical ? undefined : scrollTabsWithWheel}
          className={cn(
            'scrollbar-none flex gap-0.5',
            vertical ? 'h-full flex-col overflow-y-auto p-2' : 'items-center overflow-x-auto px-2 py-1.5',
            vertical && 'w-40',
          )}
        >
          {items.map((item) => {
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                ref={active ? activeTabRef : item.inactiveRef}
                type="button"
                role="tab"
                aria-selected={active}
                title={item.label}
                data-run-insights-nav-item={insights ? item.id : undefined}
                data-data-backend-nav-item={insights ? undefined : item.id}
                onClick={() => onSelect(item.id)}
                className={cn(
                  'flex shrink-0 items-center whitespace-nowrap rounded-lg text-start transition-colors focus-visible:bg-interactive-hover',
                  vertical ? 'h-8 gap-2 px-2.5 typography-ui-label' : 'h-7 gap-1.5 px-2 typography-meta',
                  active ? 'bg-interactive-selection font-medium text-foreground' : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
                )}
              >
                <Icon name={item.icon} className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.count !== undefined && (
                  <span data-data-backend-nav-count={item.id} className="shrink-0 typography-micro text-muted-foreground tabular-nums">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </ScrollShadow>
        <ScrollShadowBands orientation={orientation} surface="var(--background)" size={16} />
      </div>
      {children}
    </div>
  );
}
