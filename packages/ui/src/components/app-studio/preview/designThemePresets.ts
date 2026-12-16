import type { DesignThemePreset } from './designThemePresetTypes';
import { DESIGN_THEME_PRESETS_BATCH_A } from './designThemePresetsBatchA';
import { DESIGN_THEME_PRESETS_BATCH_B } from './designThemePresetsBatchB';
import { DESIGN_THEME_PRESETS_BATCH_C } from './designThemePresetsBatchC';
import { buildDraftFromPreset, renderUnifiedThemeCss } from './themeTokenBridge';

export const DESIGN_THEME_PRESETS: readonly DesignThemePreset[] = [
  ...DESIGN_THEME_PRESETS_BATCH_A,
  ...DESIGN_THEME_PRESETS_BATCH_B,
  ...DESIGN_THEME_PRESETS_BATCH_C,
];

const PRESET_MAP = new Map<string, DesignThemePreset>(
  DESIGN_THEME_PRESETS.map((preset) => [preset.id, preset]),
);

export function getDesignThemePreset(id: string | null | undefined): DesignThemePreset | undefined {
  if (!id) return undefined;
  return PRESET_MAP.get(id);
}

export function resolveThemeCssText(
  presetId: string | null | undefined,
  serverTokensCss?: string | null,
): string {
  const preset = getDesignThemePreset(presetId);
  if (preset) {
    return renderUnifiedThemeCss(buildDraftFromPreset(preset), preset);
  }
  return serverTokensCss ?? '';
}
