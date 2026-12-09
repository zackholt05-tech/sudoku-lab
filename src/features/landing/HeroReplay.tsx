/**
 * Landing hero: replays a real MAC solver trace on the golden expert puzzle,
 * solved in the browser when the page loads. Candidates fall away as arc
 * consistency propagates, placements ink in, backtracks undo them. Playback
 * pauses off screen and in hidden tabs; with reduced motion it rests on a
 * mid-solve position until the visitor presses play. A dot-matrix meter
 * beside the caption counts the digits placed so far (one dot per placement),
 * and while the solve is still running the empty board shows a slow Game of
 * Life.
 */
'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { EV, TraceCursor, eventAt } from '@/domain/solvers/trace';
import { DotMatrix } from '@/components/fx/DotMatrix';
import { GameOfLife } from '@/components/fx/GameOfLife';
import { cx } from '@/components/ui/primitives';
import { type HeroRun, useHeroTrace } from './useHeroTrace';

/** Replay speed: the whole run takes about this long. */
const RUN_SECONDS = 18;
const HOLD_MS = 2600;

type Tone = 'place' | 'undo' | 'prune' | 'fail' | 'decision' | 'none';

function toneOf(kind: number): Tone {
  switch (kind) {
    case EV.assign:
    case EV.tryValue:
    case EV.solution:
      return 'place';
    case EV.unassign:
    case EV.backtrack:
    case EV.restoreCandidate:
      return 'undo';
    case EV.removeCandidate:
    case EV.propagate:
      return 'prune';
    case EV.contradiction:
      return 'fail';
    case EV.selectVariable:
      return 'decision';
    default:
      return 'none';
  }
}

const fmt = (n: number) => n.toLocaleString('en-US');
/** Two significant figures below 10 ms ("0.84", "1.6"), whole milliseconds above. */
const fmtMs = (ms: number) => (ms < 1 ? ms.toFixed(2) : ms < 10 ? ms.toFixed(1) : String(Math.round(ms)));

/**
 * How many times slower the replay runs than the solve itself, rounded to two
 * significant figures ("6,000"). Playback advances at least one event per
 * frame, so a short trace finishes in under RUN_SECONDS (frames at ~60 Hz).
 */
function slowdown(computeMs: number, events: number): string {
  const playbackMs = Math.min(RUN_SECONDS * 1000, (events / 60) * 1000);
  const ratio = playbackMs / Math.max(computeMs, 0.01);
  const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(ratio)) - 1);
  return fmt(Math.round(ratio / magnitude) * magnitude);
}

export function HeroReplay({ onRun }: { onRun?: (run: HeroRun) => void }) {
  const state = useHeroTrace();
  const run = state.status === 'ready' ? state.run : null;
  useEffect(() => {
    if (run) onRun?.(run);
  }, [run, onRun]);
  return run ? <Replay run={run} /> : <BoardFrame caption={state.status === 'failed' ? `The solver could not run here (${state.message}).` : 'Solving in your browser…'} />;
}

