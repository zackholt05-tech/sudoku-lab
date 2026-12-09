/*
 * Adapted from EZPZ Chrome Type (21st.dev).
 *
 * MIT License
 * Copyright (c) 2026 EZPZ
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/**
 * Chrome lettering drawn once on a canvas: the word is set in Geom, turned
 * into a distance-field bevel, and lit with reflected platinum bands. Changes
 * from the original: a transparent background, neutral (not blue) bands,
 * letterforms scaled uniformly instead of stretched, an adjustable aspect
 * ratio, and rendering deferred until the canvas nears the viewport. It is
 * decorative; keep the same words in real text nearby.
 */
'use client';

import { type CSSProperties, useEffect, useRef } from 'react';

interface ChromeTypeProps {
  text: string;
  /** Height divided by width. */
  aspect?: number;
  /** Bevel depth, 4–36 (per 1000 px of width). */
  bevel?: number;
  /** Shifts the reflected bands, -1 to 1. */
  reflection?: number;
  /** Font weight used for the letters. */
  weight?: number;
  /** Canvas width in device pixels, 400–1400. */
  resolution?: number;
  className?: string;
  style?: CSSProperties;
}

// Neutral platinum bands, light to dark and back, as the reflection rolls down the letters.
const STOPS = [0, 0.1, 0.19, 0.23, 0.245, 0.29, 0.4, 0.49, 0.505, 0.53, 0.66, 0.74, 0.76, 0.8, 0.93, 1];
const BANDS = ['b8bec6', 'fcfdfd', '80878f', 'e8ecef', 'ffffff', '17191c', '0a0b0c', '6e757c', 'f8fafa', 'b2b8bf', 'eef1f3', 'ffffff', '1b1e22', '08090a', 'c2c8ce', 'ffffff'].map((s) =>
  [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)),
);

function geomFamily(): string {
  const v = getComputedStyle(document.body).getPropertyValue('--font-geom').trim();
  return v || 'system-ui, sans-serif';
}

export function ChromeType({ text, aspect = 0.5, bevel = 16, reflection = 0, weight = 500, resolution = 1000, className, style }: ChromeTypeProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let cancelled = false;

    const render = async () => {
      const family = geomFamily();
      const font = `${weight} 200px ${family}`;
      try {
        await document.fonts.load(font, text);
      } catch {
        /* falls back to whatever is loaded */
      }
      if (cancelled) return;
      const w = Math.round(Math.max(400, Math.min(1400, resolution)));
      const h = Math.round(w * aspect);
      const n = w * h;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      const mask = document.createElement('canvas');
      mask.width = w;
      mask.height = h;
      const m = mask.getContext('2d', { willReadFrequently: true });
      if (!ctx || !m) return;
      ctx.clearRect(0, 0, w, h);

      // Fit the word inside the canvas with margins, keeping the letterforms' proportions.
      m.fillStyle = '#fff';
      m.font = font;
      const mt = m.measureText(text);
      const tw = Math.max(1, mt.actualBoundingBoxLeft + mt.actualBoundingBoxRight);
      const th = Math.max(1, mt.actualBoundingBoxAscent + mt.actualBoundingBoxDescent);
      const k = Math.min((w * 0.9) / tw, (h * 0.78) / th);
      m.save();
      m.translate((w - tw * k) / 2, (h - th * k) / 2);
      m.scale(k, k);
      m.fillText(text, mt.actualBoundingBoxLeft, mt.actualBoundingBoxAscent);
      m.restore();

      // Distance to the outside of the letters, by two chamfer passes.
      const alpha = m.getImageData(0, 0, w, h).data;
      const d = new Float32Array(n);
      const diag = Math.SQRT2;
      for (let i = 0; i < n; i++) d[i] = alpha[i * 4 + 3] > 127 ? 1e5 : 0;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (d[i]) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + diag, d[i - w + 1] + diag);
        }
      for (let y = h - 2; y > 0; y--)
        for (let x = w - 2; x > 0; x--) {
          const i = y * w + x;
          if (d[i]) d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + diag, d[i + w - 1] + diag);
        }
      const b = (Math.max(4, Math.min(36, bevel)) * w) / 1000;
      let relief = new Float32Array(n);
      for (let i = 0; i < n; i++) relief[i] = Math.min(d[i], b);
      // Separable smoothing keeps the bevel normals free of distance-grid steps.
      const radius = Math.max(1, Math.round(w / 400));
      for (let pass = 0; pass < 2; pass++) {
        const out = new Float32Array(n);
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            let sum = 0;
            let count = 0;
            for (let j = -radius; j <= radius; j++) {
              const xx = pass === 0 ? x + j : x;
              const yy = pass === 1 ? y + j : y;
              if (xx >= 0 && xx < w && yy >= 0 && yy < h) {
                sum += relief[yy * w + xx];
                count++;
              }
            }
            out[y * w + x] = sum / count;
          }
        relief = out;
      }
      if (cancelled) return;

      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = w * 0.012;
      ctx.shadowOffsetX = w * 0.006;
      ctx.shadowOffsetY = w * 0.012;
      ctx.drawImage(mask, 0, 0);
      ctx.restore();

      const pixels = m.createImageData(w, h);
      const offset = Math.max(-1, Math.min(1, reflection));
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const a = alpha[i * 4 + 3];
          if (!a) continue;
          const dx = (relief[i + 1] - relief[i - 1]) / 2;
          const dy = (relief[i + w] - relief[i - w]) / 2;
          const den = Math.sqrt(dx * dx + dy * dy + 1);
          const nx = -dx / den;
          const ny = -dy / den;
          const nz = 1 / den;
          const band = ((((y / h) * 2.45 + 0.14 * Math.sin((x / w) * 4.8) + 0.22 * ny - 0.11 * nx + offset) % 1) + 1) % 1;
          let s = 0;
          while (s < STOPS.length - 2 && band > STOPS[s + 1]) s++;
          const t = (band - STOPS[s]) / (STOPS[s + 1] - STOPS[s]);
          const light = Math.max(0, -0.48 * nx - 0.64 * ny + 0.59 * nz);
          const edge = Math.max(0, 1 - d[i] / b);
          const glint =
            edge * Math.pow(light, 12) * 155 - Math.exp(-Math.pow((d[i] - w * 0.0033) / (w * 0.001), 2)) * 48 + Math.exp(-Math.pow((d[i] - w * 0.001) / (w * 0.0006), 2)) * 105;
          for (let c = 0; c < 3; c++) {
            const v = BANDS[s][c] * (1 - t) + BANDS[s + 1][c] * t;
            pixels.data[i * 4 + c] = Math.max(0, Math.min(255, v * (0.82 + 0.24 * light) + glint));
          }
          pixels.data[i * 4 + 3] = a;
        }
      m.putImageData(pixels, 0, 0);
      ctx.drawImage(mask, 0, 0);
      canvas.dataset.renderState = 'ready';
    };

    // Rendering is a few hundred milliseconds of work: do it only when the canvas is about to be seen.
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        io.disconnect();
        void render();
      },
      { rootMargin: '300px 0px' },
    );
    io.observe(canvas);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [text, aspect, bevel, reflection, weight, resolution]);

  return <canvas ref={ref} aria-hidden width={1000} height={Math.round(1000 * aspect)} className={className} style={{ display: 'block', width: '100%', height: 'auto', aspectRatio: `${1 / aspect}`, ...style }} />;
}
