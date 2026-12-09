/**
 * A field of small squares behind a hero (the pixel field from the FluxPay
 * hero on 21st.dev, recoloured from tokens). On load it spreads out from an
 * origin; rings loop outward from there, a few squares in each ring flare to
 * near-white, and squares near a mouse pointer brighten and swell. The field
 * fades out behind the copy (see `.pixel-field` in globals.css for the clear
 * area). Off screen or in a hidden tab nothing runs; with reduced motion it is
 * drawn once, still, with no rings and no pointer response.
 */
'use client';

import { useEffect, useRef } from 'react';
import { cx } from '@/components/ui/primitives';
import { type Rgba, resolveColor, rgbaCss, useReducedMotion, useThemeName } from './env';

interface PixelFieldProps {
  /** Where the field spreads from and rings start, in % of width and height. */
  origin?: [number, number];
  /** Roughly how many squares fit across. */
  columns?: number;
  className?: string;
}

const STEPS = 32;
const MID = 0.5;
const HIDDEN = 0xffff;
const REVEAL_SECONDS = 1.5;
const REVEAL_BAND = 70;
const RING_EVERY = 3.4;
const RING_TRAVEL = 6.4;
const RING_WIDTH = 46;
const RING_STRENGTH = 0.7;
const RING_PUSH = 2.5;
const SPARK_SHARE = 0.14;
const CURSOR_RADIUS = 160;
const CURSOR_GROW = 2.2;
const CURSOR_FOLLOW = 0.16;
const PULSE_SECONDS = 3.2;
const MIN_CELL = 14;
const MAX_CELL = 24;
const REST_SIZE = 0.26;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
const noise = (cell: number, ring: number) => {
  const s = Math.sin(cell * 12.9898 + ring * 78.233) * 43758.5453;
  return s - Math.floor(s);
};
const mix = (a: Rgba, b: Rgba, t: number): Rgba => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];

