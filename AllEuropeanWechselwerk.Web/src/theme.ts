export type Theme = 'light' | 'dark';

const KEY = 'wechselwerk-theme';

/** The user's own choice wins over the system setting. */
export const pickTheme = (stored: string | null, prefersDark: boolean): Theme =>
  stored === 'light' || stored === 'dark' ? stored : prefersDark ? 'dark' : 'light';

export function initialTheme(): Theme {
  let stored: string | null = null;
  try { stored = localStorage.getItem(KEY); } catch { /* storage unavailable */ }
  return pickTheme(stored, matchMedia('(prefers-color-scheme: dark)').matches);
}

export const applyTheme = (theme: Theme) => { document.documentElement.dataset.theme = theme; };

export function storeTheme(theme: Theme) {
  try { localStorage.setItem(KEY, theme); } catch { /* storage unavailable */ }
}
