'use client';

import { useEffect, useRef } from 'react';

interface Node {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  col: string;
}

interface Pulse {
  a: number;
  b: number;
  t: number;
  speed: number;
  col: string;
}

const NODE_COLORS = ['#5264ff', '#5264ff', '#84caff', '#9b7cff'];
const PULSE_COLORS = ['#84caff', '#a9c8ff', '#7d8cff'];
const LINK = 150; // px — nodes closer than this get an edge

// The KARG "data field": a drifting node-link network with pulses routing along
// its edges — data flowing and being cleaned, echoing the maze/circuit logo —
// over a faint blueprint grid, a low histogram silhouette, and a slow scan
// sweep. Deliberately restrained so the board stays the hero. Respects
// prefers-reduced-motion (renders a static frame).
export default function DataField() {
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
    let nodes: Node[] = [];
    let pulses: Pulse[] = [];
    let bars: number[] = [];
    let raf = 0;
    let lastSpawn = 0;

    const rand = (a: number, b: number) => a + Math.random() * (b - a);

    // Soft blue glow sprite reused for pulses and bright nodes.
    const glow = document.createElement('canvas');
    glow.width = glow.height = 32;
    {
      const g = glow.getContext('2d')!;
      const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      rg.addColorStop(0, 'rgba(132,202,255,0.9)');
      rg.addColorStop(0.4, 'rgba(82,100,255,0.3)');
      rg.addColorStop(1, 'rgba(82,100,255,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, 32, 32);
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

      const count = Math.min(70, Math.max(24, Math.round((W * H) / 26000)));
      nodes = [];
      for (let i = 0; i < count; i++) {
        const big = Math.random() < 0.15;
        nodes.push({
          x: Math.random() * W,
          y: Math.random() * H,
          vx: rand(-0.12, 0.12),
          vy: rand(-0.12, 0.12),
          r: big ? rand(1.8, 2.6) : rand(0.8, 1.5),
          col: NODE_COLORS[Math.floor(Math.random() * NODE_COLORS.length)],
        });
      }
      pulses = [];
      const barCount = Math.max(16, Math.round(W / 46));
      bars = [];
      for (let i = 0; i < barCount; i++) bars.push(rand(0.15, 1));
    }

    function links(): [number, number][] {
      const out: [number, number][] = [];
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          if (dx * dx + dy * dy < LINK * LINK) out.push([i, j]);
        }
      }
      return out;
    }

    function draw(t: number, edges: [number, number][]) {
      ctx!.clearRect(0, 0, W, H);

      // blueprint grid
      const step = 46;
      ctx!.lineWidth = 1;
      ctx!.strokeStyle = 'rgba(82,100,255,0.04)';
      ctx!.beginPath();
      for (let x = step / 2; x < W; x += step) {
        ctx!.moveTo(x, 0);
        ctx!.lineTo(x, H);
      }
      for (let y = step / 2; y < H; y += step) {
        ctx!.moveTo(0, y);
        ctx!.lineTo(W, y);
      }
      ctx!.stroke();

      // histogram silhouette along the bottom (data viz)
      const bw = W / bars.length;
      for (let i = 0; i < bars.length; i++) {
        const h = (0.5 + 0.5 * Math.sin(t * 0.0004 + i * 0.5)) * bars[i] * H * 0.14 + 4;
        ctx!.fillStyle = i % 3 === 0 ? 'rgba(132,202,255,0.05)' : 'rgba(82,100,255,0.055)';
        ctx!.fillRect(i * bw + 1, H - h, bw - 2, h);
      }

      // edges
      for (const [i, j] of edges) {
        const a = nodes[i];
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        ctx!.strokeStyle = `rgba(96,120,220,${(1 - d / LINK) * 0.22})`;
        ctx!.lineWidth = 1;
        ctx!.beginPath();
        ctx!.moveTo(a.x, a.y);
        ctx!.lineTo(b.x, b.y);
        ctx!.stroke();
      }

      // nodes — small squares (angular, on brand)
      for (const n of nodes) {
        if (n.r > 1.7) {
          ctx!.drawImage(glow, n.x - 9, n.y - 9, 18, 18);
        }
        ctx!.fillStyle = n.col;
        ctx!.fillRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2);
      }

      // routing pulses
      for (const p of pulses) {
        const a = nodes[p.a];
        const b = nodes[p.b];
        if (!a || !b) continue;
        const x = a.x + (b.x - a.x) * p.t;
        const y = a.y + (b.y - a.y) * p.t;
        ctx!.drawImage(glow, x - 8, y - 8, 16, 16);
        ctx!.fillStyle = p.col;
        ctx!.fillRect(x - 1.5, y - 1.5, 3, 3);
      }

      // slow scan sweep
      if (!reduced) {
        const sy = ((t * 0.02) % (H + 120)) - 60;
        const grd = ctx!.createLinearGradient(0, sy - 60, 0, sy + 60);
        grd.addColorStop(0, 'rgba(82,100,255,0)');
        grd.addColorStop(0.5, 'rgba(82,100,255,0.05)');
        grd.addColorStop(1, 'rgba(82,100,255,0)');
        ctx!.fillStyle = grd;
        ctx!.fillRect(0, sy - 60, W, 120);
      }
    }

    function frame(now: number) {
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < -5) n.x = W + 5;
        else if (n.x > W + 5) n.x = -5;
        if (n.y < -5) n.y = H + 5;
        else if (n.y > H + 5) n.y = -5;
      }
      const edges = links();
      if (now - lastSpawn > 420 && edges.length && pulses.length < 30) {
        const [i, j] = edges[Math.floor(Math.random() * edges.length)];
        const fwd = Math.random() < 0.5;
        pulses.push({
          a: fwd ? i : j,
          b: fwd ? j : i,
          t: 0,
          speed: rand(0.004, 0.011),
          col: PULSE_COLORS[Math.floor(Math.random() * PULSE_COLORS.length)],
        });
        lastSpawn = now;
      }
      for (const p of pulses) p.t += p.speed;
      pulses = pulses.filter((p) => p.t <= 1);
      draw(now, edges);
      raf = requestAnimationFrame(frame);
    }

    build();
    if (reduced) {
      const edges = links();
      for (let k = 0; k < Math.min(8, edges.length); k++) {
        const [i, j] = edges[k];
        pulses.push({ a: i, b: j, t: rand(0.3, 0.7), speed: 0, col: PULSE_COLORS[0] });
      }
      draw(0, edges);
    } else {
      raf = requestAnimationFrame(frame);
    }

    const onResize = () => {
      build();
      if (reduced) draw(0, links());
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return <canvas ref={ref} className="starfield" aria-hidden="true" />;
}
