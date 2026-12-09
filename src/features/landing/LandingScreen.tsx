/**
 * The Sudoku Lab landing page. Everything it shows is real: the hero replays
 * a solver run computed in the visitor's browser, and the figures under it
 * are read from that run. Module cards link into the workstation; the Neural
 * Lab is marked as in training until its models ship. The heavier effects
 * (the 3D grid and the chrome lettering) load only as the closing section
 * comes into view.
 */
'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChromeType } from '@/components/fx/ChromeType';
import { GlowingCard } from '@/components/fx/GlowingCard';
import { MetallicLink } from '@/components/fx/MetallicButton';
import { PixelField } from '@/components/fx/PixelField';
import { TiltCard } from '@/components/fx/TiltCard';
import { IconMoon, IconSun } from '@/components/ui/icons';
import { IconButton, cx } from '@/components/ui/primitives';
import { ABOUT, MODULES } from '@/components/shell/modules';
import { Wordmark } from '@/components/shell/Wordmark';
import { resolveTheme, useApp } from '@/state/app-store';
import { FullscreenMenu, type MenuEntry } from './FullscreenMenu';
import { HeroReplay } from './HeroReplay';
import type { HeroRun } from './useHeroTrace';

const MODULE_COPY: Record<string, { lead: string; detail: string; cta?: string; status?: string }> = {
  play: { lead: 'Play with explained hints', detail: 'Every hint names its technique and shows the evidence cells before it changes the board. Sessions resume after a reload.', cta: 'Start a puzzle' },
  review: { lead: 'Replay every decision', detail: 'Step through a finished session move by move, with each action classified and the evidence behind it.' },
  laboratory: { lead: 'Race the classical solvers', detail: 'Backtracking, constraint propagation, exact cover and SAT on the same puzzle, traced event by event and benchmarked.' },
  information: { lead: 'Measure what each move reveals', detail: 'Candidate entropy per cell and unit, and how many bits each placement removes from the puzzle.' },
  analytics: { lead: 'See how you solve', detail: 'Solve times, accuracy, stalls and where on the board your attention goes, across every stored session.' },
  neural: { lead: 'Neural models in the browser', detail: 'Graph, recurrent and transformer models trained on a fixed corpus, run locally and compared with the classical solvers.', status: 'In training' },
};

const PRINCIPLES = [
  { title: 'Local-first', body: 'Sessions are stored in this browser. There is no account, and nothing you play is sent anywhere.' },
  { title: 'Explained, not scored', body: 'No streaks, points or penalties. The lab tells you why a move works, then lets you decide.' },
  { title: 'Reproducible', body: 'Puzzles and solver runs are seeded and versioned, so the same seed gives the same trace on every device.' },
];

const fmt = (n: number) => n.toLocaleString('en-US');

const MENU: MenuEntry[] = [
  ...MODULES.map((m) => ({ id: m.id, title: m.title, href: m.href, lead: MODULE_COPY[m.id].lead, status: MODULE_COPY[m.id].status })),
  { id: 'about', title: ABOUT.title, href: ABOUT.href, lead: 'Behind the Lab' },
];

const Grid3D = dynamic(() => import('@/components/fx/Grid3D'), { ssr: false, loading: () => null });

