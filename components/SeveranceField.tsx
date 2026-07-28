'use client';

import { useEffect, useRef } from 'react';

const DIGITS = '0123456789';
const BG = '#000306';

// The Severance background: a Macrodata-Refinement field. A loose grid of dim
// cyan digits that slowly undulate (per-digit sine drift), occasionally tremble
// and flip value — the "scary numbers." Deliberately smaller, dimmer and un-
// bloomed vs the board digits so the puzzle stays legible. Opaque canvas (it IS
// the background). Respects prefers-reduced-motion (static field).
export default function SeveranceField() {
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
    const fs = 16; // base glyph size (logical px)
    const gap = 50; // grid spacing
    let cols = 0;
    let rows = 0;
    // per-digit state (flat arrays, row-major over the grid)
    const bx: number[] = []; // base x
    const by: number[] = []; // base y
    const ch: string[] = []; // current glyph
    const size: number[] = [];
    const phase: number[] = [];
    const ampX: number[] = [];
    const ampY: number[] = [];
    const spd: number[] = []; // drift speed
    const alpha: number[] = []; // base opacity (kept low — this is wallpaper)
    const flipAt: number[] = []; // next value-flip time (s)
    let raf = 0;
    let t = 0;
    let start = 0;

    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const pick = () => DIGITS[(Math.random() * 10) | 0];

    function build() {
      const prev = cols * rows;
      W = window.innerWidth;
      H = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.round(W * dpr);
      canvas!.height = Math.round(H * dpr);
      canvas!.style.width = `${W}px`;
      canvas!.style.height = `${H}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const nCols = Math.ceil(W / gap) + 1;
      const nRows = Math.ceil(H / gap) + 1;
      // Reflow base positions for the whole grid; preserve existing per-digit
      // glyph + motion so a resize doesn't reshuffle the field into new numbers.
      let k = 0;
      for (let r = 0; r < nRows; r++) {
        for (let c = 0; c < nCols; c++, k++) {
          bx[k] = c * gap + gap * 0.5;
          by[k] = r * gap + gap * 0.5;
          if (k >= prev) {
            ch[k] = pick();
            size[k] = Math.round(fs * rand(0.7, 1.3));
            phase[k] = rand(0, Math.PI * 2);
            ampX[k] = rand(1, 4);
            ampY[k] = rand(2, 7);
            spd[k] = rand(0.15, 0.5);
            alpha[k] = rand(0.15, 0.46);
            flipAt[k] = rand(3, 12);
          }
        }
      }
      cols = nCols;
      rows = nRows;
      const n = cols * rows;
      bx.length = n;
      by.length = n;
      ch.length = n;
      size.length = n;
      phase.length = n;
      ampX.length = n;
      ampY.length = n;
      spd.length = n;
      alpha.length = n;
      flipAt.length = n;
    }

    function draw() {
      ctx!.fillStyle = BG;
      ctx!.fillRect(0, 0, W, H);
      ctx!.textAlign = 'center';
      ctx!.textBaseline = 'middle';
      const n = cols * rows;
      for (let k = 0; k < n; k++) {
        if (t > flipAt[k]) {
          ch[k] = pick();
          flipAt[k] = t + rand(3, 12);
        }
        // Slow per-digit undulation.
        let x = bx[k] + Math.sin(t * spd[k] + phase[k]) * ampX[k];
        let y = by[k] + Math.sin(t * spd[k] * 0.8 + phase[k] * 1.7) * ampY[k];
        // A rotating minority of digits "tremble" (the scary numbers).
        const band = (k * 13 + Math.floor(t * 0.5)) % 41;
        const trembling = band < 3;
        let a = alpha[k];
        if (trembling) {
          x += Math.sin(t * 42 + k) * 1.3;
          y += Math.cos(t * 47 + k * 1.7) * 1.3;
          a = Math.min(0.7, a + 0.2);
        }
        ctx!.font = `${size[k]}px 'Space Mono', ui-monospace, monospace`;
        ctx!.fillStyle = a > 0.4 ? `rgba(150, 255, 245, ${a})` : `rgba(0, 214, 236, ${a})`;
        ctx!.fillText(ch[k], x, y);
      }
    }

    function frame(ts: number) {
      if (!start) start = ts;
      t = (ts - start) / 1000;
      draw();
      raf = requestAnimationFrame(frame);
    }

    function drawStatic() {
      ctx!.fillStyle = BG;
      ctx!.fillRect(0, 0, W, H);
      ctx!.textAlign = 'center';
      ctx!.textBaseline = 'middle';
      const n = cols * rows;
      for (let k = 0; k < n; k++) {
        ctx!.font = `${size[k]}px 'Space Mono', ui-monospace, monospace`;
        ctx!.fillStyle = `rgba(0, 214, 236, ${alpha[k]})`;
        ctx!.fillText(ch[k], bx[k], by[k]);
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
