import { Popover } from '@base-ui/react/popover';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { PopupOverlayScrollbar } from '@/components/ui/AttachedOverlayScrollbar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { usePopupScrollerRef } from '@/components/ui/popup-scroller-ref';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { PreviewViewportMode } from '@/stores/appStudioStageHelpers';
import { StageMoreMenu } from '../StageMoreMenu';
import { PreviewRouteCombobox } from './PreviewRouteCombobox';
import { PreviewThemePopover } from './PreviewThemePopover';
import type { PreviewRouteOption } from './previewRoutes';
import type {
  StudioThemePresetSummary,
  ThemeColorMode,
  ThemeCustomizerDraft,
  ThemeFontPresetId,
} from './themeTokenBridge';

const VIEWPORTS = [
  { id: 'desktop', icon: 'computer', labelKey: 'studio.preview.desktop', width: null },
  { id: 'tablet', icon: 'window', labelKey: 'studio.preview.tablet', width: 768 },
  { id: 'mobile', icon: 'smartphone', labelKey: 'studio.preview.mobile', width: 390 },
] as const;

const toolButtonClass = 'rounded-lg text-muted-foreground aria-pressed:bg-interactive-selection aria-pressed:text-foreground @max-[32rem]/preview:size-7 @max-[32rem]/preview:has-[>svg]:px-0';

interface PreviewActorItem {
  actor_id: string;
  label: string;
  role: string;
  available: boolean;
}

interface PreviewToolbarProps {
  standalone: boolean;
  drawerTarget?: string | null;
  compactToolbar: boolean;
  previewPickMode: boolean;
  previewDrawMode: boolean;
  previewViewport: PreviewViewportMode;
  previewCustomWidth: number | null;
  previewPath: string;
  routeDraft: string;
  routeOptions: readonly PreviewRouteOption[];
  actors: readonly PreviewActorItem[];
  selectedActorId: string | null;
  themePresets: readonly StudioThemePresetSummary[];
  themeDraft: ThemeCustomizerDraft;
  themeSaving: boolean;
  themeSaveStatus: { ok: boolean; message: string } | null;
  canPersistThemeCss: boolean;
  matchedPort: number | null;
  previewPortInput: string;
  previewTargetRegistering: boolean;
  iframeSrc: string;
  onTogglePickMode: () => void;
  onToggleDrawMode: () => void;
  onSelectViewport: (viewport: PreviewViewportMode) => void;
  onRefresh: () => void;
  onRouteDraftChange: (value: string) => void;
  onSelectRoute: (path: string) => void;
  onSubmitRoute: (event: React.FormEvent<HTMLFormElement>) => void;
  onSelectActor: (actorId: string) => void;
  onSelectTheme: (presetId: string) => void;
  onChangeThemeMode: (mode: ThemeColorMode) => void;
  onChangeThemeAccent: (hex: string) => void;
  onChangeThemeRadius: (radiusPx: number) => void;
  onChangeThemeFont: (fontPreset: ThemeFontPresetId) => void;
  onPersistThemeCss: () => void;
  onResetTheme: () => void;
  onPortInputChange: (value: string) => void;
  onConnectPort: (event: React.FormEvent<HTMLFormElement>) => void;
}

