import type { FilesAPI } from '@/lib/api/files-api';
import type { DesignThemePreset } from './designThemePresetTypes';

export type ThemeColorMode = 'light' | 'dark';
export type ThemeFontPresetId = 'system' | 'geometric' | 'editorial' | 'mono';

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

const MANAGED_BLOCK_START = '/* openchamber:theme:start */';
const MANAGED_BLOCK_END = '/* openchamber:theme:end */';

const PROJECT_CSS_CANDIDATES: readonly string[] = [
  'frontend/src/index.css',
  'frontend/src/globals.css',
  'frontend/src/App.css',
  'src/index.css',
  'src/globals.css',
  'src/app/globals.css',
  'public/styles.css',
  'styles.css',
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

export function hexToHslTriplet(hex: string): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return '221.2 83.2% 53.3%';
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return `${Math.round(h * 10) / 10} ${Math.round(s * 1000) / 10}% ${Math.round(l * 1000) / 10}%`;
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

export function detectPresetColorMode(preset: DesignThemePreset | undefined): ThemeColorMode {
  const bg = preset?.tokens['--bg'];
  if (!bg) return 'light';
  return relativeLuminance(bg) < 0.25 ? 'dark' : 'light';
}

function parseRadiusPx(raw: string | undefined, fallback = 8): number {
  if (!raw) return fallback;
  const m = /(\d+(?:\.\d+)?)\s*px/i.exec(raw);
  if (!m) return fallback;
  const parsed = Math.round(Number(m[1]));
  return Number.isFinite(parsed) ? Math.min(24, Math.max(0, parsed)) : fallback;
}

function inferFontPreset(preset: DesignThemePreset | undefined): ThemeFontPresetId {
  const display = (preset?.tokens['--font-display'] ?? '').toLowerCase();
  if (display.includes('serif') || display.includes('georgia') || display.includes('playfair')) return 'editorial';
  if (display.includes('mono') || display.includes('jetbrains')) return 'mono';
  if (display.includes('jakarta') || display.includes('space') || display.includes('inter')) return 'geometric';
  return 'system';
}

export function buildDraftFromPreset(preset: DesignThemePreset | undefined): ThemeCustomizerDraft {
  return {
    presetId: preset?.id ?? null,
    mode: detectPresetColorMode(preset),
    accentColor: normalizeHexColor(preset?.tokens['--accent'], '#2563eb'),
    radiusPx: parseRadiusPx(preset?.tokens['--radius-md'] ?? preset?.tokens['--radius-sm'], 8),
    fontPreset: inferFontPreset(preset),
  };
}

export function getPresetPreviewSwatches(preset: DesignThemePreset): [string, string, string, string] {
  return [
    preset.tokens['--bg'] ?? '#ffffff',
    preset.tokens['--surface'] ?? '#f5f5f5',
    preset.tokens['--fg'] ?? '#18181b',
    preset.tokens['--accent'] ?? '#2563eb',
  ];
}

function resolvePaletteForMode(
  preset: DesignThemePreset | undefined,
  mode: ThemeColorMode,
  accentColor: string,
) {
  const presetMode = detectPresetColorMode(preset);
  const usePresetSurfaces = Boolean(preset) && presetMode === mode;

  const background = usePresetSurfaces
    ? normalizeHexColor(preset?.tokens['--bg'], mode === 'dark' ? '#0b0c0e' : '#ffffff')
    : mode === 'dark'
      ? '#0b0c0e'
      : '#ffffff';
  const surface = usePresetSurfaces
    ? normalizeHexColor(preset?.tokens['--surface'], mode === 'dark' ? '#16181d' : '#f5f5f4')
    : mode === 'dark'
      ? '#16181d'
      : '#f5f5f4';
  const foreground = usePresetSurfaces
    ? normalizeHexColor(preset?.tokens['--fg'], mode === 'dark' ? '#f5f5f4' : '#18181b')
    : mode === 'dark'
      ? '#f5f5f4'
      : '#18181b';
  const mutedForeground = usePresetSurfaces
    ? normalizeHexColor(preset?.tokens['--muted'], mode === 'dark' ? '#a1a1aa' : '#71717a')
    : mode === 'dark'
      ? '#a1a1aa'
      : '#71717a';
  const border = usePresetSurfaces
    ? normalizeHexColor(preset?.tokens['--border'], mode === 'dark' ? '#27272a' : '#e4e4e7')
    : mode === 'dark'
      ? '#27272a'
      : '#e4e4e7';
  const primary = normalizeHexColor(accentColor, '#2563eb');
  const primaryForeground = contrastForegroundHex(primary);
  const destructive = normalizeHexColor(preset?.tokens['--danger'], '#dc2626');
  const destructiveForeground = '#ffffff';

  return {
    background,
    surface,
    foreground,
    mutedForeground,
    border,
    primary,
    primaryForeground,
    destructive,
    destructiveForeground,
  };
}

export function detectCssTokenFormat(existingCss: string): 'color' | 'hsl-triplet' {
  const match = /--(?:background|primary)\s*:\s*([^;]+);/i.exec(existingCss);
  if (!match) return 'color';
  const value = match[1].trim();
  return /^\d+(?:\.\d+)?\s+\d+(?:\.\d+)?%\s+\d+(?:\.\d+)?%/.test(value)
    ? 'hsl-triplet'
    : 'color';
}

export function renderUnifiedThemeCss(
  draft: ThemeCustomizerDraft,
  preset?: DesignThemePreset,
  options?: { format?: 'color' | 'hsl-triplet' },
): string {
  const format = options?.format ?? 'color';
  const palette = resolvePaletteForMode(preset, draft.mode, draft.accentColor);
  const font = THEME_FONT_PRESETS.find((item) => item.id === draft.fontPreset) ?? THEME_FONT_PRESETS[0];
  const colorVal = (hex: string) => (format === 'hsl-triplet' ? hexToHslTriplet(hex) : hex);

  const radiusSm = Math.max(0, Math.round(draft.radiusPx * 0.67));
  const radiusLg = Math.round(draft.radiusPx * 1.5);

  const presetExtras =
    preset && format === 'color'
      ? Object.entries(preset.tokens)
          .filter(([key, value]) => key.startsWith('--') && value.length > 0)
          .filter(
            ([key]) =>
              ![
                '--bg',
                '--surface',
                '--fg',
                '--muted',
                '--border',
                '--accent',
                '--accent-on',
                '--font-display',
                '--font-body',
                '--font-mono',
                '--radius-sm',
                '--radius-md',
                '--radius-lg',
              ].includes(key),
          )
          .map(([key, value]) => `  ${key}: ${value};`)
      : [];

  const declarations = [
    `  color-scheme: ${draft.mode};`,
    `  --background: ${colorVal(palette.background)};`,
    `  --foreground: ${colorVal(palette.foreground)};`,
    `  --card: ${colorVal(palette.surface)};`,
    `  --card-foreground: ${colorVal(palette.foreground)};`,
    `  --popover: ${colorVal(palette.surface)};`,
    `  --popover-foreground: ${colorVal(palette.foreground)};`,
    `  --primary: ${colorVal(palette.primary)};`,
    `  --primary-foreground: ${colorVal(palette.primaryForeground)};`,
    `  --secondary: ${colorVal(palette.surface)};`,
    `  --secondary-foreground: ${colorVal(palette.foreground)};`,
    `  --muted: ${colorVal(palette.surface)};`,
    `  --muted-foreground: ${colorVal(palette.mutedForeground)};`,
    `  --accent: ${colorVal(palette.primary)};`,
    `  --accent-foreground: ${colorVal(palette.primaryForeground)};`,
    `  --destructive: ${colorVal(palette.destructive)};`,
    `  --destructive-foreground: ${colorVal(palette.destructiveForeground)};`,
    `  --border: ${colorVal(palette.border)};`,
    `  --input: ${colorVal(palette.border)};`,
    `  --ring: ${colorVal(palette.primary)};`,
    `  --radius: ${draft.radiusPx}px;`,
    `  --font-sans: ${font.sans};`,
    `  --font-display: ${font.display};`,
    `  --font-mono: ${font.mono};`,
    `  --bg: ${palette.background};`,
    `  --surface: ${palette.surface};`,
    `  --fg: ${palette.foreground};`,
    `  --accent-on: ${palette.primaryForeground};`,
    `  --font-body: ${font.sans};`,
    `  --radius-sm: ${radiusSm}px;`,
    `  --radius-md: ${draft.radiusPx}px;`,
    `  --radius-lg: ${radiusLg}px;`,
    ...presetExtras,
  ];

  return `:root, :root.dark {\n${declarations.join('\n')}\n}\n`;
}

export function upsertManagedThemeBlock(existingCss: string, themeCss: string): string {
  const managed = `${MANAGED_BLOCK_START}\n${themeCss.trimEnd()}\n${MANAGED_BLOCK_END}`;
  const startIdx = existingCss.indexOf(MANAGED_BLOCK_START);
  const endIdx = existingCss.indexOf(MANAGED_BLOCK_END);
  if (startIdx >= 0 && endIdx > startIdx) {
    const before = existingCss.slice(0, startIdx).trimEnd();
    const after = existingCss.slice(endIdx + MANAGED_BLOCK_END.length).trimStart();
    return [before, managed, after].filter(Boolean).join('\n\n') + '\n';
  }
  const trimmed = existingCss.trimEnd();
  return trimmed ? `${trimmed}\n\n${managed}\n` : `${managed}\n`;
}

function joinDir(root: string, rel: string): string {
  const cleanRoot = root.replace(/\/+$/, '');
  return cleanRoot ? `${cleanRoot}/${rel}` : rel;
}

async function findExistingProjectCssFile(
  targetDirectory: string,
  filesApi: FilesAPI,
): Promise<{ relativePath: string; fullPath: string; content: string } | null> {
  if (!filesApi.readFile) return null;

  for (const relativePath of PROJECT_CSS_CANDIDATES) {
    const fullPath = joinDir(targetDirectory, relativePath);
    if (filesApi.statFile) {
      try {
        const stat = await filesApi.statFile(fullPath, { optional: true, directory: targetDirectory });
        if (!stat?.isFile) continue;
      } catch {
        continue;
      }
      try {
        const readRes = await filesApi.readFile(fullPath, { directory: targetDirectory });
        return { relativePath, fullPath, content: readRes.content };
      } catch {
        continue;
      }
    }

    try {
      const readRes = await filesApi.readFile(fullPath, { optional: true, directory: targetDirectory });
      if (readRes.content.length > 0) {
        return { relativePath, fullPath, content: readRes.content };
      }
    } catch {
      continue;
    }
  }
  return null;
}

export async function persistThemeToProjectCss(options: {
  targetDirectory: string;
  filesApi: FilesAPI;
  draft: ThemeCustomizerDraft;
  preset?: DesignThemePreset;
}): Promise<{ ok: true; relativePath: string } | { ok: false; error: string }> {
  const { targetDirectory, filesApi, draft, preset } = options;
  if (!filesApi.writeFile) {
    return { ok: false, error: '当前运行环境不支持直接写入项目文件。' };
  }

  const existing = await findExistingProjectCssFile(targetDirectory, filesApi);
  if (existing) {
    try {
      const format = detectCssTokenFormat(existing.content);
      const themeCss = renderUnifiedThemeCss(draft, preset, { format });
      const nextCss = upsertManagedThemeBlock(existing.content, themeCss);
      await filesApi.writeFile(existing.fullPath, nextCss);
      return { ok: true, relativePath: existing.relativePath };
    } catch (error) {
      return {
        ok: false,
        error: `写入 ${existing.relativePath} 失败：${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  let fallbackRel = 'src/theme.tokens.css';
  try {
    const entries = await filesApi.listDirectory(targetDirectory);
    if (entries.entries.some((entry) => entry.isDirectory && entry.name === 'frontend')) {
      fallbackRel = 'frontend/src/theme.tokens.css';
    }
  } catch {
    void 0;
  }

  try {
    const themeCss = renderUnifiedThemeCss(draft, preset, { format: 'color' });
    const nextCss = upsertManagedThemeBlock('', themeCss);
    await filesApi.writeFile(joinDir(targetDirectory, fallbackRel), nextCss);
    return { ok: true, relativePath: fallbackRel };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
