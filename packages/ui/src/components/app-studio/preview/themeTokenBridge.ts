export type ThemeColorMode = 'light' | 'dark';
export type ThemeFontPresetId = 'system' | 'geometric' | 'editorial' | 'mono';

export interface StudioThemePresetSummary {
  id: string;
  name: string;
  category: string;
  description: string;
  accent: string;
  bg: string;
  fg: string;
}

export interface ThemeCustomizerDraft {
  presetId: string | null;
  mode: ThemeColorMode;
  accentColor: string;
  radiusPx: number;
  fontPreset: ThemeFontPresetId;
}

export interface ThemeFontPresetOption {
  id: ThemeFontPresetId;
  label: string;
  sans: string;
  display: string;
  mono: string;
}

export const THEME_FONT_PRESETS: readonly ThemeFontPresetOption[] = [
  {
    id: 'system',
    label: '系统无衬线',
    sans: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif',
    display: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", sans-serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  },
  {
    id: 'geometric',
    label: '现代几何',
    sans: '"Plus Jakarta Sans", "Inter", "PingFang SC", system-ui, sans-serif',
    display: '"Space Grotesk", "Plus Jakarta Sans", "PingFang SC", sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  },
  {
    id: 'editorial',
    label: '编辑衬线',
    sans: '"Inter", "PingFang SC", system-ui, sans-serif',
    display: '"Playfair Display", Georgia, "Noto Serif SC", serif',
    mono: '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace',
  },
  {
    id: 'mono',
    label: '等宽技术',
    sans: '"IBM Plex Sans", "Inter", "PingFang SC", sans-serif',
    display: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  },
];

export const THEME_RADIUS_OPTIONS: readonly number[] = [0, 4, 8, 12, 16];

export const THEME_QUICK_ACCENTS: readonly string[] = [
  '#2563eb',
  '#7c3aed',
  '#059669',
  '#ea580c',
  '#e11d48',
  '#111827',
];

function parseHexRgb(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(cleaned)) {
    const r = Number.parseInt(cleaned[0] + cleaned[0], 16);
    const g = Number.parseInt(cleaned[1] + cleaned[1], 16);
    const b = Number.parseInt(cleaned[2] + cleaned[2], 16);
    return [r, g, b];
  }
  if (/^[0-9a-f]{6}$/i.test(cleaned)) {
    const r = Number.parseInt(cleaned.slice(0, 2), 16);
    const g = Number.parseInt(cleaned.slice(2, 4), 16);
    const b = Number.parseInt(cleaned.slice(4, 6), 16);
    return [r, g, b];
  }
  return null;
}

export function normalizeHexColor(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const rgb = parseHexRgb(raw);
  if (!rgb) return fallback;
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

function relativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 1;
  const linear = rgb.map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function contrastForegroundHex(bgHex: string): string {
  return relativeLuminance(bgHex) > 0.45 ? '#111827' : '#ffffff';
}

export function detectPresetColorMode(preset: StudioThemePresetSummary | undefined): ThemeColorMode {
  const bg = preset?.bg;
  if (!bg) return 'light';
  return relativeLuminance(bg) < 0.25 ? 'dark' : 'light';
}

export function buildDraftFromPreset(preset: StudioThemePresetSummary | undefined): ThemeCustomizerDraft {
  return {
    presetId: preset?.id ?? null,
    mode: detectPresetColorMode(preset),
    accentColor: normalizeHexColor(preset?.accent, '#2563eb'),
    radiusPx: 8,
    fontPreset: 'system',
  };
}

export function getPresetPreviewSwatches(preset: StudioThemePresetSummary): [string, string, string, string] {
  const bg = normalizeHexColor(preset.bg, '#ffffff');
  const fg = normalizeHexColor(preset.fg, '#18181b');
  const accent = normalizeHexColor(preset.accent, '#2563eb');
  const surface = relativeLuminance(bg) < 0.25 ? '#16181d' : '#f5f5f5';
  return [bg, surface, fg, accent];
}

export function renderUnifiedThemeCss(
  draft: ThemeCustomizerDraft,
  preset?: StudioThemePresetSummary,
): string {
  const presetMode = detectPresetColorMode(preset);
  const usePresetSurfaces = Boolean(preset) && presetMode === draft.mode;

  const background = usePresetSurfaces
    ? normalizeHexColor(preset?.bg, draft.mode === 'dark' ? '#0b0c0e' : '#ffffff')
    : draft.mode === 'dark'
      ? '#0b0c0e'
      : '#ffffff';
  const surface = draft.mode === 'dark' ? '#16181d' : '#f5f5f4';
  const foreground = usePresetSurfaces
    ? normalizeHexColor(preset?.fg, draft.mode === 'dark' ? '#f5f5f4' : '#18181b')
    : draft.mode === 'dark'
      ? '#f5f5f4'
      : '#18181b';
  const mutedForeground = draft.mode === 'dark' ? '#a1a1aa' : '#71717a';
  const border = draft.mode === 'dark' ? '#27272a' : '#e4e4e7';
  const primary = normalizeHexColor(draft.accentColor, '#2563eb');
  const primaryForeground = contrastForegroundHex(primary);
  const font = THEME_FONT_PRESETS.find((item) => item.id === draft.fontPreset) ?? THEME_FONT_PRESETS[0];

  const radiusSm = Math.max(0, Math.round(draft.radiusPx * 0.67));
  const radiusLg = Math.round(draft.radiusPx * 1.5);

  const declarations = [
    `  color-scheme: ${draft.mode};`,
    `  --background: ${background};`,
    `  --foreground: ${foreground};`,
    `  --card: ${surface};`,
    `  --card-foreground: ${foreground};`,
    `  --popover: ${surface};`,
    `  --popover-foreground: ${foreground};`,
    `  --primary: ${primary};`,
    `  --primary-foreground: ${primaryForeground};`,
    `  --secondary: ${surface};`,
    `  --secondary-foreground: ${foreground};`,
    `  --muted: ${surface};`,
    `  --muted-foreground: ${mutedForeground};`,
    `  --accent: ${primary};`,
    `  --accent-foreground: ${primaryForeground};`,
    `  --destructive: #dc2626;`,
    `  --destructive-foreground: #ffffff;`,
    `  --border: ${border};`,
    `  --input: ${border};`,
    `  --ring: ${primary};`,
    `  --radius: ${draft.radiusPx}px;`,
    `  --font-sans: ${font.sans};`,
    `  --font-display: ${font.display};`,
    `  --font-mono: ${font.mono};`,
    `  --bg: ${background};`,
    `  --surface: ${surface};`,
    `  --fg: ${foreground};`,
    `  --accent-on: ${primaryForeground};`,
    `  --font-body: ${font.sans};`,
    `  --radius-sm: ${radiusSm}px;`,
    `  --radius-md: ${draft.radiusPx}px;`,
    `  --radius-lg: ${radiusLg}px;`,
  ];

  return `:root, :root.dark {\n${declarations.join('\n')}\n}\n`;
}
