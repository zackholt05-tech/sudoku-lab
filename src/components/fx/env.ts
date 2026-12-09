/**
 * Browser helpers shared by the visual effects in this folder: the visitor's
 * reduced-motion setting, theme changes, and turning a CSS colour (including
 * a `var(--token)`) into numbers a canvas can blend.
 */
'use client';

import { useSyncExternalStore } from 'react';

const REDUCED = '(prefers-reduced-motion: reduce)';

function subscribeReduced(onChange: () => void) {
  const q = window.matchMedia(REDUCED);
  q.addEventListener('change', onChange);
  return () => q.removeEventListener('change', onChange);
}

/** The reduced-motion setting. False during server rendering, then the real value. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => false);
}

/** One-off read for code that runs only in the browser. */
export const prefersReducedMotion = (): boolean => typeof window !== 'undefined' && window.matchMedia(REDUCED).matches;

/** True for a mouse or trackpad; tilt and hover-lighting are skipped on touch. */
export const hasFinePointer = (): boolean => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

function subscribeTheme(onChange: () => void) {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  return () => mo.disconnect();
}

/** The resolved theme set on `<html data-theme>`, re-read whenever it changes. */
export function useThemeName(): string {
  return useSyncExternalStore(subscribeTheme, () => document.documentElement.dataset.theme ?? 'dark', () => 'dark');
}

export type Rgba = [number, number, number, number];

/**
 * Resolves any CSS colour to sRGB by computing it on a probe inside `host`
 * (so tokens resolve against the current theme) and reading one pixel back.
 * `alpha` replaces the colour's own alpha when given.
 */
export function resolveColor(host: Element, value: string, alpha?: number): Rgba {
  const probe = document.createElement('span');
  probe.style.color = value;
  probe.style.display = 'none';
  host.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const scratch = document.createElement('canvas');
  scratch.width = 1;
  scratch.height = 1;
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [128, 128, 128, alpha ?? 1];
  ctx.fillStyle = computed;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b, alpha ?? a / 255];
}

export const rgbaCss = ([r, g, b, a]: Rgba): string => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a.toFixed(3)})`;

export const rgbHex = ([r, g, b]: Rgba): string => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
