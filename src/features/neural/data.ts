/**
 * Published Neural Lab results, imported at build time so the charts are
 * prerendered: the Python evaluation bundle (launch-1.json), the guided
 * search evaluation (guided-launch-1.json) and the browser-decode parity
 * check (parity-launch-1.json). Each is validated when the module loads, so
 * a malformed file fails the build instead of drawing wrong charts. The
 * model registry (manifest.json) is fetched at run time (see models.ts),
 * since it is what the worker checks every download against.
 */
import { z } from 'zod';
import guidedRaw from '../../../public/models/results/guided-launch-1.json';
import launchRaw from '../../../public/models/results/launch-1.json';
import parityRaw from '../../../public/models/results/parity-launch-1.json';

const Rate = z.object({ value: z.number().nullable(), lo: z.number().nullable(), hi: z.number().nullable(), k: z.number(), n: z.number() });
const Ratio = z.object({ value: z.number().nullable(), lo: z.number().nullable(), hi: z.number().nullable(), n: z.number() });
export type Interval = { value: number | null; lo: number | null; hi: number | null };

const Cohort = z.object({
  puzzles: z.number(),
  cellAccuracyMasked: Ratio,
  cellAccuracyRaw: Ratio,
  exactMatchMasked: Rate,
  exactMatchRaw: Rate,
  violationRateRaw: Rate,
  eceMasked: z.number(),
  eceRaw: z.number(),
  greedySolve: Rate.optional(),
  greedyDeadEnd: Rate.optional(),
  roundAccuracy: z.array(z.number()).optional(),
});
export type CohortResult = z.infer<typeof Cohort>;

const Calibration = z.object({
  ece: z.number(),
  bins: z.number(),
  table: z.array(z.object({ lo: z.number(), hi: z.number(), count: z.number(), accuracy: z.number().nullable(), confidence: z.number().nullable() })),
});
const Spread = z.object({ mean: z.number(), sd: z.number(), n: z.number(), values: z.array(z.number()) });
const Breakdown = z.record(z.string(), z.object({ puzzles: z.number(), exactMatch: z.number(), greedySolveRate: z.number() }));

const Model = z.object({
  family: z.string(),
  title: z.string(),
  parameters: z.number(),
  onnxBytes: z.number(),
  compressedBytes: z.number(),
  released: z.object({ seed: z.number(), bestEpoch: z.number(), epochsRun: z.number(), trainSeconds: z.number() }),
  seeds: z.array(z.object({ seed: z.number(), valCellAccuracy: z.number(), testCellAccuracy: z.number(), testExactMatch: z.number(), testGreedySolve: z.number() })),
  acrossSeeds: z.object({ testCellAccuracy: Spread, testExactMatch: Spread, testGreedySolve: Spread }),
  cohorts: z.record(z.string(), Cohort),
  calibration: z.object({ raw: Calibration, masked: Calibration }),
  breakdown: z.object({ label: Breakdown, clueBand: Breakdown }),
});
export type ModelResult = z.infer<typeof Model>;

const PolicyCohort = z.object({
  argmax: z.object({ successRate: Rate, deadEndRate: Rate, meanActions: z.number() }),
  sample: z.object({ successRate: Rate }),
  randomLegalBaseline: z.object({ successRate: Rate }),
});

const Launch = z.object({
  plan: z.string(),
  corpus: z.object({
    id: z.string(),
    stats: z.object({
      bySplit: z.record(z.string(), z.number()),
      byLabel: z.record(z.string(), z.record(z.string(), z.number())),
      clues: z.record(z.string(), z.object({ min: z.number(), max: z.number(), mean: z.number() })),
    }),
  }),
  training: z.object({
    environment: z.object({ torch: z.string(), gpu: z.string(), host: z.string(), python: z.string() }),
    finishedAt: z.string(),
    releaseRule: z.string(),
  }),
  models: z.record(z.string(), Model),
  policy: z.record(
    z.string(),
    z.object({
      title: z.string(),
      parameters: z.number(),
      compressedBytes: z.number(),
      released: z.object({ iterations: z.number(), bestIteration: z.number(), trainSeconds: z.number() }),
      cohorts: z.record(z.string(), PolicyCohort),
    }),
  ),
  ablations: z.record(
    z.string(),
    z.object({
      seed: z.number(),
      parameters: z.number(),
      architecture: z.object({ features: z.string() }).passthrough(),
      cohorts: z.record(z.string(), z.object({ cellAccuracyMasked: Ratio, exactMatchMasked: Rate })),
    }),
  ),
});

