import { HostedDesktop } from '../host/HostedDesktop';
import { PreviewSize } from './PreviewViewport';
import { Popover } from '@base-ui/react/popover';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { PopupOverlayScrollbar } from '@/components/ui/AttachedOverlayScrollbar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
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

const toolButtonClass = 'min-w-7 shrink rounded-lg text-muted-foreground aria-pressed:bg-interactive-selection aria-pressed:text-foreground @max-[40rem]/preview:size-7 @max-[40rem]/preview:has-[>svg]:px-0';
const settingButtonClass = 'min-w-7 shrink rounded-lg text-muted-foreground data-[popup-open]:bg-interactive-selection data-[popup-open]:text-foreground @max-[32rem]/preview:size-7 @max-[32rem]/preview:has-[>svg]:px-0';
const roleButtonClass = 'min-w-7 shrink-0 rounded-lg text-muted-foreground data-[popup-open]:bg-interactive-selection data-[popup-open]:text-foreground @max-[22rem]/preview:size-7 @max-[22rem]/preview:has-[>svg]:px-0';

interface PreviewActorItem {
  actor_id: string;
  label: string;
  role: string;
  available: boolean;
}

interface PreviewToolbarProps {
  frame: React.RefObject<HTMLDivElement | null>;
  standalone: boolean;
  drawerTarget?: string | null;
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
  iframeSrc: string;
  onTogglePickMode: () => void;
  onToggleDrawMode: () => void;
  onSelectViewport: (viewport: PreviewViewportMode) => void;
  onRefresh: () => void;
  onRouteDraftChange: (value: string) => void;
  onSelectRoute: (path: string) => void;
  onSubmitRoute: (event: React.FormEvent<HTMLFormElement>) => void;
  onSelectActor: (actorId: string) => void;
  onOpenActors: () => void;
  onSelectTheme: (presetId: string) => void;
  onChangeThemeMode: (mode: ThemeColorMode) => void;
  onChangeThemeAccent: (hex: string) => void;
  onChangeThemeRadius: (radiusPx: number) => void;
  onChangeThemeFont: (fontPreset: ThemeFontPresetId) => void;
  onPersistThemeCss: () => void;
  onResetTheme: () => void;
}

export const PreviewToolbar: React.FC<PreviewToolbarProps> = ({
  standalone,
  frame,
  drawerTarget,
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
  iframeSrc,
  onTogglePickMode,
  onToggleDrawMode,
  onSelectViewport,
  onRefresh,
  onRouteDraftChange,
  onSelectRoute,
  onSubmitRoute,
  onSelectActor,
  onOpenActors,
  onSelectTheme,
  onChangeThemeMode,
  onChangeThemeAccent,
  onChangeThemeRadius,
  onChangeThemeFont,
  onPersistThemeCss,
  onResetTheme,
}) => {
  const { t } = useI18n();
  const desktop = React.useContext(HostedDesktop);
  const [popup, popupRef] = usePopupScrollerRef<HTMLDivElement>(undefined);
  const activeActor = actors.find((actor) => actor.actor_id === selectedActorId);

  const openExternal = () => window.open(iframeSrc, '_blank', 'noopener,noreferrer');
  const tools = [
    { id: 'pick', icon: 'focus-3', label: t('studio.preview.pick'), active: previewPickMode, toggle: onTogglePickMode },
    { id: 'draw', icon: 'pencil', label: t('studio.preview.draw'), active: previewDrawMode, toggle: onToggleDrawMode },
  ] as const;

  const menu = <StageMoreMenu targetDirectory={drawerTarget} />;
  const viewport = VIEWPORTS.find(({ id }) => id === previewViewport) ?? VIEWPORTS[0];
  const viewportLabel = previewViewport === 'custom' && previewCustomWidth ? `${previewCustomWidth}px` : t(viewport.labelKey);
  const roleLabel = t('studio.preview.role');
  const themeLabel = t('studio.preview.theme');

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
          className="me-0.5 @min-[32rem]/preview:me-2 @min-[32rem]/preview:min-w-24"
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            data-preview-viewport-trigger="true"
            aria-label={viewportLabel}
            title={viewportLabel}
            className="oc-recessed inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-foreground @min-[26rem]/preview:hidden"
          >
            <Icon name={viewport.icon} className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {VIEWPORTS.map(({ id, icon, labelKey }) => (
              <DropdownMenuItem key={id} data-preview-viewport={id} onSelect={() => onSelectViewport(id)}>
                <Icon name={icon} />
                {t(labelKey)}
                {previewViewport === id && <Icon name="check" className="ms-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="oc-recessed hidden shrink-0 items-center gap-0.5 rounded-lg p-0.5 @min-[26rem]/preview:inline-flex">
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
                'inline-flex h-6 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:bg-interactive-hover aria-pressed:text-foreground',
                previewViewport === id && 'oc-raised',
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
            <span className="truncate @max-[40rem]/preview:sr-only">{label}</span>
          </Button>
        ))}

        <Popover.Root>
          <Popover.Trigger
            render={<Button variant="ghost" size="sm" className={settingButtonClass} />}
            data-preview-theme-trigger="true"
            title={themeLabel}
          >
            <Icon name="palette" />
            <span className="truncate @max-[32rem]/preview:sr-only">{themeLabel}</span>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Positioner align="end" sideOffset={4} className="z-50">
              <Popover.Popup
                ref={popupRef}
                aria-label={themeLabel}
                className={cn(dropdownMenuPopupClass, 'overlay-scrollbar-target overflow-y-auto p-0')}
              >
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
              </Popover.Popup>
              <PopupOverlayScrollbar scroller={popup} />
            </Popover.Positioner>
          </Popover.Portal>
        </Popover.Root>
        <DropdownMenu onOpenChange={(open) => { if (open) onOpenActors(); }}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              data-preview-role-trigger="true"
              aria-label={roleLabel}
              aria-description={activeActor?.label}
              title={activeActor ? `${roleLabel} · ${activeActor.label}` : roleLabel}
              className={roleButtonClass}
            >
              <Icon name="user" />
              <span dir="auto" className="max-w-28 truncate @max-[22rem]/preview:sr-only">{activeActor?.label || roleLabel}</span>
              <Icon name="arrow-down-s" className="size-3.5 @max-[22rem]/preview:hidden" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" data-preview-role-menu="true" className="w-60">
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
          </DropdownMenuContent>
        </DropdownMenu>

        {desktop && <PreviewSize frame={frame} />}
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
        {standalone && menu}
      </div>
    </>
  );
};
