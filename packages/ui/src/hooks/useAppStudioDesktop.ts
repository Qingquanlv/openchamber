import React from 'react';
import { isRightToLeft, useI18n } from '@/lib/i18n';

export function hasDesktopLayout() {
  return Boolean(globalThis.document?.head.querySelector('meta[name="app-studio-desktop"][content="1"]'));
}

function navigateStudioTabs(event: React.KeyboardEvent<HTMLDivElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
  if (!(event.target instanceof Element)) return;
  const selector = '[data-stage-tab], [data-run-insights-nav-item], [data-data-backend-nav-item], [data-tests-family-tab]';
  const tab = event.target.closest<HTMLElement>(selector);
  const group = tab?.closest('[role="tablist"]');
  if (!tab || !group || !event.currentTarget.contains(group)) return;
  const vertical = group.getAttribute('aria-orientation') === 'vertical';
  const previous = vertical ? 'ArrowUp' : 'ArrowLeft';
  const next = vertical ? 'ArrowDown' : 'ArrowRight';
  if (!['Home', 'End', previous, next].includes(event.key)) return;
  const items = Array.from(group.querySelectorAll<HTMLElement>(selector)).filter(
    item => !item.matches(':disabled, [aria-disabled="true"]') && item.getClientRects().length,
  );
  const current = items.indexOf(tab);
  if (current < 0) return;
  event.preventDefault();
  const delta = (event.key === next ? 1 : -1) * (!vertical && isRightToLeft(tab) ? -1 : 1);
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
    (current + delta + items.length) % items.length;
  items[index].focus({ preventScroll: true });
  items[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const composerActions = [
  '[data-tests-ai-fix]', '[data-preview-ai-fix-btn]', '[data-stage-cta-kind="generate-architecture"]',
  '[data-stage-cta-kind="generate-code"]', '[data-table-attach-chat]', '[data-table-column-attach]',
  '[data-openapi-attach-chat]', '[data-component-attach-chat]', '[data-draw-attach-btn]',
].join(',');

const layouts = new WeakMap<Document, { wide: boolean; folded: boolean; focused: boolean }>();

export function useDesktopLayout(enabled: boolean) {
  const { locale } = useI18n();
  const [media] = React.useState(() => hasDesktopLayout() ? window.matchMedia('(min-width: 900px)') : null);
  const [matches, setMatches] = React.useState(media?.matches);
  const [layout, setLayout] = React.useState(() => (enabled && layouts.get(document)) ||
    { wide: false, folded: false, focused: false });
  const { wide, focused, folded } = layout;
  const active = enabled && Boolean(matches);
  const focusAfterReveal = React.useRef(false);
  const chat = React.useRef<HTMLDivElement>(null);
  const stage = React.useRef<HTMLDivElement>(null);
  const focusButton = React.useRef<HTMLButtonElement>(null);
  const widenButton = React.useRef<HTMLButtonElement>(null);
  const mode = focused ? 'focus' : folded ? 'folded' : wide ? 'wide' : undefined;
  const compactBelow = locale.startsWith('zh') ? 580 : 700;

  React.useEffect(() => {
    if (!media) return;
    const sync = () => setMatches(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [media]);

  const focusComposer = () => {
    chat.current?.querySelector<HTMLElement>('[data-chat-input] [contenteditable="true"], textarea[data-chat-input]')?.focus();
  };
  React.useLayoutEffect(() => {
    if (enabled) layouts.set(document, layout);
    if (focusAfterReveal.current) {
      focusAfterReveal.current = false;
      focusComposer();
    }
  }, [enabled, layout]);

  React.useLayoutEffect(() => {
    const pane = chat.current;
    const shell = stage.current;
    const split = pane?.parentElement;
    const widen = widenButton.current;
    if (!active || !pane || !shell || !split || !widen) return;
    const measure = () => {
      const width = split.clientWidth;
      widen.hidden = !mode && width > 0 && pane.offsetWidth + 12 > Math.min(width * 0.6, width - 420);
      pane.toggleAttribute('data-ds-narrow-chat', pane.clientWidth > 0 && pane.clientWidth < 448);
      shell.toggleAttribute('data-ds-compact', shell.clientWidth > 0 && shell.clientWidth < compactBelow);
    };
    const observer = new ResizeObserver(measure);
    for (const element of [split, pane, shell]) observer.observe(element);
    measure();
    return () => {
      observer.disconnect();
      pane.removeAttribute('data-ds-narrow-chat');
      shell.removeAttribute('data-ds-compact');
    };
  }, [active, compactBelow, mode]);

  React.useEffect(() => {
    if (!active || !focused) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || !(event.target instanceof Element)) return;
      if (event.target !== document.body && !stage.current?.contains(event.target)) return;
      if (event.target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [aria-expanded="true"][aria-haspopup]') ||
          document.querySelector('[role="menu"], [role="dialog"], [role="listbox"], [popover]:popover-open')) return;
      event.preventDefault();
      event.stopPropagation();
      setLayout(prev => ({ ...prev, focused: false }));
      focusButton.current?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [active, focused]);

  const reveal = () => setLayout(prev => ({ ...prev, folded: false, focused: false }));
  const compose = () => {
    if (!folded) return focusComposer();
    focusAfterReveal.current = true;
    reveal();
  };
  const showComposer = (event: React.MouseEvent) => {
    if ((folded || focused) && event.target instanceof Element && event.target.closest(composerActions)) reveal();
  };
  return {
    active, chat, stage, mode: active ? mode : undefined,
    onClick: active ? showComposer : undefined,
    onKeyDown: active ? navigateStudioTabs : undefined,
    wide, focused, folded, focusButton, widenButton, setLayout, layout, compose,
  };
}

export function usePreviewSize(frame: React.RefObject<HTMLDivElement | null>) {
  const badge = React.useRef<HTMLSpanElement>(null);
  const [size, setSize] = React.useState({ full: '', visible: '' });
  React.useLayoutEffect(() => {
    const element = frame.current;
    const toolbar = badge.current?.parentElement;
    if (!element || !toolbar) return;
    const measure = () => {
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      const compact = width ? `${width} px` : '';
      const full = width && height ? `${width} × ${height} px` : compact;
      const visible = toolbar.clientWidth >= 768 ? full : compact;
      setSize(prev => prev.full === full && prev.visible === visible ? prev : { full, visible });
    };
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    resize.observe(toolbar);
    measure();
    return () => resize.disconnect();
  }, [frame]);
  return { size, badge };
}