function Replay({ run }: { run: HeroRun }) {
  const { trace, index } = run;
  const total = trace.recorded;
  const cursor = useMemo(() => new TraceCursor(trace), [trace]);
  const reduced = useMemo(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const restAt = index.backtracks.length ? index.backtracks[Math.floor(index.backtracks.length / 2)] : Math.floor(total * 0.6);
  const [position, setPosition] = useState(reduced ? restAt : 0);
  const [playing, setPlaying] = useState(!reduced);
  const [visible, setVisible] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const posRef = useRef(position);
  useEffect(() => {
    posRef.current = position;
  }, [position]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.1 });
    io.observe(el);
    const onVis = () => setVisible(!document.hidden && el.getBoundingClientRect().bottom > 0);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    if (!playing || !visible) return;
    const rate = total / RUN_SECONDS / 1000;
    let last = performance.now();
    let held = 0;
    let frame = 0;
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      let p = posRef.current;
      if (p >= total) {
        held += dt;
        if (held >= HOLD_MS) {
          held = 0;
          p = 0;
        }
      } else p = Math.min(total, p + Math.max(1, rate * dt));
      if (p !== posRef.current) {
        posRef.current = p;
        setPosition(p);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, visible, total]);

  const pos = Math.floor(position);
  cursor.seek(pos);
  const values = Array.from(cursor.values);
  const display = cursor.displayDomains();
  const last = pos > 0 ? eventAt(trace, pos - 1) : null;
  const tone = last ? toneOf(last.kind) : 'none';
  const solved = pos >= total;
  const placed = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => values.reduce((n, v) => n + (v === d ? 1 : 0), 0));

  return (
    <BoardFrame
      ref={root}
      values={values}
      display={display}
      fixed={trace.initialValues}
      active={last && last.cell >= 0 && !solved ? last.cell : -1}
      tone={tone}
      meter={<PlacedMeter placed={placed} />}
      caption={
        <>
          <span className="text-fg-2">{run.solver}</span> on the expert puzzle from the golden suite. Solved in your browser in{' '}
          <span className="num-tabular text-fg">{fmtMs(run.computeMs)} ms</span>; replayed here in slow motion,
          about <span className="num-tabular">{slowdown(run.computeMs, total)}x</span> slower.
        </>
      }
      controls={
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (solved) setPosition(0);
              setPlaying((p) => !p || solved);
            }}
            aria-label={playing && !solved ? 'Pause the replay' : 'Play the replay'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center border border-line text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
          >
            {playing && !solved ? (
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                <path d="M3 2h2v8H3zM7 2h2v8H7z" fill="currentColor" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                <path d="M3 2l7 4-7 4z" fill="currentColor" />
              </svg>
            )}
          </button>
          <div className="relative min-w-0 flex-1">
            <div className="pointer-events-none absolute inset-x-0 -top-1.5 h-1.5" aria-hidden>
              {Array.from(index.backtracks, (b) => (
                <span key={b} className="absolute top-0 h-1.5 w-px bg-fg-3/60" style={{ left: `${(100 * b) / total}%` }} />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={total}
              value={pos}
              onChange={(e) => {
                setPlaying(false);
                setPosition(Number(e.target.value));
              }}
              aria-label="Replay position"
              aria-valuetext={`Event ${fmt(pos)} of ${fmt(total)}`}
              className="hero-scrub block w-full"
              style={{ ['--fill' as string]: `${(100 * pos) / total}%` }}
            />
          </div>
          <span className="w-[9.5rem] shrink-0 text-right text-[12px] text-fg-3 num-tabular">
            {solved ? 'Solved' : `Event ${fmt(pos)} of ${fmt(total)}`}
          </span>
        </div>
      }
    />
  );
}

/** Nine columns, one per digit, with one dot for each cell holding that digit. */
function PlacedMeter({ placed }: { placed: readonly number[] }) {
  const label = `Digits placed: ${placed.map((n, i) => `${i + 1}: ${n} of 9`).join(', ')}.`;
  return (
    <div className="shrink-0">
      <DotMatrix rows={9} cols={9} levels={placed.map((n) => n / 9)} size={6} gap={3} label={label} />
      <div aria-hidden className="mt-1 grid grid-cols-9 gap-[3px] text-center font-mono text-[9px] leading-none text-fg-3" style={{ width: 9 * 9 - 3 }}>
        {placed.map((_, i) => (
          <span key={i}>{i + 1}</span>
        ))}
      </div>
    </div>
  );
}

interface FrameProps {
  values?: readonly number[];
  display?: readonly number[];
  fixed?: ArrayLike<number>;
  active?: number;
  tone?: Tone;
  caption: React.ReactNode;
  controls?: React.ReactNode;
  meter?: React.ReactNode;
  ref?: React.Ref<HTMLDivElement>;
}

function BoardFrame({ values, display, fixed, active = -1, tone = 'none', caption, controls, meter, ref }: FrameProps) {
  return (
    <figure ref={ref} className="w-full">
      <div
        role="img"
        aria-label="A Sudoku board being solved: candidates are removed as constraints propagate and digits are placed."
        className="relative aspect-square w-full border-2 border-line-strong bg-panel [container-type:inline-size]"
      >
        {values ? null : <GameOfLife className="absolute inset-0 text-accent" cellSize={12} gap={2} density={0.22} maxOpacity={0.32} stepInterval={320} />}
        <div className="relative grid h-full w-full grid-cols-9 grid-rows-9" aria-hidden>
          {Array.from({ length: 81 }, (_, i) => (
            <Cell
              key={i}
              i={i}
              v={values?.[i] ?? 0}
              mask={display?.[i] ?? 0}
              given={!!fixed && fixed[i] !== 0}
              active={i === active}
              tone={i === active ? tone : 'none'}
            />
          ))}
        </div>
      </div>
      {/* A plate under the board keeps the controls and caption legible over the hero background. */}
      <div className="text-plate border-t-0 px-4 pt-1 pb-4">
        {controls}
        <figcaption className="mt-4 flex items-start justify-between gap-5 text-[13px] leading-relaxed text-fg-3">
          <span className="min-w-0">{caption}</span>
          {meter}
        </figcaption>
      </div>
    </figure>
  );
}

const Cell = memo(function Cell({ i, v, mask, given, active, tone }: { i: number; v: number; mask: number; given: boolean; active: boolean; tone: Tone }) {
  const r = Math.floor(i / 9);
  const c = i % 9;
  const ring = tone === 'undo' ? 'var(--warn)' : tone === 'fail' ? 'var(--err)' : 'var(--accent)';
  return (
    <div
      className="relative flex items-center justify-center"
      style={{
        borderRight: c === 8 ? undefined : `${c % 3 === 2 ? 2 : 1}px solid ${c % 3 === 2 ? 'var(--line-strong)' : 'var(--line)'}`,
        borderBottom: r === 8 ? undefined : `${r % 3 === 2 ? 2 : 1}px solid ${r % 3 === 2 ? 'var(--line-strong)' : 'var(--line)'}`,
        background: active ? 'var(--accent-selected)' : undefined,
        boxShadow: active ? `inset 0 0 0 1.5px ${ring}` : undefined,
      }}
    >
      {v ? (
        <span
          className={cx('font-display leading-none num-tabular', !given && 'hero-ink')}
          style={{ fontSize: '6.2cqi', fontWeight: given ? 420 : 300, color: given ? 'var(--given)' : 'var(--entered)' }}
        >
          {v}
        </span>
      ) : mask ? (
        <span className="grid h-full w-full grid-cols-3 grid-rows-3 p-[7%]">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
            <span key={d} className="flex items-center justify-center font-mono leading-none text-fg-3" style={{ fontSize: '2.3cqi', opacity: mask & (1 << (d - 1)) ? 0.85 : 0 }}>
              {d}
            </span>
          ))}
        </span>
      ) : null}
    </div>
  );
});
