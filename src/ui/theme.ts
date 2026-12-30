import { PORTRAIT_CARDS, WIDE_CARDS } from '../layout/family-lines.ts';
import type { CardSize } from '../layout/family-lines.ts';

export type Theme = 'rococo' | 'light' | 'dark';

export const THEMES: { value: Theme; label: string }[] = [
  { value: 'rococo', label: 'Rococo' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export const CARD_SIZES: Record<Theme, CardSize> = { rococo: PORTRAIT_CARDS, light: WIDE_CARDS, dark: WIDE_CARDS };

/** Names wrap between words, so only a long word or a very long name needs smaller letters to fit on a card. */
export function nameClass(name: string): string | undefined {
  const longestWord = Math.max(...name.split(/[\s-]+/).map((word) => word.length));
  if (longestWord > 12 || name.length > 22) return 'name-long';
  return longestWord > 10 ? 'name-wide' : undefined;
}

/** static/theme.js chooses the theme before the app starts, and must use the same storage key. */
const THEME_KEY = 'fam3.theme';

export function currentTheme(): Theme {
  const chosen = document.documentElement.dataset['theme'];
  return THEMES.find(({ value }) => value === chosen)?.value ?? 'rococo';
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset['theme'] = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // The theme still changes, but is forgotten when the page closes.
  }
}
