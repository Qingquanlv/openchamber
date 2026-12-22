import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  getPresetPreviewSwatches,
  THEME_FONT_PRESETS,
  THEME_QUICK_ACCENTS,
  THEME_RADIUS_OPTIONS,
  type StudioThemePresetSummary,
  type ThemeColorMode,
  type ThemeCustomizerDraft,
  type ThemeFontPresetId,
} from './themeTokenBridge';

interface PreviewThemePopoverProps {
  presets: readonly StudioThemePresetSummary[];
  draft: ThemeCustomizerDraft;
  saving: boolean;
  saveStatus: { ok: boolean; message: string } | null;
  canPersistCss: boolean;
  onSelectPreset: (presetId: string) => void;
  onChangeMode: (mode: ThemeColorMode) => void;
  onChangeAccent: (hex: string) => void;
  onChangeRadius: (radiusPx: number) => void;
  onChangeFont: (fontPreset: ThemeFontPresetId) => void;
  onPersistToCss: () => void;
  onReset: () => void;
}

export const PreviewThemePopover: React.FC<PreviewThemePopoverProps> = ({
  presets,
  draft,
  saving,
  saveStatus,
  canPersistCss,
  onSelectPreset,
  onChangeMode,
  onChangeAccent,
  onChangeRadius,
  onChangeFont,
  onPersistToCss,
  onReset,
}) => {
  return (
    <div
      role="dialog"
      aria-label="可视化主题与 Token 配置"
      data-preview-theme-menu="true"
      className="oc-glass-popover oc-glass-floating absolute inset-e-0 top-full z-40 mt-1 flex max-h-[75dvh] w-80 max-w-[calc(100vw-2rem)] flex-col gap-3 overflow-y-auto rounded-xl p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">主题与 Design Tokens</span>
        <div className="flex items-center gap-1">
          <div className="oc-recessed inline-flex items-center gap-0.5 rounded-md p-0.5">
            <button
              type="button"
              data-theme-mode="light"
              aria-pressed={draft.mode === 'light'}
              onClick={() => onChangeMode('light')}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded px-2 text-[0.6875rem] font-medium transition-colors',
                draft.mode === 'light'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon name="sun" className="size-3" />
              <span>浅色</span>
            </button>
            <button
              type="button"
              data-theme-mode="dark"
              aria-pressed={draft.mode === 'dark'}
              onClick={() => onChangeMode('dark')}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded px-2 text-[0.6875rem] font-medium transition-colors',
                draft.mode === 'dark'
                  ? 'oc-raised text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon name="moon" className="size-3" />
              <span>深色</span>
            </button>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onReset}
            title="恢复默认样式"
            className="h-6 px-1.5 text-[0.6875rem] text-muted-foreground hover:text-foreground"
          >
            重置
          </Button>
        </div>
      </div>

      <div>
        <div className="mb-1.5 text-[0.6875rem] font-medium text-muted-foreground">
          {presets.length > 0 ? `风格预设（${presets.length} 套）` : '风格预设'}
        </div>
        {presets.length > 0 ? (
          <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto pe-0.5">
            {presets.map((preset) => {
              const swatches = getPresetPreviewSwatches(preset);
              const active = draft.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-preview-theme-option={preset.id}
                  onClick={() => onSelectPreset(preset.id)}
                  className={cn(
                    'flex flex-col gap-1.5 rounded-lg border p-2 text-start transition-colors',
                    active
                      ? 'border-primary bg-interactive-selection'
                      : 'border-border/60 bg-background/60 hover:bg-interactive-hover',
                  )}
                >
                  <div className="flex h-3 w-full overflow-hidden rounded border border-border/50">
                    {swatches.map((color, idx) => (
                      <span
                        key={`${preset.id}-${idx}`}
                        className="h-full flex-1"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[0.6875rem] font-medium text-foreground">
                      {preset.name}
                    </span>
                    {active ? <Icon name="check" className="size-3 shrink-0 text-primary" /> : null}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-border/60 px-2.5 py-2 text-[0.6875rem] text-muted-foreground">
            正在从 FDA Studio 加载主题预设...
          </div>
        )}
      </div>

      <div className="space-y-2.5 border-t border-edge-muted pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.6875rem] font-medium text-muted-foreground">主色</span>
          <div className="flex items-center gap-1.5">
            {THEME_QUICK_ACCENTS.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`主色 ${hex}`}
                onClick={() => onChangeAccent(hex)}
                className={cn(
                  'size-4 rounded-full border transition-transform',
                  draft.accentColor.toLowerCase() === hex.toLowerCase()
                    ? 'scale-110 border-foreground ring-1 ring-foreground/40'
                    : 'border-border/70',
                )}
                style={{ backgroundColor: hex }}
              />
            ))}
            <label className="relative inline-flex h-6 cursor-pointer items-center gap-1 rounded border border-border/70 bg-background px-1.5 font-mono text-[0.625rem] text-foreground">
              <input
                type="color"
                aria-label="自定义主色"
                data-theme-accent-input="true"
                value={draft.accentColor}
                onChange={(event) => onChangeAccent(event.target.value)}
                className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
              />
              <span dir="ltr">{draft.accentColor}</span>
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.6875rem] font-medium text-muted-foreground">圆角</span>
          <div className="oc-recessed inline-flex items-center gap-0.5 rounded-md p-0.5">
            {THEME_RADIUS_OPTIONS.map((px) => (
              <button
                key={px}
                type="button"
                data-theme-radius={px}
                aria-pressed={draft.radiusPx === px}
                onClick={() => onChangeRadius(px)}
                className={cn(
                  'h-6 rounded px-2 font-mono text-[0.6875rem] transition-colors',
                  draft.radiusPx === px
                    ? 'oc-raised font-medium text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {px}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.6875rem] font-medium text-muted-foreground">字体</span>
          <div className="oc-recessed inline-flex items-center gap-0.5 rounded-md p-0.5">
            {THEME_FONT_PRESETS.map((font) => (
              <button
                key={font.id}
                type="button"
                data-theme-font={font.id}
                aria-pressed={draft.fontPreset === font.id}
                onClick={() => onChangeFont(font.id)}
                className={cn(
                  'h-6 rounded px-1.5 text-[0.6875rem] transition-colors',
                  draft.fontPreset === font.id
                    ? 'oc-raised font-medium text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {font.label.slice(0, 2)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 border-t border-edge-muted pt-2.5">
        <Button
          type="button"
          size="sm"
          data-theme-persist-css="true"
          disabled={!canPersistCss || saving}
          onClick={onPersistToCss}
          className="h-7 w-full gap-1.5 text-xs"
        >
          <Icon name="save-3" className="size-3.5" />
          <span>{saving ? '正在写入项目 CSS...' : '写入项目 CSS（持久化）'}</span>
        </Button>
        {saveStatus ? (
          <p
            data-theme-save-status="true"
            className={cn(
              'text-[0.6875rem]',
              saveStatus.ok ? 'text-[var(--status-success)]' : 'text-destructive',
            )}
          >
            {saveStatus.message}
          </p>
        ) : null}
      </div>
    </div>
  );
};
