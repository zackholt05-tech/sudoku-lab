/**
 * The smaller published results, as compact tables: spread across training
 * seeds, accuracy by difficulty and clue count, the corpus, the browser
 * parity check, the experimental placement policy and the one ablation
 * (exploratory: a single seed). Every value is read from the published
 * JSON files.
 */
'use client';

import { useState } from 'react';
import { type Column, DataTable } from '@/components/charts/frame';
import { Panel, SegmentedControl } from '@/components/ui/primitives';
import { COHORT_LABEL, MODEL_IDS, PARITY, POLICY_ID, RESULTS, fmtInt, pct } from './data';

const title = (id: string) => RESULTS.models[id]?.title ?? id;

export function SeedsTable() {
  type Row = (typeof MODEL_IDS)[number];
  const columns: Column<Row>[] = [
    { key: 'model', header: 'Model', cell: (id) => title(id) },
    { key: 'cells', header: 'Cells right', numeric: true, cell: (id) => spread(RESULTS.models[id].acrossSeeds.testCellAccuracy) },
    { key: 'greedy', header: 'Greedy solve', numeric: true, cell: (id) => spread(RESULTS.models[id].acrossSeeds.testGreedySolve) },
    { key: 'released', header: 'Seed (epoch)', numeric: true, cell: (id) => `${RESULTS.models[id].released.seed} (${RESULTS.models[id].released.bestEpoch})` },
  ];
  return (
    <Panel title="Across three training seeds">
      <DataTable columns={columns} rows={[...MODEL_IDS]} caption="Test results across training seeds" rowKey={(id) => id} />
      <p className="mt-3 text-[12px] leading-relaxed text-fg-3">
        Test cohort, mean across seeds with the standard deviation in percentage points. Released: {RESULTS.training.releaseRule.charAt(0).toLowerCase()}
        {RESULTS.training.releaseRule.slice(1)} The test set played no part in the choice.
      </p>
    </Panel>
  );
}

function spread(s: { mean: number; sd: number }): string {
  return `${pct(s.mean)} (sd ${(s.sd * 100).toFixed(2)})`;
}

/** Small rates keep two decimals so 0.03% is not printed as 0.0%. */
const rate = (v: number | null) => (v !== null && v > 0 && v < 0.01 ? pct(v, 2) : pct(v));

export function BreakdownTable() {
  const [model, setModel] = useState<string>('rrn-small');
  const [by, setBy] = useState<'label' | 'clueBand'>('label');
  const data = RESULTS.models[model].breakdown[by];
  const order = by === 'label' ? ['easy', 'medium', 'hard', 'expert'] : Object.keys(data).sort();
  const rows = order.filter((k) => data[k]).map((k) => ({ k, ...data[k] }));
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'k', header: by === 'label' ? 'Rated difficulty' : 'Clues', cell: (r) => (by === 'label' ? r.k[0].toUpperCase() + r.k.slice(1) : r.k === '34-81' ? '34 or more' : r.k) },
    { key: 'n', header: 'Puzzles', numeric: true, cell: (r) => fmtInt(r.puzzles) },
    { key: 'greedy', header: 'Greedy solve', numeric: true, cell: (r) => pct(r.greedySolveRate) },
    { key: 'exact', header: 'One pass', numeric: true, cell: (r) => pct(r.exactMatch) },
  ];
  return (
    <Panel
      title="By difficulty"
      actions={
        <div className="flex flex-wrap gap-2">
          <select aria-label="Model" value={model} onChange={(e) => setModel(e.target.value)} className="h-7 border border-line bg-panel px-1.5 text-[12px] text-fg-2">
            {MODEL_IDS.map((id) => (
              <option key={id} value={id}>
                {title(id)}
              </option>
            ))}
          </select>
          <SegmentedControl size="sm" label="Group by" value={by} onChange={setBy} options={[{ value: 'label', label: 'Rating' }, { value: 'clueBand', label: 'Clues' }]} />
        </div>
      }
    >
      <DataTable columns={columns} rows={rows} caption={`${title(model)} on the test cohort by ${by === 'label' ? 'rated difficulty' : 'clue count'}`} rowKey={(r) => r.k} />
      <p className="mt-3 text-[12px] leading-relaxed text-fg-3">
        Test cohort. Ratings come from the same engine as the Laboratory&rsquo;s solver suite; few generated puzzles rate hard, so that row is small.
      </p>
    </Panel>
  );
}

