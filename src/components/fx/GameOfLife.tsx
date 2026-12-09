/**
 * Conway's Game of Life drawn as square cells on a canvas, for use behind a
 * long-running task (adapted from the 21st.dev game-of-life loader). Cells
 * fade in and out between generations. The colour follows the canvas's CSS
 * `color` (so `text-*` classes and theme changes apply). It pauses when the
 * tab is hidden or the canvas is off screen, and with reduced motion it draws
 * the first generation and stops.
 */
'use client';

import { type CanvasHTMLAttributes, useEffect, useRef } from 'react';

type GameOfLifeProps = Omit<CanvasHTMLAttributes<HTMLCanvasElement>, 'children'> & {
  /** Pitch of the grid in CSS pixels. */
  cellSize?: number;
  /** Space between cells in CSS pixels. */
  gap?: number;
  /** Share of cells alive at the start (0–1). */
  density?: number;
  /** Opacity of a fully alive cell (0–1). */
  maxOpacity?: number;
  /** Milliseconds per generation. */
  stepInterval?: number;
  /** Milliseconds for a cell to fade fully in or out. */
  fadeDuration?: number;
  /** Fixes the starting pattern; random when omitted. */
  seed?: number;
};

function random(seed: number | undefined) {
  if (seed === undefined) return Math.random;
  let s = Math.floor(seed) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function GameOfLife({
  cellSize = 12,
  gap = 2,
  density = 0.2,
  maxOpacity = 0.18,
  stepInterval = 400,
  fadeDuration = 400,
  seed,
  style,
  ...rest
}: GameOfLifeProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const rand = random(seed);
    const pitch = Math.max(2, Math.floor(cellSize));
    const side = Math.max(1, pitch - Math.min(Math.max(0, Math.floor(gap)), pitch - 1));
    const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

    let cols = 0;
    let rows = 0;
    let grid = new Uint8Array(0);
    let next = new Uint8Array(0);
    let alpha = new Float32Array(0);
    let fill = '';
    let raf = 0;
    let lastFrame = 0;
    let lastStep = 0;
    let onScreen = true;

    const resize = (width: number, height: number) => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      const c = Math.max(1, Math.ceil(width / pitch));
      const r = Math.max(1, Math.ceil(height / pitch));
      if (c === cols && r === rows) return;
      const g = new Uint8Array(c * r);
      const a = new Float32Array(c * r);
      for (let y = 0; y < r; y++)
        for (let x = 0; x < c; x++) {
          const i = y * c + x;
          if (x < cols && y < rows) {
            g[i] = grid[y * cols + x];
            a[i] = alpha[y * cols + x];
          } else {
            g[i] = rand() < density ? 1 : 0;
            a[i] = g[i];
          }
        }
      cols = c;
      rows = r;
      grid = g;
      next = new Uint8Array(g.length);
      alpha = a;
    };

    const step = () => {
      for (let y = 0; y < rows; y++) {
        const up = (y === 0 ? rows - 1 : y - 1) * cols;
        const down = (y === rows - 1 ? 0 : y + 1) * cols;
        const row = y * cols;
        for (let x = 0; x < cols; x++) {
          const l = x === 0 ? cols - 1 : x - 1;
          const r = x === cols - 1 ? 0 : x + 1;
          const n = grid[up + l] + grid[up + x] + grid[up + r] + grid[row + l] + grid[row + r] + grid[down + l] + grid[down + x] + grid[down + r];
          next[row + x] = n === 3 || (grid[row + x] === 1 && n === 2) ? 1 : 0;
        }
      }
      [grid, next] = [next, grid];
    };

    const draw = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = fill;
      for (let i = 0; i < alpha.length; i++) {
        if (alpha[i] < 0.002) continue;
        ctx.globalAlpha = alpha[i] * maxOpacity;
        ctx.fillRect((i % cols) * pitch, Math.floor(i / cols) * pitch, side, side);
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      if (!lastFrame) lastFrame = lastStep = now;
      const dt = Math.min(100, now - lastFrame);
      lastFrame = now;
      if (now - lastStep >= stepInterval) {
        step();
        lastStep = now;
      }
      const change = dt / Math.max(16, fadeDuration);
      for (let i = 0; i < alpha.length; i++) {
        const target = grid[i];
        alpha[i] = alpha[i] < target ? Math.min(target, alpha[i] + change) : Math.max(target, alpha[i] - change);
      }
      draw();
      raf = requestAnimationFrame(loop);
    };

    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const start = () => {
      if (raf || !onScreen || document.hidden || reducedQuery.matches) {
        draw();
        return;
      }
      lastFrame = 0;
      raf = requestAnimationFrame(loop);
    };
    const syncColor = () => {
      fill = getComputedStyle(canvas).color || 'rgb(160, 165, 173)';
      draw();
    };

    const ro = new ResizeObserver(([e]) => {
      if (!e) return;
      resize(e.contentRect.width, e.contentRect.height);
      syncColor();
      start();
    });
    const io = new IntersectionObserver(([e]) => {
      onScreen = !!e?.isIntersecting;
      if (onScreen) start();
      else stop();
    });
    const mo = new MutationObserver(syncColor);
    const onVisibility = () => (document.hidden ? stop() : start());
    const onMotion = () => (reducedQuery.matches ? (stop(), draw()) : start());

    ro.observe(canvas);
    io.observe(canvas);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    document.addEventListener('visibilitychange', onVisibility);
    reducedQuery.addEventListener('change', onMotion);
    return () => {
      stop();
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      reducedQuery.removeEventListener('change', onMotion);
    };
  }, [cellSize, gap, density, maxOpacity, stepInterval, fadeDuration, seed]);

  return <canvas aria-hidden {...rest} ref={ref} style={{ display: 'block', width: '100%', height: '100%', ...style }} />;
}
