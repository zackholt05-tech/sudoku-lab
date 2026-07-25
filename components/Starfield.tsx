'use client';

import { useEffect, useRef } from 'react';

interface Star {
  x: number;
  y: number;
  r: number;
  a: number; // base alpha
  tw: number; // twinkle phase
  ts: number; // twinkle speed
  col: string;
  depth: number; // 0 far .. 1 near (parallax)
}

const STAR_COLORS = ['#ffffff', '#dfe8ff', '#c3d4ff', '#fff2d6', '#ffe0c8', '#eaf0ff'];

// A realistic deep-space backdrop: layered nebula clouds + a faint Milky-Way
// dust band pre-rendered once, with hundreds of twinkling, slowly-drifting
// stars on top. Respects prefers-reduced-motion (renders a static frame).
export default function Starfield() {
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
    let stars: Star[] = [];
    let nebula: HTMLCanvasElement | null = null;
    let raf = 0;

    const rand = (a: number, b: number) => a + Math.random() * (b - a);

    // Soft white glow sprite reused for bright stars (cheaper than shadowBlur).
    const glow = document.createElement('canvas');
    glow.width = glow.height = 32;
    {
      const g = glow.getContext('2d')!;
      const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      rg.addColorStop(0, 'rgba(255,255,255,0.95)');
      rg.addColorStop(0.35, 'rgba(255,255,255,0.35)');
      rg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, 32, 32);
    }

    function buildNebula() {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d')!;
      const blobs = [
        { x: 0.18, y: 0.16, r: 0.62, col: 'rgba(124,77,255,0.15)' },
        { x: 0.86, y: 0.26, r: 0.55, col: 'rgba(40,120,220,0.12)' },
        { x: 0.62, y: 0.82, r: 0.72, col: 'rgba(20,180,200,0.09)' },
        { x: 0.08, y: 0.88, r: 0.5, col: 'rgba(150,60,200,0.10)' },
      ];
      for (const b of blobs) {
        const R = b.r * Math.max(W, H);
        const rg = g.createRadialGradient(b.x * W, b.y * H, 0, b.x * W, b.y * H, R);
        rg.addColorStop(0, b.col);
        rg.addColorStop(1, 'transparent');
        g.fillStyle = rg;
        g.fillRect(0, 0, W, H);
      }
      // Faint Milky-Way dust band (diagonal), plus a scatter of dim dust stars.
      g.save();
      g.translate(W * 0.5, H * 0.5);
      g.rotate(-0.5);
      const band = g.createLinearGradient(0, -H * 0.2, 0, H * 0.2);
      band.addColorStop(0, 'transparent');
      band.addColorStop(0.5, 'rgba(180,200,255,0.05)');
      band.addColorStop(1, 'transparent');
      g.fillStyle = band;
      g.fillRect(-W, -H * 0.2, W * 2, H * 0.4);
      g.fillStyle = '#ffffff';
      const dust = Math.round(W * 0.35);
      for (let i = 0; i < dust; i++) {
        g.globalAlpha = rand(0.08, 0.4);
        g.beginPath();
        g.arc(rand(-W, W), rand(-H * 0.17, H * 0.17), Math.random() * 0.9, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
      g.restore();
      nebula = c;
    }

    function build() {
      W = window.innerWidth;
      H = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.round(W * dpr);
      canvas!.height = Math.round(H * dpr);
      canvas!.style.width = `${W}px`;
      canvas!.style.height = `${H}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(1600, Math.round((W * H) / 1500));
      stars = [];
      for (let i = 0; i < count; i++) {
        const depth = Math.random();
        const big = Math.random() < 0.04;
        stars.push({
          x: Math.random() * W,
          y: Math.random() * H,
          r: (0.4 + depth * 1.3) * (big ? 2.4 : 1),
          a: rand(0.25, 0.9),
          tw: Math.random() * Math.PI * 2,
          ts: rand(0.4, 1.5),
          col: STAR_COLORS[Math.floor(Math.random() * STAR_COLORS.length)],
          depth,
        });
      }
      buildNebula();
    }

    function draw(t: number) {
      ctx!.clearRect(0, 0, W, H);
      if (nebula) ctx!.drawImage(nebula, 0, 0);
      for (const s of stars) {
        const alpha = reduced ? s.a : s.a * (0.55 + 0.45 * Math.sin(t * 0.001 * s.ts + s.tw));
        ctx!.globalAlpha = Math.max(0, alpha);
        if (s.r > 1.8) {
          const gs = s.r * 7;
          ctx!.drawImage(glow, s.x - gs / 2, s.y - gs / 2, gs, gs);
        }
        ctx!.fillStyle = s.col;
        ctx!.beginPath();
        ctx!.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx!.fill();
      }
      ctx!.globalAlpha = 1;
    }

    function frame(now: number) {
      for (const s of stars) {
        s.x -= 0.002 + s.depth * 0.006; // slow parallax drift
        if (s.x < -3) {
          s.x = W + 3;
          s.y = Math.random() * H;
        }
      }
      draw(now);
      raf = requestAnimationFrame(frame);
    }

    build();
    if (reduced) draw(0);
    else raf = requestAnimationFrame(frame);

    const onResize = () => {
      build();
      if (reduced) draw(0);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return <canvas ref={ref} className="starfield" aria-hidden="true" />;
}
