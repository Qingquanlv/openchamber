import { cn } from '@/lib/utils';

export const studioSidebarRow = (selected = false): string => cn(
  'flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-start typography-ui-label',
  'pointer-coarse:min-h-11',
  selected
    ? 'oc-selected text-interactive-selection-foreground'
    : 'oc-title-rest hover:bg-interactive-hover/60 hover:text-foreground focus-visible:text-foreground',
);
