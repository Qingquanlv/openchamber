import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { handleDropdownNavigationKey, shouldDismissDropdown } from '@/components/ui/dropdown-navigation';
import { useDismissOnOutsideOrEscape } from '@/hooks/useAppStudioUiUtils';
import { isIMECompositionEvent } from '@/lib/ime';
import { cn } from '@/lib/utils';
import { normalizeRoutePath, type PreviewRouteOption } from './previewRoutes';

interface PreviewRouteComboboxProps {
  routeDraft: string;
  currentPath: string;
  options: readonly PreviewRouteOption[];
  onDraftChange: (value: string) => void;
  onSelectRoute: (normalizedPath: string) => void;
  onSubmitRoute: (event: React.FormEvent<HTMLFormElement>) => void;
  className?: string;
}

const SOURCE_BADGE_LABEL = {
  home: '首页',
  detected: '页面',
  live: '链接',
  visited: '最近',
} satisfies Record<PreviewRouteOption['source'], string>;

export const PreviewRouteCombobox: React.FC<PreviewRouteComboboxProps> = ({
  routeDraft,
  currentPath,
  options,
  onDraftChange,
  onSelectRoute,
  onSubmitRoute,
  className,
}) => {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  useDismissOnOutsideOrEscape(menuOpen, containerRef, () => setMenuOpen(false));

  const query = routeDraft === currentPath ? '' : routeDraft.trim().toLowerCase();
  const normalizedCurrent = normalizeRoutePath(currentPath);
  const filteredOptions = React.useMemo(() => {
    if (!query || query === normalizedCurrent.toLowerCase()) {
      return options;
    }
    return options.filter(
      (item) =>
        item.path.toLowerCase().includes(query) ||
        item.label.toLowerCase().includes(query) ||
        (item.roleLabel?.toLowerCase().includes(query) ?? false),
    );
  }, [normalizedCurrent, options, query]);

  const showCustomNavigate = React.useMemo(() => {
    if (!query) return false;
    const candidate = normalizeRoutePath(routeDraft);
    return !options.some((item) => item.path === candidate);
  }, [options, query, routeDraft]);

  const totalItems = filteredOptions.length + (showCustomNavigate ? 1 : 0);
  const safeActiveIndex = totalItems > 0 ? Math.min(activeIndex, totalItems - 1) : 0;

  const openMenu = () => {
    setActiveIndex(0);
    setMenuOpen(true);
  };

  const commitRoute = (path: string) => {
    setMenuOpen(false);
    onSelectRoute(normalizeRoutePath(path));
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (shouldDismissDropdown(event) && menuOpen) {
      event.preventDefault();
      setMenuOpen(false);
      return;
    }

    const step = (direction: 'ArrowDown' | 'ArrowUp') => {
      if (!menuOpen) {
        openMenu();
        return;
      }
      const total = filteredOptions.length + (showCustomNavigate ? 1 : 0);
      if (total <= 0) return;
      setActiveIndex((prev) =>
        direction === 'ArrowDown' ? (prev + 1) % total : (prev - 1 + total) % total,
      );
    };

    if (handleDropdownNavigationKey(event, step)) {
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      step(event.key);
      return;
    }
    if (event.key === 'Enter' && menuOpen && !isIMECompositionEvent(event)) {
      const selected = filteredOptions[safeActiveIndex];
      if (selected) {
        event.preventDefault();
        commitRoute(selected.path);
      }
    }
  };

  return (
    <div ref={containerRef} className={cn('relative flex min-w-0 flex-1 items-center', className)}>
      <form
        onSubmit={(event) => {
          setMenuOpen(false);
          onSubmitRoute(event);
        }}
        className="oc-raised oc-field flex h-7 w-full min-w-0 items-center rounded-lg ps-2 pe-1"
      >
        <Icon name="route" className="me-1.5 size-4 shrink-0 text-muted-foreground @max-[24rem]/preview:hidden" />
        <input
          ref={inputRef}
          type="text"
          dir="ltr"
          value={routeDraft}
          onChange={(event) => {
            onDraftChange(event.target.value);
            setActiveIndex(0);
            if (!menuOpen) openMenu();
          }}
          onKeyDown={handleKeyDown}
          data-preview-route-input="true"
          role="combobox"
          aria-expanded={menuOpen}
          aria-autocomplete="list"
          aria-label="预览路由地址"
          placeholder="/"
          className="h-full w-full min-w-0 bg-transparent font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none"
        />
        <button
          type="button"
          data-preview-route-dropdown-trigger="true"
          aria-label="展开页面路由列表"
          aria-expanded={menuOpen}
          onClick={() => {
            if (menuOpen) {
              setMenuOpen(false);
            } else {
              openMenu();
              inputRef.current?.focus();
            }
          }}
          className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground"
        >
          <Icon
            name="arrow-down-s"
            className={cn('size-3.5 transition-transform', menuOpen && 'rotate-180')}
          />
        </button>
      </form>

      {menuOpen ? (
        <div
          role="listbox"
          aria-label="可切换页面路由"
          data-preview-route-menu="true"
          className="oc-glass-popover oc-glass-floating absolute inset-s-0 top-full z-40 mt-1 max-h-72 w-full min-w-[min(13rem,calc(100cqw-2rem))] max-w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-lg p-1"
        >
          <div className="px-2 py-1 text-[0.6875rem] font-medium text-muted-foreground">
            页面路由 ({options.length})
          </div>
          {filteredOptions.length === 0 && !showCustomNavigate ? (
            <div className="px-2 py-2 text-xs text-muted-foreground">未匹配到路由</div>
          ) : (
            filteredOptions.map((item, idx) => {
              const isCurrent = item.path === normalizedCurrent;
              const isHighlighted = idx === safeActiveIndex;
              return (
                <button
                  key={item.path}
                  type="button"
                  role="option"
                  aria-selected={isCurrent}
                  data-preview-route-option={item.path}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => commitRoute(item.path)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-start text-xs transition-colors',
                    isCurrent
                      ? 'bg-interactive-selection font-medium text-foreground'
                      : isHighlighted
                        ? 'bg-interactive-hover text-foreground'
                        : 'text-foreground hover:bg-interactive-hover',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Icon
                      name={isCurrent ? 'check' : 'route'}
                      className={cn(
                        'size-3.5 shrink-0',
                        isCurrent ? 'text-foreground' : 'text-muted-foreground',
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span dir="ltr" className="max-w-[9rem] truncate font-mono text-[0.6875rem] text-muted-foreground">
                      {item.path}
                    </span>
                    <span className="rounded bg-muted px-1 py-0.5 text-[0.625rem] text-muted-foreground">
                      {item.roleLabel || SOURCE_BADGE_LABEL[item.source]}
                    </span>
                  </span>
                </button>
              );
            })
          )}
          {showCustomNavigate ? (
            <button
              type="button"
              role="option"
              aria-selected={false}
              data-preview-route-custom="true"
              onClick={() => commitRoute(routeDraft)}
              className={cn(
                'mt-0.5 flex w-full items-center gap-1.5 rounded-md border-t border-edge-muted px-2 py-1.5 text-start text-xs text-foreground transition-colors hover:bg-interactive-hover',
                safeActiveIndex === filteredOptions.length && 'bg-interactive-hover',
              )}
            >
              <Icon name="arrow-right-s" className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">
                前往 <span dir="ltr" className="font-mono">{normalizeRoutePath(routeDraft)}</span>
              </span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