const Guided = z.object({
  search: z.object({ version: z.string(), engine: z.string(), modelOrder: z.string(), budget: z.object({ maxNodes: z.number(), maxMs: z.number() }) }),
  corpus: z.object({ perCohort: z.number(), sampleSeed: z.number() }),
  environment: z.object({ runtime: z.string(), cpu: z.string(), revision: z.string(), measuredAt: z.string() }),
  cohorts: z.record(
    z.string(),
    z.object({
      puzzles: z.number(),
      poolSize: z.number(),
      orders: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          model: z.string().nullable(),
          solvedVerified: Rate,
          budgetReached: z.number(),
          fallbacks: z.number(),
          nodes: z.object({ mean: z.number(), median: z.number(), p90: z.number(), max: z.number() }),
          backtracks: z.object({ median: z.number() }),
          modelCalls: z.object({ mean: z.number() }),
          totalMs: z.object({ median: z.number(), p90: z.number() }),
          vsAscending: z.object({ fewerNodes: z.number(), sameNodes: z.number(), moreNodes: z.number(), meanNodeDifference: Ratio }),
        }),
      ),
    }),
  ),
});
export type GuidedOrder = z.infer<typeof Guided>['cohorts'][string]['orders'][number];

const Parity = z.object({
  cohorts: z.record(
    z.string(),
    z.object({
      puzzles: z.number(),
      environment: z.object({ revision: z.string() }),
      models: z.record(
        z.string(),
        z.object({
          browser: z.object({ cellAccuracy: z.number(), exactPuzzles: z.number() }),
          python: z.object({ cellAccuracy: z.number(), exactPuzzles: z.number() }),
        }),
      ),
    }),
  ),
});

export const RESULTS = Launch.parse(launchRaw);
export const GUIDED = Guided.parse(guidedRaw);
export const PARITY = Parity.parse(parityRaw);

/** Released supervised models, smallest structure first (the order the results are discussed in). */
export const MODEL_IDS = ['mlp-small', 'cnn-small', 'gnn-small', 'rrn-small', 'transformer-small'] as const;
export type ModelId = (typeof MODEL_IDS)[number];
export const POLICY_ID = 'policy-small';

/** Short names for narrow layouts. */
export const SHORT_NAME: Record<string, string> = { 'mlp-small': 'MLP', 'cnn-small': 'CNN', 'gnn-small': 'GNN', 'rrn-small': 'RRN', 'transformer-small': 'Transformer' };

export const COHORTS = ['test', 'test-transformed', 'seed-shift', 'ood-search'] as const;
export type CohortId = (typeof COHORTS)[number];
export const COHORT_LABEL: Record<string, string> = {
  val: 'Validation',
  test: 'Test',
  'test-transformed': 'Test, symmetry',
  'seed-shift': 'New seed stream',
  'ood-search': 'Needs search',
};
export const COHORT_NOTE: Record<string, string> = {
  test: 'Held-out puzzles from the training distribution.',
  'test-transformed': 'The same test puzzles under a fixed symmetry of the grid.',
  'seed-shift': 'Puzzles from a second, independent generator seed stream.',
  'ood-search': 'Puzzles the rating engine cannot finish without search; none were trained on.',
};

/** Clue counts the supervised models were trained on (inputs outside this range are flagged). */
export const TRAIN_CLUES = RESULTS.corpus.stats.clues.train;

export const pct = (v: number | null | undefined, digits = 1): string => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`);
export const fmtInt = (n: number): string => Math.round(n).toLocaleString('en-US');
export const fmtBytes = (b: number): string => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`);
export const fmtParams = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1e3)}K`);