export function LandingScreen() {
  const [run, setRun] = useState<HeroRun | null>(null);
  const onRun = useCallback((r: HeroRun) => setRun(r), []);
  return (
    <div className="min-h-dvh bg-canvas text-fg">
      <LandingHeader />
      <main id="main">
        <section className="relative isolate overflow-hidden border-b border-line">
          <PixelField origin={[74, 46]} />
          <div className="relative z-10 mx-auto grid max-w-[1240px] items-center gap-12 px-5 pt-14 pb-16 md:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] lg:gap-16 lg:pt-24 lg:pb-24">
            <div className="text-plate -mx-5 border-x-0 px-5 py-8 sm:mx-0 sm:border-x sm:p-9 lg:-ml-10 lg:p-10">
              <p className="lab-rise font-display text-[13px] font-medium text-fg-3" style={{ animationDelay: '0ms' }}>
                A Sudoku research workstation by <strong className="font-bold text-fg-2">Zackary Holt</strong>
              </p>
              <h1 className="mt-5 font-display text-[clamp(44px,6.4vw,92px)] leading-[0.95] font-medium tracking-[-0.035em]">
                <span className="lab-rise block" style={{ animationDelay: '80ms' }}>
                  Every move,
                </span>
                <span className="lab-rise metal-text block pb-[0.08em]" style={{ animationDelay: '180ms' }}>
                  measured.
                </span>
              </h1>
              <span className="lab-rule metal-brushed mt-7 block h-[3px] w-28" style={{ animationDelay: '360ms' }} aria-hidden />
              <p className="lab-rise mt-7 max-w-[34rem] text-[17px] leading-relaxed text-fg-2" style={{ animationDelay: '420ms' }}>
                Play with hints that explain themselves, replay your decisions, trace classical solvers step by step and see how much information
                each placement removes. It all runs in your browser.
              </p>
              <div className="lab-rise mt-9 flex flex-wrap items-center gap-3" style={{ animationDelay: '520ms' }}>
                <MetallicLink href="/play/">Start playing</MetallicLink>
                <Link
                  href="/laboratory/"
                  className="inline-flex h-11 items-center border border-line-strong px-5 text-[15px] font-medium text-fg transition-colors hover:border-fg-3 hover:bg-elevated"
                >
                  Open the laboratory
                </Link>
              </div>
            </div>
            <div className="lab-rise w-full justify-self-center lg:justify-self-end" style={{ animationDelay: '260ms' }}>
              <HeroReplay onRun={onRun} />
            </div>
          </div>
        </section>

        <StatBand run={run} />

        <section aria-labelledby="modules-h" className="border-b border-line">
          <div className="mx-auto max-w-[1240px] px-5 py-20 md:px-8 lg:py-28">
            <Reveal>
              <p className="font-display text-[13px] font-medium text-fg-3">Six instruments</p>
              <h2 id="modules-h" className="mt-3 text-[clamp(30px,3.6vw,48px)] leading-[1.05] tracking-[-0.025em] text-balance">
                One puzzle, seen from every side.
              </h2>
            </Reveal>
            <div className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {MODULES.map((m, i) => {
                const copy = MODULE_COPY[m.id];
                const live = !copy.status;
                const body = (
                  <>
                    <div className="flex h-6 items-center justify-between">
                      <span className="font-mono text-[12px] text-fg-3 num-tabular">{String(i + 1).padStart(2, '0')}</span>
                      {copy.status ? <span className="border border-line-strong px-2 py-0.5 font-display text-[12px] font-medium text-fg-2">{copy.status}</span> : null}
                    </div>
                    <div className="mt-10 text-accent">
                      <m.Icon size={26} />
                    </div>
                    <h3 className="mt-5 text-[22px] leading-tight tracking-[-0.01em]">{m.title}</h3>
                    <p className="mt-1 font-display text-[15px] font-medium text-fg-2">{copy.lead}</p>
                    <p className="mt-3 text-[14px] leading-relaxed text-fg-3">{copy.detail}</p>
                    {live ? (
                      <span className="mt-6 inline-flex items-center gap-2 font-display text-[14px] font-medium text-accent">
                        {copy.cta ?? `Open ${m.title}`}
                        <span aria-hidden className="transition-transform group-hover:translate-x-1">
                          →
                        </span>
                      </span>
                    ) : null}
                  </>
                );
                return (
                  <Reveal key={m.id} delay={i * 60} className="h-full">
                    <TiltCard className="h-full border border-line bg-panel transition-colors hover:border-line-strong">
                      {live ? (
                        <Link href={m.href} className="group block h-full p-7">
                          {body}
                        </Link>
                      ) : (
                        <div className="h-full p-7">{body}</div>
                      )}
                    </TiltCard>
                  </Reveal>
                );
              })}
            </div>
          </div>
        </section>

        <section aria-labelledby="principles-h" className="border-b border-line">
          <div className="mx-auto max-w-[1240px] px-5 py-20 md:px-8 lg:py-24">
            <h2 id="principles-h" className="sr-only">
              Principles
            </h2>
            <div className="grid gap-px border-y border-line bg-line md:grid-cols-3">
              {PRINCIPLES.map((p, i) => (
                <div key={p.title} className="bg-canvas py-8 md:px-8 md:first:pl-0 md:last:pr-0">
                  <Reveal delay={i * 80}>
                    <h3 className="text-[20px] tracking-[-0.01em]">{p.title}</h3>
                    <p className="mt-3 max-w-[22rem] text-[15px] leading-relaxed text-fg-2">{p.body}</p>
                  </Reveal>
                </div>
              ))}
            </div>
          </div>
        </section>

        <ClosingSection />
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-[13px] text-fg-3 md:px-8">
          <Wordmark />
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <span>Local-only. No network required after the page loads.</span>
            <Link href={ABOUT.href} className="font-display text-[14px] font-medium text-fg-2 underline-offset-4 transition-colors hover:text-fg hover:underline">
              About
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function ClosingSection() {
  const ref = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        setNear(true);
        io.disconnect();
      },
      { rootMargin: '400px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section ref={ref} aria-labelledby="close-h" className="relative isolate overflow-hidden">
      {near ? <Grid3D className="absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,transparent,#000_30%)]" /> : null}
      <div className="mx-auto grid max-w-[1240px] items-center gap-10 px-5 py-24 md:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:py-32">
        <Reveal className="text-plate -mx-5 border-x-0 px-5 py-8 sm:mx-0 sm:border-x sm:p-9 lg:-ml-10 lg:p-10">
          <h2 id="close-h" className="text-[clamp(40px,5.6vw,80px)] leading-[0.95] tracking-[-0.035em]">
            Open the <span className="metal-text">lab.</span>
          </h2>
          <p className="mt-5 max-w-[30rem] text-[16px] leading-relaxed text-fg-2">Start a puzzle now. Your first session stays in this browser and is ready to review the moment you finish.</p>
          <MetallicLink href="/play/" size="lg" className="mt-9">
            Start playing →
          </MetallicLink>
        </Reveal>
        <Reveal delay={120} className="hidden lg:block">
          <ChromeType text="Lab." aspect={0.62} />
        </Reveal>
      </div>
    </section>
  );
}

function LandingHeader() {
  const { prefs, loadPrefs, setPrefs } = useApp();
  useEffect(() => {
    loadPrefs();
  }, [loadPrefs]);
  const dark = resolveTheme(prefs.theme) === 'dark';
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/90 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1240px] items-center gap-6 px-5 md:px-8">
        <Link href="/" aria-label="Sudoku Lab home">
          <Wordmark />
        </Link>
        <nav aria-label="Modules" className="hidden items-center gap-5 lg:flex">
          {MODULES.filter((m) => m.id !== 'neural').map((m) => (
            <Link key={m.id} href={m.href} className="font-display text-[14px] font-medium text-fg-3 transition-colors hover:text-fg">
              {m.title}
            </Link>
          ))}
          <span aria-hidden className="h-4 w-px bg-line" />
          <Link href={ABOUT.href} className="font-display text-[14px] font-medium text-fg-3 transition-colors hover:text-fg">
            {ABOUT.label}
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <FullscreenMenu entries={MENU} />
          <IconButton label={dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => setPrefs({ theme: dark ? 'light' : 'dark' })}>
            {dark ? <IconSun /> : <IconMoon />}
          </IconButton>
          <Link href="/play/" className="metal-polished hidden h-9 items-center px-4 text-[14px] font-medium sm:inline-flex">
            Open the lab
          </Link>
        </div>
      </div>
    </header>
  );
}