export const PreviewToolbar: React.FC<PreviewToolbarProps> = ({
  standalone,
  drawerTarget,
  compactToolbar,
  previewPickMode,
  previewDrawMode,
  previewViewport,
  previewCustomWidth,
  previewPath,
  routeDraft,
  routeOptions,
  actors,
  selectedActorId,
  themePresets,
  themeDraft,
  themeSaving,
  themeSaveStatus,
  canPersistThemeCss,
  matchedPort,
  previewPortInput,
  previewTargetRegistering,
  iframeSrc,
  onTogglePickMode,
  onToggleDrawMode,
  onSelectViewport,
  onRefresh,
  onRouteDraftChange,
  onSelectRoute,
  onSubmitRoute,
  onSelectActor,
  onSelectTheme,
  onChangeThemeMode,
  onChangeThemeAccent,
  onChangeThemeRadius,
  onChangeThemeFont,
  onPersistThemeCss,
  onResetTheme,
  onPortInputChange,
  onConnectPort,
}) => {
  const { t } = useI18n();
  const [panel, setPanel] = React.useState<'theme' | 'port' | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const [popup, popupRef] = usePopupScrollerRef<HTMLDivElement>(undefined);
  const activeActor = actors.find((actor) => actor.actor_id === selectedActorId);

  const openExternal = () => window.open(iframeSrc, '_blank', 'noopener,noreferrer');
  const tools = [
    { id: 'pick', icon: 'focus-3', label: t('studio.preview.pick'), active: previewPickMode, toggle: onTogglePickMode },
    { id: 'draw', icon: 'pencil', label: t('studio.preview.draw'), active: previewDrawMode, toggle: onToggleDrawMode },
  ] as const;

  const menu = (
    <StageMoreMenu targetDirectory={drawerTarget} triggerRef={triggerRef} panelOpen={panel !== null}>
      {compactToolbar && (
        <>
          {VIEWPORTS.map(({ id, icon, labelKey }) => (
            <DropdownMenuItem key={id} data-preview-viewport={id} onSelect={() => onSelectViewport(id)}>
              <Icon name={icon} />
              {t(labelKey)}
              {previewViewport === id && <Icon name="check" className="ms-auto" />}
            </DropdownMenuItem>
          ))}
          {tools.map(({ id, icon, label, active, toggle }) => (
            <DropdownMenuItem key={id} onSelect={toggle}>
              <Icon name={icon} />
              {label}
              {active && <Icon name="check" className="ms-auto" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem data-preview-open-external="true" onSelect={openExternal}>
            <Icon name="external-link" />
            {t('studio.preview.open')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuItem data-preview-theme-trigger="true" onSelect={() => setPanel('theme')}>
        <Icon name="palette" />
        {t('studio.preview.theme')}
      </DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger data-preview-role-trigger="true">
          <Icon name="user" />
          <span className="shrink-0">{t('studio.preview.role')}</span>
          {activeActor && (
            <span dir="auto" className="ms-auto truncate typography-meta text-muted-foreground">{activeActor.label}</span>
          )}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent data-preview-role-menu="true" className="w-60">
          {actors.map((actor) => (
            <DropdownMenuItem
              key={actor.actor_id}
              label={actor.label}
              data-preview-role-option={actor.actor_id}
              disabled={!actor.available}
              aria-current={selectedActorId === actor.actor_id || undefined}
              onSelect={() => onSelectActor(actor.actor_id)}
            >
              <span dir="auto" className="truncate">{actor.label}</span>
              <span dir="auto" className="ms-auto max-w-1/2 truncate typography-meta text-muted-foreground">
                {actor.available ? actor.role : t('common.unavailable')}
              </span>
              {selectedActorId === actor.actor_id && <Icon name="check" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuItem data-preview-port-trigger="true" onSelect={() => setPanel('port')}>
        <Icon name="server" />
        {t('studio.preview.port')}
        {matchedPort && <span dir="ltr" className="ms-auto font-mono typography-meta text-muted-foreground">:{matchedPort}</span>}
      </DropdownMenuItem>
    </StageMoreMenu>
  );

  return (
    <>
      {!standalone && menu}
      <div
        data-preview-toolbar="true"
        className={cn(
          '@container/preview col-span-full flex min-w-0 shrink-0 items-center gap-1',
          standalone && 'border-b border-edge-muted bg-background px-2.5 py-1.5',
        )}
      >
        <Button
          size="icon"
          variant="ghost"
          aria-label={t('contextPanel.preview.actions.reload')}
          title={t('contextPanel.preview.actions.reload')}
          data-preview-refresh="true"
          onClick={onRefresh}
          className="oc-quiet-icon size-7 rounded-lg"
        >
          <Icon name="refresh" />
        </Button>
        <PreviewRouteCombobox
          routeDraft={routeDraft}
          currentPath={previewPath}
          options={routeOptions}
          onDraftChange={onRouteDraftChange}
          onSelectRoute={onSelectRoute}
          onSubmitRoute={onSubmitRoute}
          className="me-0.5 @min-[32rem]/preview:me-2"
        />
        {!compactToolbar && (
          <>
            <div className="oc-recessed inline-flex shrink-0 items-center gap-0.5 rounded-lg p-0.5">
              {VIEWPORTS.map(({ id, icon, labelKey, width }) => (
                <button
                  key={id}
                  type="button"
                  aria-label={t(labelKey)}
                  title={width ? `${t(labelKey)} (${width}px)` : t(labelKey)}
                  aria-pressed={previewViewport === id}
                  data-preview-viewport={id}
                  onClick={() => onSelectViewport(id)}
                  className={cn(
                    'inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:bg-interactive-hover aria-pressed:text-foreground @min-[26rem]/preview:w-7',
                    previewViewport === id && 'oc-raised',
                    id === 'desktop' && previewViewport === 'custom' && '@max-[26rem]/preview:hidden',
                  )}
                >
                  <Icon name={icon} className="size-4" />
                </button>
              ))}
              {previewViewport === 'custom' && previewCustomWidth && (
                <button
                  type="button"
                  data-preview-viewport-width-badge="true"
                  title={t('studio.preview.fullWidth')}
                  onClick={() => onSelectViewport('desktop')}
                  className="oc-raised inline-flex h-6 items-center rounded-md px-1 font-mono typography-micro"
                  dir="ltr"
                >
                  {previewCustomWidth}px
                </button>
              )}
            </div>

            {tools.map(({ id, icon, label, active, toggle }) => (
              <Button
                key={id}
                variant="ghost"
                size="sm"
                data-preview-pick-toggle={id === 'pick' || undefined}
                data-preview-draw-toggle={id === 'draw' || undefined}
                aria-pressed={active}
                title={label}
                onClick={toggle}
                className={toolButtonClass}
              >
                <Icon name={icon} />
                <span className="@max-[32rem]/preview:sr-only">{label}</span>
              </Button>
            ))}
            <Button
              size="icon"
              variant="ghost"
              aria-label={t('studio.preview.open')}
              title={t('studio.preview.open')}
              data-preview-open-external="true"
              onClick={openExternal}
              className="oc-quiet-icon size-7 rounded-lg"
            >
              <Icon name="external-link" />
            </Button>
          </>
        )}
        {standalone && menu}
      </div>

      <Popover.Root open={panel !== null} onOpenChange={(open) => { if (!open) setPanel(null); }}>
        <Popover.Portal>
          <Popover.Positioner anchor={triggerRef} align="end" sideOffset={4} className="z-50">
            <Popover.Popup
              ref={popupRef}
              aria-label={panel === 'theme' ? t('studio.preview.theme') : t('studio.preview.port')}
              className={cn(dropdownMenuPopupClass, 'overlay-scrollbar-target overflow-y-auto p-0')}
              finalFocus={triggerRef}
            >
              {panel === 'theme' ? (
                <PreviewThemePopover
                  presets={themePresets}
                  draft={themeDraft}
                  saving={themeSaving}
                  saveStatus={themeSaveStatus}
                  canPersistCss={canPersistThemeCss}
                  onSelectPreset={onSelectTheme}
                  onChangeMode={onChangeThemeMode}
                  onChangeAccent={onChangeThemeAccent}
                  onChangeRadius={onChangeThemeRadius}
                  onChangeFont={onChangeThemeFont}
                  onPersistToCss={onPersistThemeCss}
                  onReset={onResetTheme}
                />
              ) : panel === 'port' ? (
                <form
                  data-preview-port-form="true"
                  onSubmit={(event) => {
                    setPanel(null);
                    onConnectPort(event);
                  }}
                  className="flex w-56 items-end gap-2 p-3"
                >
                  <label className="flex min-w-0 flex-1 flex-col gap-1.5 typography-ui-label">
                    {t('studio.preview.port')}
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      value={previewPortInput}
                      onChange={(event) => onPortInputChange(event.target.value)}
                      className="oc-raised oc-field h-7 min-w-0 rounded-md px-2 font-mono text-xs"
                    />
                  </label>
                  <Button type="submit" size="sm" disabled={previewTargetRegistering}>
                    {t('desktopHostSwitcher.actions.connect')}
                  </Button>
                </form>
              ) : null}
            </Popover.Popup>
            <PopupOverlayScrollbar scroller={popup} />
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
};
