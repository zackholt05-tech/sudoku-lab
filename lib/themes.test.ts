import { describe, it, expect } from 'vitest';
import { THEMES, themeById, DEFAULT_THEME } from './themes';

describe('themes registry', () => {
  it('includes space, karg, matrix, and severance', () => {
    const ids = THEMES.map((t) => t.id);
    expect(ids).toContain('space');
    expect(ids).toContain('karg');
    expect(ids).toContain('matrix');
    expect(ids).toContain('severance');
  });

  it('every theme has a 4-color swatch', () => {
    for (const t of THEMES) expect(t.swatch).toHaveLength(4);
  });

  it('themeById returns the match, or the first theme for unknown ids', () => {
    expect(themeById('karg').id).toBe('karg');
    expect(themeById('does-not-exist').id).toBe(THEMES[0].id);
  });

  it('defaults to space', () => {
    expect(DEFAULT_THEME).toBe('space');
  });
});