function StatBand({ run }: { run: HeroRun | null }) {
  const items = run
    ? [
        { value: run.trace.recorded, label: 'trace events recorded', note: `${run.solver}, one run` },
        { value: run.removals, label: 'candidate removals', note: 'by propagation and arc consistency, counted per event' },
        { value: run.index.decisions.length, label: 'search decisions', note: `${fmt(run.index.backtracks.length)} of them undone by backtracking` },
        { value: run.computeMs, label: 'milliseconds to solve', note: 'measured on this device just now', decimals: run.computeMs < 1 ? 2 : run.computeMs < 10 ? 1 : 0 },
      ]
    : null;
  return (
    <section aria-label="This run in numbers" className="border-b border-line">
      <div className="mx-auto grid max-w-[1240px] grid-cols-1 gap-3 px-5 py-10 sm:grid-cols-2 md:px-8 lg:grid-cols-4">
        {(items ?? Array.from({ length: 4 }, () => null)).map((it, i) => (
          <GlowingCard key={i} delay={i * 2.25} className="h-full">
            <div className="metal-text font-display text-[clamp(36px,4vw,54px)] leading-none font-light tracking-[-0.02em] num-tabular">
              {it ? <CountUp value={it.value} decimals={it.decimals ?? 0} /> : <span>—</span>}
            </div>
            <div className="mt-4 font-display text-[14px] font-medium text-fg-2">{it?.label ?? 'Solving…'}</div>
            <div className="mt-1 text-[13px] leading-snug text-fg-3">{it?.note ?? '\u00a0'}</div>
          </GlowingCard>
        ))}
      </div>
    </section>
  );
}

function CountUp({ value, decimals }: { value: number; decimals: number }) {
  // Rendered only after the client-side solve, so window is available here.
  const [reduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [counted, setCounted] = useState(0);
  const shown = reduced ? value : counted;
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    let frame = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        const t0 = performance.now();
        const step = (now: number) => {
          const k = Math.min(1, (now - t0) / 1100);
          setCounted(value * (1 - (1 - k) ** 3));
          if (k < 1) frame = requestAnimationFrame(step);
        };
        frame = requestAnimationFrame(step);
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value, reduced]);
  return (
    <span ref={ref}>
      {decimals ? shown.toFixed(decimals) : fmt(Math.round(shown))}
    </span>
  );
}

function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={cx('reveal', shown && 'reveal-in', className)} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}
