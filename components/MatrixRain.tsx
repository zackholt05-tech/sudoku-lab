'use client';

import { useEffect, useRef } from 'react';

// Half-width katakana (U+FF66–U+FF9D) + digits — the falling glyphs.
const GLYPHS = (() => {
  let s = '0123456789';
  for (let c = 0xff66; c <= 0xff9d; c++) s += String.fromCharCode(c);
  return s;
})();

const BG = '#04110a';

// The Matrix background: green-on-black digital rain. Columns of katakana +
// digits fall at varied speeds with a bright white head and a green trail that
// fades to black (a translucent bg fill each frame does the fading; the previous
// head is recolored green so the leading glyph stays bright). Opaque canvas — it
// IS the background. Respects prefers-reduced-motion (static code field).
export default function MatrixRain() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0;
    let H = 0;
    let dpr = 1;
    const fs = 16; // glyph cell size (logical px)
    let cols = 0;
    const drops: number[] = []; // head position per column, in rows (float)
    const speed: number[] = []; // rows per frame (<1 so no gaps)
    const lastRow: number[] = []; // last integer row a head was drawn at
    const prevY: number[] = []; // previous head y (px), recolored green
    const prevCh: string[] = [];
    let raf = 0;

    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const pick = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

    function build() {
      const prevCols = cols;
      W = window.innerWidth;
      H = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.round(W * dpr);
      canvas!.height = Math.round(H * dpr);
      canvas!.style.width = `${W}px`;
      canvas!.style.height = `${H}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(W / fs);
      // Preserve existing columns so a resize (e.g. mobile browser-chrome
      // show/hide) doesn't teleport falling rain; only stagger new columns and
      // drop any that no longer fit.
      for (let i = prevCols; i < cols; i++) {
        drops[i] = rand(-20, H / fs);
        speed[i] = rand(0.4, 0.9);
        lastRow[i] = -999;
        prevY[i] = -1;
        prevCh[i] = pick();
      }
      drops.length = cols;
      speed.length = cols;
      lastRow.length = cols;
      prevY.length = cols;
      prevCh.length = cols;
      ctx!.fillStyle = BG;
      ctx!.fillRect(0, 0, W, H);
    }

    function draw() {
      // fade the previous frame → trails, and keep the bg black
      ctx!.fillStyle = 'rgba(4, 17, 10, 0.065)';
      ctx!.fillRect(0, 0, W, H);
      ctx!.font = `${fs}px 'Space Mono', 'MS Gothic', monospace`;
      ctx!.textBaseline = 'top';

      for (let i = 0; i < cols; i++) {
        const row = Math.floor(drops[i]);
        if (row >= 0 && row !== lastRow[i]) {
          const x = i * fs;
          const y = row * fs;
          // recolor the previous head to green so the trail behind is green
          if (prevY[i] >= 0) {
            ctx!.fillStyle = '#39ff6a';
            ctx!.fillText(prevCh[i], x, prevY[i]);
          }
          // draw the new leading head bright (occasionally pure white)
          const ch = pick();
          ctx!.fillStyle = Math.random() < 0.15 ? '#ffffff' : '#d9ffe6';
          ctx!.fillText(ch, x, y);
          prevCh[i] = ch;
          prevY[i] = y;
          lastRow[i] = row;
        }
        drops[i] += speed[i];
        if (drops[i] * fs > H && Math.random() > 0.98) {
          drops[i] = rand(-30, -2);
          speed[i] = rand(0.4, 0.9);
          lastRow[i] = -999;
          prevY[i] = -1;
        }
      }
    }

    function frame() {
      draw();
      raf = requestAnimationFrame(frame);
    }

    function drawStatic() {
      ctx!.fillStyle = BG;
      ctx!.fillRect(0, 0, W, H);
      ctx!.font = `${fs}px 'Space Mono', 'MS Gothic', monospace`;
      ctx!.textBaseline = 'top';
      const rows = Math.ceil(H / fs);
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          if (Math.random() < 0.55) continue; // sparse
          ctx!.fillStyle = `rgba(57, 255, 106, ${rand(0.15, 0.85)})`;
          ctx!.fillText(pick(), c * fs, r * fs);
        }
      }
    }

    build();
    if (reduced) drawStatic();
    else raf = requestAnimationFrame(frame);

    const onResize = () => {
      build();
      if (reduced) drawStatic();
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return <canvas ref={ref} className="starfield" aria-hidden="true" />;
}
