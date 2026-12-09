/**
 * Neural Lab module. A hero that runs the recurrent model live, the
 * headline results, then four sections: the workbench (any model on any
 * board), search with and without a model, the published results, and how
 * they were produced. Every number is read from the published results,
 * the model registry, or a measurement made in this browser. The runtime
 * and models load only on this page, in a worker, after first paint.
 */
'use client';

import Link from 'next/link';
import { Suspense } from 'react';
import { GlowingCard } from '@/components/fx/GlowingCard';
import { PixelField } from '@/components/fx/PixelField';
import { Reveal } from '@/components/fx/Reveal';
import { LoadingState } from '@/components/ui/primitives';
import { ConvergenceHero } from './ConvergenceHero';
import { MODEL_IDS, PARITY, RESULTS, fmtInt, pct } from './data';
import { MethodSection } from './MethodSection';
import { ResultsSection } from './ResultsSection';
import { Workspace } from './Workspace';

const RRN = RESULTS.models['rrn-small'];
const parityPuzzles = Object.values(PARITY.cohorts).reduce((n, c) => n + c.puzzles, 0);
const parityExact = Object.values(PARITY.cohorts).every((c) =>
  Object.values(c.models).every((m) => m.browser.exactPuzzles === m.python.exactPuzzles && Math.abs(m.browser.cellAccuracy - m.python.cellAccuracy) < 5e-5),
);

const HEADLINES = [
  {
    value: pct(RRN.cohorts.test.cellAccuracyMasked.value),
    label: 'of empty cells right in one pass',
    note: `Recurrent model on ${fmtInt(RRN.cohorts.test.puzzles)} held-out puzzles (95% CI ${pct(RRN.cohorts.test.cellAccuracyMasked.lo)}–${pct(RRN.cohorts.test.cellAccuracyMasked.hi)}).`,
  },
  {
    value: pct(RRN.cohorts.test.greedySolve?.value),
    label: 'solved by greedy decoding',
    note: 'One placement per forward pass, most confident cell first; every board checked by the validator.',
  },
  {
    value: pct(RRN.cohorts['ood-search'].greedySolve?.value),
    label: 'when the puzzle needs search',
    note: `${fmtInt(RRN.cohorts['ood-search'].puzzles)} puzzles the rating engine cannot finish by logic; none were trained on.`,
  },
  {
    value: parityExact ? 'Identical' : 'Differs',
    label: 'browser and Python scores',
    note: `All ${MODEL_IDS.length} models re-scored on ${fmtInt(parityPuzzles)} puzzles with the runtime this page uses.`,
  },
];

const SECTIONS = [
  { id: 'workbench', label: 'Workbench' },
  { id: 'search', label: 'Search' },
  { id: 'results', label: 'Results' },
  { id: 'method', label: 'Method' },
];

export function NeuralScreen() {
  return (
    <div className="bg-canvas text-fg">
      <section className="relative isolate overflow-hidden border-b border-line">
        <PixelField origin={[76, 42]} />
        <div className="relative z-10 mx-auto grid max-w-[1320px] items-center gap-10 px-4 pt-10 pb-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] lg:gap-14 lg:pt-16 lg:pb-16">
          <div className="text-plate -mx-4 border-x-0 px-5 py-8 sm:mx-0 sm:border-x sm:p-9">
            <p className="lab-rise font-display text-[13px] font-medium text-fg-3" style={{ animationDelay: '0ms' }}>
              Plan {RESULTS.plan} · {MODEL_IDS.length} models · trained on {fmtInt(RESULTS.corpus.stats.bySplit.train)} generated puzzles
            </p>
            <h1 className="lab-rise mt-5 font-display text-[clamp(44px,6.4vw,88px)] leading-[0.95] font-medium tracking-[-0.035em]" style={{ animationDelay: '80ms' }}>
              Neural <span className="metal-text pb-[0.08em]">Lab</span>
            </h1>
            <span className="lab-rule metal-brushed mt-7 block h-[3px] w-28" style={{ animationDelay: '300ms' }} aria-hidden />
            <p className="lab-rise mt-7 max-w-[36rem] text-[17px] leading-relaxed text-fg-2" style={{ animationDelay: '360ms' }}>
              Small networks that read a Sudoku board and guess every empty cell at once. They run here, in your browser, and every board they complete
              is checked by the same validator as the classical solvers.
            </p>
            <p className="lab-rise mt-4 max-w-[36rem] text-[15px] leading-relaxed text-fg-3" style={{ animationDelay: '420ms' }}>
              Watch the recurrent model sharpen its guess over eight rounds, try any model on any board, and see whether a model&rsquo;s hunches make
              an exact search any shorter.
            </p>
            <nav aria-label="Neural Lab sections" className="lab-rise mt-8 flex flex-wrap gap-2" style={{ animationDelay: '500ms' }}>
              {SECTIONS.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className="inline-flex h-9 items-center border border-line-strong px-3.5 font-display text-[14px] font-medium text-fg-2 transition-colors hover:border-fg-3 hover:bg-elevated hover:text-fg"
                >
                  {s.label}
                </a>
              ))}
            </nav>
          </div>
          <div className="lab-rise w-full justify-self-center lg:justify-self-end" style={{ animationDelay: '220ms' }}>
            <ConvergenceHero />
          </div>
        </div>
      </section>

      <section aria-label="Headline results" className="border-b border-line">
        <div className="mx-auto grid max-w-[1320px] grid-cols-1 gap-3 px-4 py-8 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          {HEADLINES.map((h, i) => (
            <GlowingCard key={h.label} delay={i * 2.25} className="h-full">
              <div className="metal-text font-display text-[clamp(34px,3.6vw,50px)] leading-none font-light tracking-[-0.02em] num-tabular">{h.value}</div>
              <div className="mt-4 font-display text-[14px] font-medium text-fg-2">{h.label}</div>
              <div className="mt-1 text-[13px] leading-snug text-fg-3">{h.note}</div>
            </GlowingCard>
          ))}
        </div>
      </section>

      <div className="mx-auto max-w-[1320px] space-y-20 px-4 py-14 sm:px-6 lg:py-20">
        <Suspense fallback={<LoadingState label="Loading the workbench…" />}>
          <Workspace />
        </Suspense>
        <ResultsSection />
        <MethodSection />
        <Reveal>
          <p className="border-t border-line pt-6 text-[13px] text-fg-3">
            The classical solvers these models are measured against are in the{' '}
            <Link href="/laboratory/" className="text-accent underline-offset-2 hover:underline">
              Laboratory
            </Link>
            .
          </p>
        </Reveal>
      </div>
    </div>
  );
}

/** Section heading shared by the module's sections. */
export function SectionHead({ id, kicker, title, children }: { id: string; kicker: string; title: string; children?: React.ReactNode }) {
  return (
    <Reveal>
      <p className="font-display text-[13px] font-medium text-fg-3">{kicker}</p>
      <h2 id={id} className="mt-2 scroll-mt-24 text-[clamp(28px,3.2vw,42px)] leading-[1.05] tracking-[-0.025em] text-balance">
        {title}
      </h2>
      {children ? <div className="mt-4 max-w-[46rem] text-[15px] leading-relaxed text-fg-2">{children}</div> : null}
    </Reveal>
  );
}
