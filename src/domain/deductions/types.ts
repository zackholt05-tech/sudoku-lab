/**
 * Deduction contracts shared by hints, rating, Review analysis and the
 * Laboratory's human-style solver.
 */

export type TechniqueId =
  | 'naked-single'
  | 'hidden-single'
  | 'pointing'
  | 'claiming'
  | 'naked-pair'
  | 'hidden-pair'
  | 'naked-triple'
  | 'hidden-triple'
  | 'x-wing'
  | 'swordfish'
  | 'xy-wing';

export interface TechniqueInfo {
  id: TechniqueId;
  name: string;
  /** Difficulty tier used by the rating (1 = easiest). */
  tier: 1 | 2 | 3 | 4;
  /** Per-application weight used by the rating's weighted step score. */
  weight: number;
  summary: string;
}

/** Fixed technique order: the engine always tries techniques in this order. */
export const TECHNIQUES: readonly TechniqueInfo[] = [
  { id: 'naked-single', name: 'Naked Single', tier: 1, weight: 1, summary: 'A cell has exactly one legal candidate.' },
  { id: 'hidden-single', name: 'Hidden Single', tier: 1, weight: 1.2, summary: 'A digit has exactly one possible cell in a unit.' },
  { id: 'pointing', name: 'Pointing', tier: 2, weight: 2.5, summary: 'Within a box, a digit is confined to one row or column, so it leaves the rest of that line.' },
  { id: 'claiming', name: 'Claiming', tier: 2, weight: 2.5, summary: 'Within a row or column, a digit is confined to one box, so it leaves the rest of that box.' },
  { id: 'naked-pair', name: 'Naked Pair', tier: 2, weight: 3, summary: 'Two cells in a unit share the same two candidates, which leave the unit’s other cells.' },
  { id: 'hidden-pair', name: 'Hidden Pair', tier: 2, weight: 3.5, summary: 'Two digits appear in only the same two cells of a unit; those cells keep only them.' },
  { id: 'naked-triple', name: 'Naked Triple', tier: 3, weight: 5, summary: 'Three cells in a unit hold only three digits between them.' },
  { id: 'hidden-triple', name: 'Hidden Triple', tier: 3, weight: 6, summary: 'Three digits appear in only the same three cells of a unit.' },
  { id: 'x-wing', name: 'X-Wing', tier: 3, weight: 7, summary: 'A digit occupies the same two columns in two rows (or vice versa), forming a rectangle.' },
  { id: 'swordfish', name: 'Swordfish', tier: 4, weight: 10, summary: 'A digit is confined to the same three columns across three rows (or vice versa).' },
  { id: 'xy-wing', name: 'XY-Wing', tier: 4, weight: 10, summary: 'A bivalue pivot with two bivalue wings forces the shared digit out of cells seeing both wings.' },
];

export const TECHNIQUE_BY_ID: Record<TechniqueId, TechniqueInfo> = Object.fromEntries(
  TECHNIQUES.map((t) => [t.id, t]),
) as Record<TechniqueId, TechniqueInfo>;

export interface CellDigit {
  cell: number;
  digit: number;
}

/** A single sound logical step with its evidence. */
export interface Deduction {
  technique: TechniqueId;
  /** Hash of the candidate state the deduction was derived from. */
  stateHash: string;
  placements: CellDigit[];
  eliminations: CellDigit[];
  /** Cells forming the pattern (evidence). */
  cells: number[];
  /** Unit ids (0..26) the pattern lives in. */
  units: number[];
  /** Digits the pattern concerns. */
  digits: number[];
  /** Deterministic one-line explanation. */
  explanation: string;
}

export type StateStatus = 'valid' | 'solved' | 'contradiction';

export interface StateCheck {
  status: StateStatus;
  /** Human-readable reason when contradictory. */
  reason?: string;
  /** Cells implicated in the contradiction. */
  cells?: number[];
}
