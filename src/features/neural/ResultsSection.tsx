/**
 * Results section: one card per released model (family schematic, size,
 * headline scores, link to its model card), then the charts and the
 * compact tables. Everything shown is read from the published results.
 */
'use client';

import { Reveal } from '@/components/fx/Reveal';
import { cx } from '@/components/ui/primitives';
import { MODEL_IDS, POLICY_ID, RESULTS, fmtBytes, fmtInt, fmtParams, pct } from './data';
import { FamilyGlyph } from './FamilyGlyph';
import { SectionHead } from './NeuralScreen';
import { GeneralizationChart, ReliabilityChart, RoundsChart } from './ResultsCharts';
import { AblationTable, BreakdownTable, CorpusTable, ParityTable, PolicyTable, SeedsTable } from './ResultsTables';

export const REPO = 'https://github.com/zackholt05-tech/sudoku-lab';

const BLURB: Record<string, string> = {
  mlp: 'Reads the whole board as one flat vector. No notion of rows, columns or boxes.',
  cnn: 'Stacks four layers of 3×3 filters, just enough to span the grid, with no rows, columns or boxes built in.',
  gnn: 'Each cell passes messages to the 20 cells it shares a unit with, four times.',
  rrn: 'The same message passing with shared weights, repeated for eight rounds.',
  transformer: 'Every cell attends to every other cell, learning which ones matter.',
  policy: 'Places one digit at a time, learned by trial and reward rather than from solutions.',
};

export function ResultsSection() {
  const models = [...MODEL_IDS.map((id) => ({ id, ...RESULTS.models[id] })), { id: POLICY_ID, ...RESULTS.policy[POLICY_ID], family: 'policy' }];
  const best = Math.max(...MODEL_IDS.map((id) => RESULTS.models[id].cohorts.test.cellAccuracyMasked.value ?? 0));
  const policy = RESULTS.policy[POLICY_ID];
  return (
    <section aria-labelledby="results" className="space-y-6">
      <SectionHead id="results" kicker="03 · Results" title="Structure over size.">
        {`Five supervised models trained on the same ${fmtInt(RESULTS.corpus.stats.bySplit.train)} puzzles, three seeds each. `}
        The two that pass messages along Sudoku&rsquo;s own constraints are the smallest and score highest; the largest, which ignores the grid&rsquo;s structure, scores
        lowest.
      </SectionHead>

      <Reveal>
        <div className="grid gap-px border border-line bg-line sm:grid-cols-2 xl:grid-cols-3">
          {models.map((m) => {
            const r = MODEL_IDS.includes(m.id as (typeof MODEL_IDS)[number]) ? RESULTS.models[m.id] : null;
            const cells = r?.cohorts.test.cellAccuracyMasked.value ?? null;
            const top = cells === best;
            return (
              <article key={m.id} className="group relative flex h-full flex-col bg-panel p-5 transition-colors hover:bg-elevated">
                {top ? <span aria-hidden className="metal-brushed absolute inset-x-0 top-0 h-[2px]" /> : null}
                <div className="flex items-start justify-between gap-3">
                  <figure className="text-fg-2 transition-colors group-hover:text-fg">
                    <FamilyGlyph family={m.family} size={44} />
                    <figcaption className="mt-1 text-[9px] tracking-wide text-fg-3 uppercase">Schematic</figcaption>
                  </figure>
                  <span className={cx('border px-1.5 py-0.5 text-[10px]', r ? 'border-line-strong text-fg-3' : 'border-warn/60 text-warn')}>{r ? 'Released' : 'Experimental'}</span>
                </div>
                <h3 className="mt-4 text-[18px] leading-tight text-fg">{m.title}</h3>
                <p className="mt-1.5 text-[13px] leading-snug text-fg-3">{BLURB[m.family]}</p>
                <dl className="mt-auto grid grid-cols-3 gap-x-3 gap-y-3 pt-5">
                  <Stat label="Parameters" value={fmtParams(m.parameters)} />
                  <Stat label="Download" value={fmtBytes(m.compressedBytes)} />
                  {r ? (
                    <>
                      <Stat label="Cells right" value={pct(cells)} strong={top} />
                      <Bar label="Greedy solve, test" value={r.cohorts.test.greedySolve?.value ?? 0} />
                      <Bar label="Greedy solve, needs search" value={r.cohorts['ood-search'].greedySolve?.value ?? 0} />
                    </>
                  ) : policy ? (
                    <>
                      <Stat label="Solved, test" value={pct(policy.cohorts.test.argmax.successRate.value)} />
                      <Bar label="Random legal moves solve" value={policy.cohorts.test.randomLegalBaseline.successRate.value ?? 0} />
                    </>
                  ) : null}
                </dl>
                <a
                  href={`${REPO}/blob/main/docs/model-cards/${m.id}.md`}
                  className="mt-4 text-[12px] text-fg-3 underline-offset-2 hover:text-accent hover:underline"
                  target="_blank"
                  rel="noreferrer"
                >
                  Model card ↗
                </a>
              </article>
            );
          })}
        </div>
      </Reveal>

      <Reveal>
        <GeneralizationChart />
      </Reveal>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Reveal>
          <RoundsChart />
        </Reveal>
        <Reveal delay={80}>
          <ReliabilityChart />
        </Reveal>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SeedsTable />
        <BreakdownTable />
        <div className="lg:col-span-2">
          <ParityTable />
        </div>
        <div className="space-y-6">
          <PolicyTable />
          <AblationTable />
        </div>
        <CorpusTable />
      </div>
    </section>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-[10px] text-fg-3">{label}</dt>
      <dd className={cx('mt-0.5 font-display text-[19px] leading-none num-tabular', strong ? 'metal-text' : 'text-fg')}>{value}</dd>
    </div>
  );
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="col-span-3">
      <dt className="flex justify-between text-[10px] text-fg-3">
        <span>{label}</span>
        <span className="font-mono text-fg-2 num-tabular">{pct(value)}</span>
      </dt>
      <dd className="mt-1 h-1.5 bg-elevated" aria-hidden>
        <span className="block h-full bg-accent/80" style={{ width: `${value * 100}%` }} />
      </dd>
    </div>
  );
}