export function ParityTable() {
  const cohorts = Object.keys(PARITY.cohorts);
  const rows = MODEL_IDS.flatMap((id) => cohorts.map((c) => ({ id, c, ...PARITY.cohorts[c].models[id] }))).filter((r) => r.browser);
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'model', header: 'Model', cell: (r) => title(r.id) },
    { key: 'cohort', header: 'Cohort', cell: (r) => `${COHORT_LABEL[r.c]} (${fmtInt(PARITY.cohorts[r.c].puzzles)})` },
    { key: 'py', header: 'Python cells', numeric: true, cell: (r) => pct(r.python.cellAccuracy, 2) },
    { key: 'web', header: 'Browser cells', numeric: true, cell: (r) => pct(r.browser.cellAccuracy, 2) },
    { key: 'exact', header: 'One pass (Py / browser)', numeric: true, cell: (r) => `${fmtInt(r.python.exactPuzzles)} / ${fmtInt(r.browser.exactPuzzles)}` },
  ];
  return (
    <Panel title="Browser against Python">
      <DataTable columns={columns} rows={rows} caption="Scores from the browser runtime and from the Python evaluation on the same puzzles" rowKey={(r) => `${r.id}|${r.c}`} />
      <p className="mt-3 text-[12px] leading-relaxed text-fg-3">
        Every supervised model re-scored on whole cohorts with the ONNX runtime and decoder this page uses (under Node, single-threaded WebAssembly).
        Revision {PARITY.cohorts[cohorts[0]].environment.revision}.
      </p>
    </Panel>
  );
}

export function CorpusTable() {
  const s = RESULTS.corpus.stats;
  const splits = ['train', 'val', 'test', 'seed-shift', 'ood-search'].filter((k) => s.bySplit[k] !== undefined);
  const columns: Column<string>[] = [
    { key: 'split', header: 'Split', cell: (k) => (k === 'train' ? 'Training' : COHORT_LABEL[k] ?? k) },
    { key: 'n', header: 'Puzzles', numeric: true, cell: (k) => fmtInt(s.bySplit[k]) },
    { key: 'clues', header: 'Clues (min–max, mean)', numeric: true, cell: (k) => (s.clues[k] ? `${s.clues[k].min}–${s.clues[k].max}, ${s.clues[k].mean.toFixed(1)}` : '—') },
  ];
  return (
    <Panel title={`Corpus ${RESULTS.corpus.id}`}>
      <DataTable columns={columns} rows={splits} caption="Puzzles in each split of the training corpus" rowKey={(k) => k} />
      <p className="mt-3 text-[12px] leading-relaxed text-fg-3">
        Generated by this site&rsquo;s own generator with a unique solution each, and rated by its rating engine. Puzzles whose solution grids match
        under transposition, band and stack swaps or digit relabelling are kept in the same split.
      </p>
    </Panel>
  );
}

export function PolicyTable() {
  const p = RESULTS.policy[POLICY_ID];
  if (!p) return null;
  const cohorts = Object.keys(p.cohorts);
  const columns: Column<string>[] = [
    { key: 'c', header: 'Cohort', cell: (c) => COHORT_LABEL[c] ?? c },
    { key: 'argmax', header: 'Solved, best move', numeric: true, cell: (c) => `${pct(p.cohorts[c].argmax.successRate.value)} (${pct(p.cohorts[c].argmax.successRate.lo)}–${pct(p.cohorts[c].argmax.successRate.hi)})` },
    { key: 'sample', header: 'Solved, sampled', numeric: true, cell: (c) => rate(p.cohorts[c].sample.successRate.value) },
    { key: 'random', header: 'Random legal moves', numeric: true, cell: (c) => rate(p.cohorts[c].randomLegalBaseline.successRate.value) },
  ];
  return (
    <Panel title={<span className="flex items-center gap-2">Placement policy <span className="border border-warn/60 px-1.5 text-[10px] text-warn">Experimental</span></span>}>
      <DataTable columns={columns} rows={cohorts} caption="Share of puzzles the reinforcement-learning policy completes, placing one digit at a time with no backtracking" rowKey={(c) => c} />
      <p className="mt-3 text-[12px] leading-relaxed text-fg-3">
        Trained with PPO for {p.released.iterations} iterations ({fmtInt(p.parameters)} parameters); it is rewarded for solving and penalised for dead ends. It
        beats random legal play, which solves none, but stays far behind supervised decoding.
      </p>
    </Panel>
  );
}

export function AblationTable() {
  const entries = Object.entries(RESULTS.ablations);
  if (!entries.length) return null;
  const rows = entries.flatMap(([id, a]) => {
    const base = RESULTS.models[`${a.architecture.family as string}-small`];
    return ['test', 'ood-search'].map((c) => ({ id, c, a, base }));
  });
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'c', header: 'Cohort', cell: (r) => COHORT_LABEL[r.c] },
    { key: 'with', header: 'With candidates', numeric: true, cell: (r) => pct(r.base?.seeds.find((s) => s.seed === r.a.seed) ? r.base.cohorts[r.c].cellAccuracyMasked.value : null) },
    { key: 'without', header: 'Digits only', numeric: true, cell: (r) => pct(r.a.cohorts[r.c].cellAccuracyMasked.value) },
  ];
  return (
    <Panel title={<span className="flex items-center gap-2">Ablation <span className="border border-line-strong px-1.5 text-[10px] text-fg-3">Exploratory</span></span>}>
      <DataTable columns={columns} rows={rows} caption="Graph network with and without the candidate input features, masked cell accuracy" rowKey={(r) => `${r.id}|${r.c}`} />
      <p className="mt-3 text-[12px] leading-relaxed text-fg-3">
        The graph network trained once (seed {entries[0][1].seed}) without the legal-candidate input, against the released model of the same seed. One seed is
        not enough to claim an effect, so this is a pointer, not a finding.
      </p>
    </Panel>
  );
}
