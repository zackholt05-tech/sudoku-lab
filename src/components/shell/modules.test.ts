import { describe, expect, it } from 'vitest';
import { isAboutPath, isLandingPath, moduleForPath } from './modules';

describe('moduleForPath', () => {
  it('has no module on the landing page', () => {
    expect(moduleForPath('/')).toBeNull();
    expect(isLandingPath('/')).toBe(true);
  });

  it('maps Play with and without a trailing slash', () => {
    expect(moduleForPath('/play')?.id).toBe('play');
    expect(moduleForPath('/play/')?.id).toBe('play');
    expect(isLandingPath('/play/')).toBe(false);
  });

  it('maps the other modules and rejects unknown paths', () => {
    expect(moduleForPath('/review/')?.id).toBe('review');
    expect(moduleForPath('/laboratory')?.id).toBe('laboratory');
    expect(moduleForPath('/nowhere/')).toBeNull();
  });
});

describe('isAboutPath', () => {
  it('matches the About page with and without a trailing slash, and nothing else', () => {
    expect(isAboutPath('/about')).toBe(true);
    expect(isAboutPath('/about/')).toBe(true);
    expect(isAboutPath('/about/extra/')).toBe(false);
    expect(isAboutPath('/')).toBe(false);
    expect(moduleForPath('/about/')).toBeNull();
  });
});
