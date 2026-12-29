import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { useDesktopLayout } from '@/hooks/useAppStudioDesktop';

export const HostedDesktop = React.createContext(false);

export function useStudioDesktop(enabled: boolean) {
  const { t } = useI18n();
  const desktop = useDesktopLayout(enabled);
  const { active, wide, focused, folded, focusButton, widenButton, setLayout, layout, compose } = desktop;
  const composeLabel = t(folded ? 'studio.desktop.openComposer' : 'studio.desktop.compose');
  const foldLabel = t(folded ? 'studio.desktop.show' : 'studio.desktop.fold');
  const expandLabel = t(wide ? 'studio.desktop.restore' : 'studio.desktop.wide');
  const focusLabel = t(focused ? 'studio.desktop.exit' : 'studio.desktop.focus');
  return {
    ...desktop,
    focusControl: active && (
      <Button ref={focusButton} variant="ghost" size="icon" className="ds-stage-focus" title={focusLabel}
        aria-label={focusLabel} aria-pressed={focused} onClick={() => setLayout({ ...layout, focused: !focused })}>
        <Icon name={focused ? 'fullscreen-exit' : 'fullscreen'} />
      </Button>
    ),
    bar: active && (
      <div className="ds-chat-bar">
        <strong>{t('studio.desktop.chat')}</strong>
        <div className="contents" data-studio-conversations="" />
        <span className="ds-chat-loading" role="status">{t('studio.desktop.loading')}</span>
        <span className="ds-busy">{t('studio.desktop.busy')}</span>
        <span className="ds-busy ds-background" role="status">{t('studio.desktop.background')}</span>
        <Button variant="ghost" size="icon" className="ds-compose" title={composeLabel} aria-label={composeLabel} onClick={compose}>
          <Icon name="edit-box" />
          <span className="ds-draft">{t('studio.desktop.draft')}</span>
        </Button>
        <Button ref={widenButton} variant="ghost" size="icon" title={expandLabel} aria-label={expandLabel}
          aria-pressed={wide} onClick={() => setLayout({ ...layout, wide: !wide })}>
          <Icon name={wide ? 'layout-column' : 'expand-right'} />
        </Button>
        <Button variant="ghost" size="icon" title={foldLabel} aria-label={foldLabel}
          aria-expanded={!folded} onClick={() => setLayout({ ...layout, folded: !folded })}>
          <Icon name="layout-left" />
        </Button>
      </div>
    ),
  };
}
