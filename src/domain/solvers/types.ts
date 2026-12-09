/**
 * Laboratory solver contracts: configuration, results, statuses and metric
 * definitions shared by every algorithm, the worker and the benchmark runner.
 *
 * A metric value of `null` means "not applicable to this algorithm", never
 * zero. Metrics declare the algorithm families they are comparable across;
 * a backtracking node, an exact-cover row selection and a SAT decision are
 * different things and are never lined up as if they were.
 */

export type SolverStatus = 'solved' | 'unsatisfiable' | 'stalled' | 'timeout' | 'cancelled' | 'invalid' | 'error';

/** Why a run stopped before finishing its search (only for timeout/cancelled). */
export type StopReason = 'time' | 'nodes' | 'cancelled';

export interface SolverBudget {
  /** Search-step limit (nodes, selections, decisions or deductions, per family). */
  maxNodes?: number;
  /** Compute-time limit in milliseconds (time spent inside the solver only). */
  maxMs: number;
  /** Most trace events recorded in traced runs; later events are counted but not kept. */
  maxTraceEvents?: number;
}

export type OptionValue = boolean | number | string;

export interface SolverConfig {
  algorithmId: string;
  options: Record<string, OptionValue>;
  seed: number;
  budget: SolverBudget;
}

export type MetricValues = Record<string, number | null>;

export interface SolverResult {
  status: SolverStatus;
  stopReason?: StopReason;
  /** Human-readable detail for invalid/error/stalled/unsatisfiable outcomes. */
  message?: string;
  /** First solution found, validated against the givens and every unit. */
  solution?: number[];
  /** Solutions found (search continues up to `stopAfter` when configured). */
  solutionsFound: number;
  /** Time inside the solver, excluding yields to the event loop. */
  elapsedComputeMs: number;
  /** Phase timings where the algorithm has distinct phases (headless runs). */
  phases?: { initMs: number; solveMs: number; validateMs: number };
  metrics: MetricValues;
  algorithmId: string;
  algorithmVersion: string;
  puzzleId: string;
  config: SolverConfig;
}

/** Algorithm families used to decide which metrics are comparable. */
export type Family = 'csp' | 'exact-cover' | 'sat' | 'logic' | 'hybrid';

export interface MetricDef {
  key: string;
  label: string;
  description: string;
  /** Families in which this counter means the same thing. */
  comparableAcross: readonly Family[];
}

/** Every metric any solver may report. Solvers fill the keys that apply and leave the rest null. */
export const METRICS: readonly MetricDef[] = [
  { key: 'nodes', label: 'Search nodes', description: 'Digits placed by depth-first search (not givens or deductions): one per node of the search tree below the root.', comparableAcross: ['csp', 'hybrid'] },
  { key: 'valueTrials', label: 'Value trials', description: 'Digits tried in a cell, including those rejected by a consistency check.', comparableAcross: ['csp', 'hybrid'] },
  { key: 'consistencyChecks', label: 'Consistency checks', description: 'Tests of a digit against assigned peers (search without propagation only).', comparableAcross: ['csp'] },
  { key: 'backtracks', label: 'Backtracks', description: 'Search levels abandoned after every value failed.', comparableAcross: ['csp', 'hybrid', 'exact-cover', 'sat'] },
  { key: 'contradictions', label: 'Dead ends', description: 'Points where a cell, column or clause had no remaining option.', comparableAcross: ['csp', 'hybrid'] },
  { key: 'maxDepth', label: 'Max depth', description: 'Deepest search level reached.', comparableAcross: ['csp', 'hybrid', 'exact-cover', 'sat'] },
  { key: 'candidateRemovals', label: 'Candidate removals', description: 'Digits removed from cell domains by propagation.', comparableAcross: ['csp', 'hybrid'] },
  { key: 'candidateRestorations', label: 'Restorations', description: 'Digits returned to cell domains on backtrack.', comparableAcross: ['csp', 'hybrid'] },
  { key: 'arcRevisions', label: 'Arc revisions', description: 'AC-3 revise operations on binary ≠ arcs.', comparableAcross: ['csp'] },
  { key: 'rowSelections', label: 'Row selections', description: 'Exact-cover rows chosen during search (each places one digit).', comparableAcross: ['exact-cover'] },
  { key: 'emptyColumns', label: 'Empty columns', description: 'Columns chosen with no remaining rows (dead ends).', comparableAcross: ['exact-cover'] },
  { key: 'covers', label: 'Column covers', description: 'Column cover operations.', comparableAcross: ['exact-cover'] },
  { key: 'uncovers', label: 'Column uncovers', description: 'Column uncover operations.', comparableAcross: ['exact-cover'] },
  { key: 'decisions', label: 'SAT decisions', description: 'Branching assignments made by the SAT solver.', comparableAcross: ['sat'] },
  { key: 'propagations', label: 'Unit propagations', description: 'Literals forced by unit propagation.', comparableAcross: ['sat'] },
  { key: 'conflicts', label: 'SAT conflicts', description: 'Clauses falsified during propagation.', comparableAcross: ['sat'] },
  { key: 'variables', label: 'Variables', description: 'Boolean variables in the CNF encoding.', comparableAcross: ['sat'] },
  { key: 'clauses', label: 'Clauses', description: 'Clauses in the CNF encoding, including given units.', comparableAcross: ['sat'] },
  { key: 'deductions', label: 'Deductions', description: 'Logical deductions applied.', comparableAcross: ['logic', 'hybrid'] },
  { key: 'deductionEliminations', label: 'Logical eliminations', description: 'Candidates removed by logical deductions.', comparableAcross: ['logic', 'hybrid'] },
  { key: 'deductionPlacements', label: 'Logical placements', description: 'Digits placed by logical deductions.', comparableAcross: ['logic', 'hybrid'] },
  { key: 'solutionsFound', label: 'Solutions found', description: 'Distinct complete solutions found before stopping.', comparableAcross: ['csp', 'hybrid', 'exact-cover', 'sat'] },
];

export const METRIC_BY_KEY: Readonly<Record<string, MetricDef>> = Object.fromEntries(METRICS.map((m) => [m.key, m]));

/** A metric record with every known key, `null` where the algorithm does not define it. */
export function metricRecord(values: Partial<Record<string, number>>): MetricValues {
  const out: MetricValues = {};
  for (const m of METRICS) out[m.key] = values[m.key] ?? null;
  return out;
}
