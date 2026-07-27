import { describe, it, expect } from 'vitest';
import { loadSettings } from './settings';

describe('settings', () => {
  // In the node test env there is no localStorage, so loadSettings falls back
  // to DEFAULT — this asserts every field (including the new ones) is present.
  it('loadSettings returns all default fields', () => {
    const s = loadSettings();
    expect(s.strikes).toBe(true);
    expect(s.autoNotes).toBe(false);
    expect(s.autoErase).toBe(true);
    expect(s.highlight).toBe(true);
    expect(s.showTimer).toBe(true);
    expect(s.theme).toBe('space');
  });
});
