import type { DesignThemePreset } from './designThemePresetTypes';
import { DESIGN_THEME_PRESETS_BATCH_A } from './designThemePresetsBatchA';
import { DESIGN_THEME_PRESETS_BATCH_B } from './designThemePresetsBatchB';
import { DESIGN_THEME_PRESETS_BATCH_C } from './designThemePresetsBatchC';

export type { DesignThemePreset };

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

export function renderThemeTokensCss(tokens: { [token: string]: string }): string {
  const declarations = Object.entries(tokens)
    .filter(([key, value]) => key.startsWith('--') && value.length > 0)
    .map(([key, value]) => `  ${key}: ${value};`);
  return `:root {\n${declarations.join('\n')}\n}\n`;
}

export function resolveThemeCssText(
  presetId: string | null | undefined,
  serverTokensCss?: string | null,
): string {
  const preset = getDesignThemePreset(presetId);
  if (preset) {
    return renderThemeTokensCss(preset.tokens);
  }
  return serverTokensCss ?? '';
}
