import { PORTRAIT_CARDS, WIDE_CARDS } from '../layout/family-lines.ts';
import type { CardSize } from '../layout/family-lines.ts';

export type Theme = 'rococo' | 'classic';

export const THEMES: { value: Theme; label: string }[] = [
  { value: 'rococo', label: 'Rococo' },
  { value: 'classic', label: 'Classic' },
];

export const CARD_SIZES: Record<Theme, CardSize> = { rococo: PORTRAIT_CARDS, classic: WIDE_CARDS };

/** Names with more letters than this may not fit on one line of a portrait card. */
export const LONG_NAME = 15;

/** static/theme.js chooses the theme before the app starts, and must use the same storage key. */
const THEME_KEY = 'fam3.theme';

export function currentTheme(): Theme {
  return document.documentElement.dataset['theme'] === 'classic' ? 'classic' : 'rococo';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset['theme'] = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The theme still changes, but is forgotten when the page closes.
  }
}
