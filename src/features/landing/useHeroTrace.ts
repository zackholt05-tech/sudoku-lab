/**
 * Solves the landing page's hero puzzle in the browser and returns the
 * recorded trace, so the hero replays a real run rather than an animation.
 * The solver code is loaded on demand, after first paint.
 */
'use client';

import { useEffect, useState } from 'react';
import type { Trace, TraceIndex } from '@/domain/solvers/trace';

/** The golden-suite expert puzzle (seeded gen-2, see domain/solvers/golden-data.ts). */
export const HERO_FIXTURE = 'rated-expert';

export interface HeroRun {
  trace: Trace;
  index: TraceIndex;
  /** Solver name as the Laboratory shows it. */
  solver: string;
  /** Typical untraced solve time on this device: the median of timed batches (see solveTiming.ts). */
  computeMs: number;
  /** Candidate removals recorded in the trace. */
  removals: number;
}

export type HeroState = { status: 'loading' } | { status: 'ready'; run: HeroRun } | { status: 'failed'; message: string };

export function useHeroTrace(): HeroState {
  const [state, setState] = useState<HeroState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [{ MAC }, { runSliced, runHeadless }, { indexTrace, eventAt, EV }, { goldenById }, { decodeBoard }, { typicalSolveMs }] = await Promise.all([
          import('@/domain/solvers/csp'),
          import('@/domain/solvers/run'),
          import('@/domain/solvers/trace'),
          import('@/domain/solvers/golden'),
          import('@/domain/sudoku/core'),
          import('./solveTiming'),
        ]);
        const fixture = goldenById(HERO_FIXTURE);
        if (!fixture) throw new Error('hero puzzle missing');
        const options = Object.fromEntries(MAC.options.map((o) => [o.key, o.default]));
        const givens = decodeBoard(fixture.givens);
        const config = { algorithmId: MAC.id, options, seed: 1, budget: { maxMs: 5000 } };
        const { result, trace } = await runSliced(MAC, givens, config, { trace: { maxEvents: 20_000 } });
        if (!trace || result.status !== 'solved') throw new Error(result.message ?? `solver ${result.status}`);
        // The replay shows the traced run; the caption's time comes from untraced runs.
        const computeMs = await typicalSolveMs(() => {
          const r = runHeadless(MAC, givens, config);
          if (r.status !== 'solved') throw new Error(r.message ?? `solver ${r.status}`);
        });
        let removals = 0;
        for (let i = 0; i < trace.recorded; i++) if (eventAt(trace, i).kind === EV.removeCandidate) removals++;
        if (!cancelled)
          setState({ status: 'ready', run: { trace, index: indexTrace(trace), solver: MAC.name, computeMs, removals } });
      } catch (e) {
        if (!cancelled) setState({ status: 'failed', message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
