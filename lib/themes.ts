// Theme registry. Themes swap the visual palette (CSS variables under
// [data-theme="…"] in globals.css), the animated background component, and the
// audio (music + sfx) set — gameplay is identical across all themes. New themes
// slot in by adding an entry here + a [data-theme] block + a background/audio set.

export type ThemeId = 'space' | 'karg' | 'matrix' | 'severance';

export interface ThemeMeta {
  id: ThemeId;
  label: string;
  tagline: string;
  /** Representative colors for the theme-picker preview [bg, accent, accent2, accent3]. */
  swatch: [string, string, string, string];
  /** Optional logo mark (public path) shown on the theme card. */
  mark?: string;
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'space',
    label: 'Deep Space',
    tagline: 'Neon on a living starfield',
    swatch: ['#05060e', '#4fe0ff', '#9a6bff', '#d8e6ff'],
  },
  {
    id: 'karg',
    label: 'Karg',
    tagline: 'Data-analytics brand — electric blue',
    swatch: ['#0c0d10', '#5264ff', '#9b7cff', '#84caff'],
    mark: '/karg-mark.png',
  },
  {
    id: 'matrix',
    label: 'Matrix',
    tagline: 'Green-on-black digital rain',
    swatch: ['#04110a', '#39ff6a', '#7dff9e', '#d9ffe6'],
  },
  {
    id: 'severance',
    label: 'Severance',
    tagline: 'Macrodata refinement terminal',
    swatch: ['#000306', '#00e5ff', '#14c8dc', '#8afff5'],
  },
];

export const DEFAULT_THEME: ThemeId = 'space';

export function themeById(id: string): ThemeMeta {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}
