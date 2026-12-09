/**
 * How the results were produced and what they do not show: the corpus,
 * training, evaluation and the browser runtime, each with its key facts
 * from the published files, then the limits, and links to the full
 * methodology and model cards.
 */
'use client';

import { Reveal } from '@/components/fx/Reveal';
import { ORT_WASM_GZIP_BYTES } from '@/ml/runtime-size';
import { GUIDED, PARITY, RESULTS, fmtBytes, fmtInt } from './data';
import { useNeural } from './models';
import { SectionHead } from './NeuralScreen';
import { REPO } from './ResultsSection';

export function MethodSection() {
  const runtime = useNeural((s) => s.runtimeVersion);
  const env = RESULTS.training.environment;
  const steps = [
    {
      n: '01',
      title: 'Corpus',
      body: `${fmtInt(Object.values(RESULTS.corpus.stats.bySplit).reduce((a, b) => a + b, 0))} puzzles from this site's generator, each with one solution, rated by its rating engine and split with related grids kept together.`,
    },
    {
      n: '02',
      title: 'Training',
      body: `PyTorch ${env.torch.split('+')[0]} on a ${env.gpu}, three seeds per model, early stopping on validation. Finished ${RESULTS.training.finishedAt.slice(0, 10)}.`,
    },
    {
      n: '03',
      title: 'Evaluation',
      body: 'Held-out test, a symmetry of it, a new seed stream, and puzzles that need search, with 95% intervals. Completed boards are checked by the validator.',
    },
    {
      n: '04',
      title: 'In your browser',
      body: `Exported to ONNX and run by ${runtime ?? 'ONNX Runtime Web'} in a worker (about ${fmtBytes(ORT_WASM_GZIP_BYTES)} the first time). Scores match Python on ${fmtInt(Object.values(PARITY.cohorts).reduce((n, c) => n + c.puzzles, 0))} puzzles.`,
    },
  ];
  const link = 'block text-fg-2 underline-offset-2 hover:text-accent hover:underline';
  return (
    <section aria-labelledby="method" className="space-y-6">
      <SectionHead id="method" kicker="04 · Method" title="How these numbers were made." />
      <Reveal>
        <ol className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s) => (
            <li key={s.n} className="h-full bg-panel p-5">
              <span className="font-mono text-[11px] text-fg-3">{s.n}</span>
              <h3 className="mt-3 text-[17px] text-fg">{s.title}</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-fg-3">{s.body}</p>
            </li>
          ))}
        </ol>
      </Reveal>
      <Reveal>
        <div className="grid grid-cols-1 gap-6 border border-line bg-panel p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div>
            <h3 className="label-instrument">What this does not show</h3>
            <ul className="mt-3 space-y-2 text-[13px] leading-relaxed text-fg-2">
              <li>These are small models on generated puzzles, mostly rated easy; the hard and expert rows rest on small counts.</li>
              <li>
                A model&rsquo;s probabilities can shorten an exact search on some puzzles, but calling the model costs far more time than it saves here; on the
                published sample ({GUIDED.corpus.perCohort} puzzles per cohort) every model order had a higher median time than ascending digits.
              </li>
              <li>Attention weights and per-round outputs show what the networks computed, not why. They are not explanations.</li>
              <li>Greedy decoding has no backtracking, so a confident wrong digit early on ends the attempt; the exact solvers never fail that way.</li>
            </ul>
          </div>
          <div className="space-y-2 text-[13px]">
            <h3 className="label-instrument">Read further</h3>
            <a className={link} href={`${REPO}/blob/main/docs/research-methodology.md`} target="_blank" rel="noreferrer">
              Research methodology ↗
            </a>
            <a className={link} href={`${REPO}/tree/main/docs/model-cards`} target="_blank" rel="noreferrer">
              Model cards ↗
            </a>
            <a className={link} href="/models/results/launch-1.json" download>
              Results bundle (JSON)
            </a>
            <a className={link} href="/models/manifest.json" download>
              Model registry (JSON)
            </a>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
