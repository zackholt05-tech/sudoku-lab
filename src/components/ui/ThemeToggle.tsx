/**
 * Light/dark toggle, the same button as zh-personal-site's ThemeToggle (itself
 * ported from the KARG frontend): a half-filled disc in a ring. On a switch the
 * disc and the ring turn half a revolution in opposite directions, so the seam
 * swaps sides. Orientation comes from CSS on html[data-theme] (globals.css), so
 * it is right on first paint, before hydration.
 */
'use client';

import { resolveTheme, useApp } from '@/state/app-store';

export function ThemeToggle() {
  const theme = useApp((s) => s.prefs.theme);
  const setPrefs = useApp((s) => s.setPrefs);
  const dark = resolveTheme(theme) === 'dark';
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme';
  return (
    <button type="button" className="tgl" aria-label={label} title={label} onClick={() => setPrefs({ theme: dark ? 'light' : 'dark' })}>
      <svg viewBox="0 0 240 240" fill="none" aria-hidden="true">
        <g className="halves">
          <path d="M120 67.5C149.25 67.5 172.5 90.75 172.5 120C172.5 149.25 149.25 172.5 120 172.5" fill="currentColor" />
          <path d="M120 67.5C90.75 67.5 67.5 90.75 67.5 120C67.5 149.25 90.75 172.5 120 172.5" fill="transparent" />
        </g>
        <path
          className="ring"
          d="M120 3.75C55.5 3.75 3.75 55.5 3.75 120C3.75 184.5 55.5 236.25 120 236.25C184.5 236.25 236.25 184.5 236.25 120C236.25 55.5 184.5 3.75 120 3.75ZM120 214.5V172.5C90.75 172.5 67.5 149.25 67.5 120C67.5 90.75 90.75 67.5 120 67.5V25.5C172.5 25.5 214.5 67.5 214.5 120C214.5 172.5 172.5 214.5 120 214.5Z"
          fill="currentColor"
        />
      </svg>
    </button>
  );
}
