import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useDismissOnOutsideOrEscape } from '@/hooks/useAppStudioPreviewBridge';
import { cn } from '@/lib/utils';
import type { PreviewViewportMode } from '@/stores/appStudioStageHelpers';
import { DESIGN_THEME_PRESETS } from './designThemePresets';
import { PreviewRouteCombobox } from './PreviewRouteCombobox';
import { PreviewThemePopover } from './PreviewThemePopover';
import { normalizeRoutePath, type PreviewRouteOption } from './previewRoutes';
import type {
  ThemeColorMode,
  ThemeCustomizerDraft,
  ThemeFontPresetId,
} from './themeTokenBridge';

interface PreviewActorItem {
  actor_id: string;
  label: string;
  role: string;
}

interface PreviewToolbarProps {
  standalone: boolean;
  compactToolbar: boolean;
  ultraCompactToolbar: boolean;
  previewPickMode: boolean;
  previewDrawMode: boolean;
  previewViewport: PreviewViewportMode;
  previewCustomWidth: number | null;
  previewPath: string;
  routeDraft: string;
  routeOptions: readonly PreviewRouteOption[];
  actors: readonly PreviewActorItem[];
  activeActorLabel: string;
  selectedActorId: string | null;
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
  compactToolbar,
  ultraCompactToolbar,
  previewPickMode,
  previewDrawMode,
  previewViewport,
  previewCustomWidth,
  previewPath,
  routeDraft,
  routeOptions,
  actors,
  activeActorLabel,
  selectedActorId,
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
  const [roleMenuOpen, setRoleMenuOpen] = React.useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = React.useState(false);
  const [portPopoverOpen, setPortPopoverOpen] = React.useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);

  const roleMenuRef = React.useRef<HTMLDivElement | null>(null);
  const themeMenuRef = React.useRef<HTMLDivElement | null>(null);
  const portMenuRef = React.useRef<HTMLDivElement | null>(null);
  const moreMenuRef = React.useRef<HTMLDivElement | null>(null);

  useDismissOnOutsideOrEscape(roleMenuOpen, roleMenuRef, () => setRoleMenuOpen(false));
  useDismissOnOutsideOrEscape(themeMenuOpen, themeMenuRef, () => setThemeMenuOpen(false));
  useDismissOnOutsideOrEscape(portPopoverOpen, portMenuRef, () => setPortPopoverOpen(false));
  useDismissOnOutsideOrEscape(moreMenuOpen, moreMenuRef, () => setMoreMenuOpen(false));

  const closeAllMenus = () => {
    setRoleMenuOpen(false);
    setThemeMenuOpen(false);
    setPortPopoverOpen(false);
    setMoreMenuOpen(false);
  };

  return (
    <div
      data-preview-toolbar="true"
      className={cn(
        'relative z-20 flex min-w-0 flex-nowrap items-center gap-1.5',
        ultraCompactToolbar && 'justify-end',
        standalone
          ? 'shrink-0 border-b border-edge-muted bg-background px-2.5 py-1.5'
          : 'flex-1',
      )}
    >
      {!ultraCompactToolbar ? (
        <>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-preview-pick-toggle="true"
            aria-pressed={previewPickMode}
            title="点选页面元素"
            onClick={onTogglePickMode}
            className={cn(
              'h-7 shrink-0 gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors',
              previewPickMode
                ? 'oc-raised bg-interactive-selection text-foreground hover:bg-interactive-selection'
                : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
            )}
          >
            <Icon
              name="focus-3"
              className={cn('size-3.5 shrink-0', previewPickMode ? 'text-foreground' : 'text-muted-foreground')}
            />
            <span className={cn(compactToolbar && 'sr-only')}>点选</span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            data-preview-draw-toggle="true"
            aria-pressed={previewDrawMode}
            title="画布圈选标注并截图"
            onClick={onToggleDrawMode}
            className={cn(
              'h-7 shrink-0 gap-1 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors',
              previewDrawMode
                ? 'oc-raised bg-interactive-selection text-foreground hover:bg-interactive-selection'
                : 'text-muted-foreground hover:bg-interactive-hover hover:text-foreground',
            )}
          >
            <Icon
              name="pencil"
              className={cn('size-3.5 shrink-0', previewDrawMode ? 'text-foreground' : 'text-muted-foreground')}
            />
            <span className={cn(compactToolbar && 'sr-only')}>标注</span>
          </Button>

          <div className="oc-recessed inline-flex shrink-0 items-center gap-0.5 rounded-md p-0.5">
            <button
              type="button"
              aria-label="桌面视口"
              title="桌面视口（全宽）"
              aria-pressed={previewViewport === 'desktop'}
              data-preview-viewport="desktop"
              onClick={() => onSelectViewport('desktop')}
              className={cn(
                'inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors',
                previewViewport === 'desktop'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon name="computer" className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="平板视口"
              title="平板视口（768px）"
              aria-pressed={previewViewport === 'tablet'}
              data-preview-viewport="tablet"
              onClick={() => onSelectViewport('tablet')}
              className={cn(
                'inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors',
                previewViewport === 'tablet'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon name="window" className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="手机视口"
              title="手机视口（390px）"
              aria-pressed={previewViewport === 'mobile'}
              data-preview-viewport="mobile"
              onClick={() => onSelectViewport('mobile')}
              className={cn(
                'inline-flex h-6 items-center justify-center rounded px-1.5 text-xs transition-colors',
                previewViewport === 'mobile'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon name="smartphone" className="size-3.5" />
            </button>
            {previewViewport === 'custom' && previewCustomWidth ? (
              <button
                type="button"
                data-preview-viewport-width-badge="true"
                title="自定义视口宽度，点击恢复全宽"
                onClick={() => onSelectViewport('desktop')}
                className="oc-raised inline-flex h-6 items-center justify-center rounded px-1.5 font-mono text-[0.625rem] text-foreground"
              >
                {previewCustomWidth}px
              </button>
            ) : null}
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="刷新预览"
            title="刷新预览"
            data-preview-refresh="true"
            onClick={onRefresh}
            className="h-7 w-7 shrink-0"
          >
            <Icon name="refresh" className="size-3.5" />
          </Button>

          <PreviewRouteCombobox
            routeDraft={routeDraft}
            currentPath={previewPath}
            options={routeOptions}
            onDraftChange={onRouteDraftChange}
            onSelectRoute={onSelectRoute}
            onSubmitRoute={onSubmitRoute}
            onOpen={closeAllMenus}
            className="min-w-[4.5rem] max-w-[20rem]"
          />
        </>
      ) : null}

      {!ultraCompactToolbar ? (
        <div ref={themeMenuRef} className="relative shrink-0">
          <Button
            type="button"
            size={compactToolbar ? 'icon' : 'sm'}
            variant={compactToolbar ? 'ghost' : 'outline'}
            title="主题与 Design Tokens"
            aria-label="主题与 Design Tokens"
            data-preview-theme-trigger="true"
            aria-expanded={themeMenuOpen}
            onClick={() => {
              setRoleMenuOpen(false);
              setPortPopoverOpen(false);
              setMoreMenuOpen(false);
              setThemeMenuOpen((prev) => !prev);
            }}
            className={cn(
              'h-7 shrink-0 whitespace-nowrap text-xs',
              compactToolbar ? 'w-7 px-0 text-muted-foreground hover:text-foreground' : 'gap-1 px-2',
            )}
          >
            <Icon name="palette" className="size-3.5 shrink-0" />
            {!compactToolbar ? (
              <>
                <span>主题</span>
                <Icon name="arrow-down-s" className="size-3 shrink-0 text-muted-foreground" />
              </>
            ) : null}
          </Button>
          {themeMenuOpen ? (
            <PreviewThemePopover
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
          ) : null}
        </div>
      ) : null}

      {compactToolbar || ultraCompactToolbar ? (
        <div ref={moreMenuRef} className="relative shrink-0">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="更多预览设置"
            title="预览控制、角色、主题与端口"
            aria-expanded={moreMenuOpen}
            data-preview-more-trigger="true"
            onClick={() => {
              setRoleMenuOpen(false);
              setThemeMenuOpen(false);
              setPortPopoverOpen(false);
              setMoreMenuOpen((prev) => !prev);
            }}
            className="h-7 w-7 shrink-0"
          >
            <Icon name="more-fill" className="size-3.5" />
          </Button>
          {moreMenuOpen ? (
            <div
              role="menu"
              data-preview-more-menu="true"
              className="oc-glass-popover oc-glass-floating absolute inset-e-0 top-full z-40 mt-1 flex w-64 max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-lg p-2.5"
            >
              {ultraCompactToolbar ? (
                <div className="flex flex-col gap-2 border-b border-edge-muted pb-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-preview-pick-toggle="true"
                      aria-pressed={previewPickMode}
                      onClick={() => {
                        onTogglePickMode();
                        setMoreMenuOpen(false);
                      }}
                      className={cn(
                        'h-7 gap-1 px-2 text-xs',
                        previewPickMode && 'bg-interactive-selection text-foreground',
                      )}
                    >
                      <Icon name="focus-3" className="size-3.5" />
                      <span>点选</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      data-preview-draw-toggle="true"
                      aria-pressed={previewDrawMode}
                      onClick={() => {
                        onToggleDrawMode();
                        setMoreMenuOpen(false);
                      }}
                      className={cn(
                        'h-7 gap-1 px-2 text-xs',
                        previewDrawMode && 'bg-interactive-selection text-foreground',
                      )}
                    >
                      <Icon name="pencil" className="size-3.5" />
                      <span>标注</span>
                    </Button>
                    <div className="oc-recessed inline-flex items-center gap-0.5 rounded-md p-0.5">
                      <button
                        type="button"
                        aria-label="桌面视口"
                        aria-pressed={previewViewport === 'desktop'}
                        onClick={() => onSelectViewport('desktop')}
                        className={cn(
                          'inline-flex h-6 items-center justify-center rounded px-1.5 text-xs',
                          previewViewport === 'desktop' ? 'oc-raised text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        <Icon name="computer" className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="平板视口"
                        aria-pressed={previewViewport === 'tablet'}
                        onClick={() => onSelectViewport('tablet')}
                        className={cn(
                          'inline-flex h-6 items-center justify-center rounded px-1.5 text-xs',
                          previewViewport === 'tablet' ? 'oc-raised text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        <Icon name="window" className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="手机视口"
                        aria-pressed={previewViewport === 'mobile'}
                        onClick={() => onSelectViewport('mobile')}
                        className={cn(
                          'inline-flex h-6 items-center justify-center rounded px-1.5 text-xs',
                          previewViewport === 'mobile' ? 'oc-raised text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        <Icon name="smartphone" className="size-3.5" />
                      </button>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label="刷新预览"
                      onClick={() => {
                        onRefresh();
                        setMoreMenuOpen(false);
                      }}
                      className="h-7 w-7 shrink-0"
                    >
                      <Icon name="refresh" className="size-3.5" />
                    </Button>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <div className="text-[0.6875rem] font-medium text-muted-foreground">页面路由</div>
                    {routeOptions.slice(0, 6).map((opt) => (
                      <button
                        key={opt.path}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onSelectRoute(opt.path);
                        }}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-start text-xs hover:bg-interactive-hover',
                          normalizeRoutePath(previewPath) === opt.path && 'bg-interactive-selection font-medium',
                        )}
                      >
                        <span className="truncate">{opt.label}</span>
                        <span dir="ltr" className="truncate font-mono text-[0.6875rem] text-muted-foreground">
                          {opt.path}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div>
                <div className="mb-1 text-[0.6875rem] font-medium text-muted-foreground">预览角色</div>
                <div className="flex flex-col gap-0.5">
                  {actors.map((actor) => (
                    <button
                      key={actor.actor_id}
                      type="button"
                      role="menuitem"
                      data-preview-role-option={actor.actor_id}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onSelectActor(actor.actor_id);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-start text-xs transition-colors hover:bg-interactive-hover',
                        selectedActorId === actor.actor_id && 'bg-interactive-selection font-medium',
                      )}
                    >
                      <span className="truncate">{actor.label}</span>
                      <span className="shrink-0 text-[0.625rem] text-muted-foreground">{actor.role}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-edge-muted pt-2">
                <div className="mb-1 text-[0.6875rem] font-medium text-muted-foreground">设计主题</div>
                <div className="max-h-36 overflow-y-auto">
                  {DESIGN_THEME_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      role="menuitem"
                      data-preview-theme-option={preset.id}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        onSelectTheme(preset.id);
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 rounded px-2 py-1 text-start text-xs transition-colors hover:bg-interactive-hover',
                        themeDraft.presetId === preset.id && 'bg-interactive-selection font-medium',
                      )}
                    >
                      <span
                        className="size-3 shrink-0 rounded-full border border-border/70"
                        style={{ backgroundColor: preset.tokens['--accent'] ?? 'var(--primary)' }}
                      />
                      <span className="min-w-0 flex-1 truncate">{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <form
                onSubmit={(event) => {
                  setMoreMenuOpen(false);
                  onConnectPort(event);
                }}
                className="border-t border-edge-muted pt-2"
              >
                <div className="mb-1 text-[0.6875rem] font-medium text-muted-foreground">
                  本地开发端口 {matchedPort ? `(已连 :${matchedPort})` : ''}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    value={previewPortInput}
                    onChange={(event) => onPortInputChange(event.target.value)}
                    aria-label="前端开发服务端口"
                    className="oc-raised oc-field h-7 min-w-0 flex-1 rounded px-2 font-mono text-xs"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={previewTargetRegistering}
                    className="h-7 shrink-0 whitespace-nowrap px-2 text-xs"
                  >
                    连接
                  </Button>
                </div>
              </form>

              <button
                type="button"
                role="menuitem"
                data-preview-open-external="true"
                onClick={() => {
                  setMoreMenuOpen(false);
                  window.open(iframeSrc, '_blank', 'noopener,noreferrer');
                }}
                className="flex w-full items-center gap-1.5 rounded border-t border-edge-muted px-2 pt-2 pb-1 text-start text-xs text-foreground transition-colors hover:bg-interactive-hover"
              >
                <Icon name="external-link" className="size-3.5 shrink-0 text-muted-foreground" />
                <span>在新标签页打开预览</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div ref={roleMenuRef} className="relative shrink-0">
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-preview-role-trigger="true"
              aria-expanded={roleMenuOpen}
              onClick={() => {
                setThemeMenuOpen(false);
                setPortPopoverOpen(false);
                setMoreMenuOpen(false);
                setRoleMenuOpen((prev) => !prev);
              }}
              className="h-7 shrink-0 gap-1 whitespace-nowrap px-2 text-xs"
            >
              <Icon name="user" className="size-3.5 shrink-0" />
              <span className="max-w-[6rem] truncate">{activeActorLabel}</span>
              <Icon name="arrow-down-s" className="size-3 shrink-0 text-muted-foreground" />
            </Button>
            {roleMenuOpen ? (
              <div
                role="menu"
                data-preview-role-menu="true"
                className="oc-glass-popover oc-glass-floating absolute inset-e-0 top-full z-40 mt-1 w-52 rounded-lg p-1"
              >
                {actors.map((actor) => (
                  <button
                    key={actor.actor_id}
                    type="button"
                    role="menuitem"
                    data-preview-role-option={actor.actor_id}
                    onClick={() => {
                      setRoleMenuOpen(false);
                      onSelectActor(actor.actor_id);
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-start text-xs transition-colors hover:bg-interactive-hover',
                      selectedActorId === actor.actor_id && 'bg-interactive-selection font-medium',
                    )}
                  >
                    <span className="truncate">{actor.label}</span>
                    <span className="shrink-0 text-[0.625rem] text-muted-foreground">{actor.role}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div ref={portMenuRef} className="relative shrink-0">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-preview-port-trigger="true"
              onClick={() => {
                setRoleMenuOpen(false);
                setThemeMenuOpen(false);
                setMoreMenuOpen(false);
                setPortPopoverOpen((prev) => !prev);
              }}
              className="h-7 shrink-0 whitespace-nowrap px-2 font-mono text-[0.6875rem] text-muted-foreground"
            >
              {matchedPort ? `:${matchedPort}` : '端口'}
            </Button>
            {portPopoverOpen ? (
              <form
                onSubmit={(event) => {
                  setPortPopoverOpen(false);
                  onConnectPort(event);
                }}
                className="oc-glass-popover oc-glass-floating absolute inset-e-0 top-full z-40 mt-1 flex w-48 items-center gap-1.5 rounded-lg p-2"
              >
                <input
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  value={previewPortInput}
                  onChange={(event) => onPortInputChange(event.target.value)}
                  aria-label="前端开发服务端口"
                  className="oc-raised oc-field h-7 min-w-0 flex-1 rounded px-2 font-mono text-xs"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={previewTargetRegistering}
                  className="h-7 shrink-0 whitespace-nowrap px-2 text-xs"
                >
                  连接
                </Button>
              </form>
            ) : null}
          </div>

          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="在新标签页打开预览"
            title="在新标签页打开预览"
            data-preview-open-external="true"
            onClick={() => window.open(iframeSrc, '_blank', 'noopener,noreferrer')}
            className="h-7 w-7 shrink-0"
          >
            <Icon name="external-link" className="size-3.5" />
          </Button>
        </>
      )}
    </div>
  );
};
