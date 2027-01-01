import { studioQualityI18n } from './messages/studio-quality.i18n';
import type { Locale } from './runtime';
import type { I18nDictionary } from './store';

export type StudioI18nKey = keyof typeof studioQualityI18n.en;

const STUDIO_OVERLAY_BY_LOCALE: Partial<Record<Locale, Record<string, string>>> = studioQualityI18n;

export function mergeStudioDictionary(locale: Locale, base: Record<string, string>): I18nDictionary {
  const merged: Record<string, string> = {
    ...base,
    ...studioQualityI18n.en,
    ...(STUDIO_OVERLAY_BY_LOCALE[locale] ?? {}),
  };
  return merged as I18nDictionary;
}