export function PixelField({ origin = [50, 48], columns = 74, className }: PixelFieldProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduce = useReducedMotion();
  const theme = useThemeName();
  const [ox, oy] = origin;

  useEffect(() => {
    const canvas = ref.current;
    const area = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !area || !ctx) return;

    // Two ramps of fills: rest → lit → crest, and (for sparks) rest → crest → near-white.
    const rest = resolveColor(area, 'var(--line-strong)', theme === 'light' ? 0.55 : 0.5);
    const lit = resolveColor(area, 'var(--accent)', 0.95);
    const crest = resolveColor(area, 'var(--accent-hover)', 1);
    const white = resolveColor(area, 'var(--fg)', 0.9);
    const ramp = (level: number, spark: boolean) =>
      rgbaCss(
        spark
          ? level > 0.3
            ? mix(crest, white, Math.min(1, (level - 0.3) / 0.4))
            : mix(rest, crest, level / 0.3)
          : level > MID
            ? mix(lit, crest, (level - MID) / (1 - MID))
            : mix(rest, lit, level / MID),
      );
    const fills = [false, true].flatMap((spark) => Array.from({ length: STEPS }, (_, s) => ramp(s / (STEPS - 1), spark)));
    const counts = new Uint32Array(fills.length);
    const starts = new Uint32Array(fills.length);
    const rings: { born: number; id: number }[] = [];
    const pointer = { x: 0, y: 0, tx: 0, ty: 0, strength: 0, target: 0 };

    let width = 0;
    let height = 0;
    let count = 0;
    let reach = 1;
    let size = 0;
    let cellX = new Float32Array(0);
    let cellY = new Float32Array(0);
    let fromOrigin = new Float32Array(0);
    let dirX = new Float32Array(0);
    let dirY = new Float32Array(0);
    let phase = new Float32Array(0);
    let drawX = new Float32Array(0);
    let drawY = new Float32Array(0);
    let scale = new Float32Array(0);
    let fill = new Uint16Array(0);
    let order = new Uint32Array(0);
    let started = -1;
    let lastRing = -Infinity;
    let ringCount = 0;
    let raf = 0;
    let onScreen = true;

    const layout = () => {
      width = area.clientWidth;
      height = area.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cell = clamp(width / columns, MIN_CELL, MAX_CELL);
      const cols = Math.ceil(width / cell) + 1;
      const rows = Math.ceil(height / cell) + 1;
      const offX = (width - (cols - 1) * cell) / 2;
      const offY = (height - (rows - 1) * cell) / 2;
      const originX = (width * ox) / 100;
      const originY = (height * oy) / 100;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      reach = Math.hypot(Math.max(originX, width - originX), Math.max(originY, height - originY));
      size = cell * REST_SIZE;
      count = cols * rows;
      cellX = new Float32Array(count);
      cellY = new Float32Array(count);
      fromOrigin = new Float32Array(count);
      dirX = new Float32Array(count);
      dirY = new Float32Array(count);
      phase = new Float32Array(count);
      drawX = new Float32Array(count);
      drawY = new Float32Array(count);
      scale = new Float32Array(count);
      fill = new Uint16Array(count);
      order = new Uint32Array(count);
      for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++) {
          const i = row * cols + col;
          const x = offX + col * cell;
          const y = offY + row * cell;
          const d = Math.hypot(x - originX, y - originY);
          cellX[i] = x;
          cellY[i] = y;
          fromOrigin[i] = d;
          dirX[i] = d > 0 ? (x - originX) / d : 0;
          dirY[i] = d > 0 ? (y - originY) / d : 0;
          phase[i] = noise(i, 0) * Math.PI * 2;
        }
    };

    const frame = (now: number) => {
      if (started < 0) started = now;
      const progress = reduce ? 1 : clamp((now - started) / (REVEAL_SECONDS * 1000), 0, 1);
      const revealing = progress < 1;
      const front = revealing ? easeOutCubic(progress) * (reach + REVEAL_BAND * 3) : Infinity;
      const speed = reach / (RING_TRAVEL * 1000);
      if (!reduce && now - lastRing >= RING_EVERY * 1000) {
        rings.push({ born: now, id: ringCount++ });
        lastRing = now;
      }
      while (rings.length && (now - rings[0].born) * speed > reach + RING_WIDTH * 3) rings.shift();
      pointer.x += (pointer.tx - pointer.x) * CURSOR_FOLLOW;
      pointer.y += (pointer.ty - pointer.y) * CURSOR_FOLLOW;
      pointer.strength += (pointer.target - pointer.strength) * 0.08;
      const lit = pointer.strength > 0.01;
      const pulseTime = (now / (PULSE_SECONDS * 1000)) * Math.PI * 2;

      counts.fill(0);
      for (let i = 0; i < count; i++) {
        const d = fromOrigin[i];
        if (d > front) {
          fill[i] = HIDDEN;
          continue;
        }
        let level = 0;
        let shift = 0;
        let strongest = 0;
        let strongestId = -1;
        let grow = 1;
        if (revealing) {
          const off = (d - front) / REVEAL_BAND;
          level += Math.exp(-off * off) * MID * (1 - progress);
        }
        for (const ring of rings) {
          const radius = (now - ring.born) * speed;
          const off = (d - radius) / RING_WIDTH;
          if (off > 3 || off < -3) continue;
          const band = Math.exp(-off * off) * Math.max(0, 1 - (radius / reach) ** 2);
          level += RING_STRENGTH * band;
          shift += RING_PUSH * band;
          if (band > strongest) {
            strongest = band;
            strongestId = ring.id;
          }
        }
        if (lit) {
          const near = Math.hypot(cellX[i] - pointer.x, cellY[i] - pointer.y);
          if (near < CURSOR_RADIUS) {
            const falloff = (1 - near / CURSOR_RADIUS) ** 2 * pointer.strength;
            const pulse = 0.2 + 0.8 * (0.5 + 0.5 * Math.sin(pulseTime + phase[i]));
            level += MID * falloff * pulse;
            grow += (CURSOR_GROW - 1) * falloff;
          }
        }
        const spark = strongestId >= 0 && noise(i, strongestId) < SPARK_SHARE;
        const index = (spark ? STEPS : 0) + Math.round(clamp(level, 0, 1) * (STEPS - 1));
        fill[i] = index;
        counts[index]++;
        drawX[i] = cellX[i] + dirX[i] * shift;
        drawY[i] = cellY[i] + dirY[i] * shift;
        scale[i] = grow;
      }

      // Group squares by fill so each fill is one path.
      let total = 0;
      for (let f = 0; f < fills.length; f++) {
        starts[f] = total;
        total += counts[f];
      }
      for (let i = 0; i < count; i++) if (fill[i] !== HIDDEN) order[starts[fill[i]]++] = i;
      ctx.clearRect(0, 0, width, height);
      let k = 0;
      for (let f = 0; f < fills.length; f++) {
        const n = counts[f];
        if (!n) continue;
        ctx.beginPath();
        for (const end = k + n; k < end; k++) {
          const i = order[k];
          const side = size * scale[i];
          ctx.rect(drawX[i] - side / 2, drawY[i] - side / 2, side, side);
        }
        ctx.fillStyle = fills[f];
        ctx.fill();
      }
    };

    const loop = (now: number) => {
      frame(now);
      raf = requestAnimationFrame(loop);
    };
    const play = () => {
      if (reduce || raf || !onScreen || document.hidden) return;
      raf = requestAnimationFrame(loop);
    };
    const pause = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const relayout = () => {
      layout();
      if (reduce || !raf) frame(performance.now());
    };
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !fine.matches) return;
      const r = canvas.getBoundingClientRect();
      pointer.tx = e.clientX - r.left;
      pointer.ty = e.clientY - r.top;
      if (pointer.strength < 0.01) {
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
      }
      pointer.target = 1;
    };
    const onLeave = () => {
      pointer.target = 0;
    };
    const onVisibility = () => (document.hidden ? pause() : play());

    const ro = new ResizeObserver(relayout);
    const io = new IntersectionObserver(([e]) => {
      onScreen = !!e?.isIntersecting;
      if (onScreen) play();
      else pause();
    });
    relayout();
    ro.observe(area);
    io.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);
    if (!reduce) {
      area.addEventListener('pointermove', onMove, { passive: true });
      area.addEventListener('pointerleave', onLeave);
      window.addEventListener('blur', onLeave);
      play();
    }
    return () => {
      pause();
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      area.removeEventListener('pointermove', onMove);
      area.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
    };
  }, [columns, ox, oy, reduce, theme]);

  return <canvas ref={ref} aria-hidden tabIndex={-1} className={cx('pixel-field', className)} />;
}
