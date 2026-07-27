import type { Grid, Difficulty, Puzzle } from './types';
import { CELLS, PEERS, UNITS, candidatesMask, popcount } from './grid';
import { hint as nextLogicalMove } from './techniques';
import { placementScore, UNIT_BONUS, MISTAKE_PENALTY, MAX_COMBO } from './scoring';

export interface CellState {
  value: number; // 0 = empty
  given: boolean; // fixed clue
  notes: number; // pencil-mark bitmask (bits 1..9)
  wrong: boolean; // input disagreed with the solution (a mistake)
}

export type GameStatus = 'playing' | 'won' | 'lost';

export const UNLIMITED = 999; // "unlimited mistakes" sentinel

export interface GameState {
  puzzle: Grid;
  solution: Grid;
  difficulty: Difficulty;
  cells: CellState[];
  selected: number | null;
  notesMode: boolean;
  autoNotes: boolean;
  autoErase: boolean; // placing a digit clears it from peers' pencil marks
  status: GameStatus;
  mistakes: number;
  maxMistakes: number; // 3 for strikes; UNLIMITED for relaxed mode
  hintsUsed: number;
  score: number;
  combo: number;
  past: CellState[][];
  future: CellState[][];
}

export interface GameOptions {
  maxMistakes?: number;
  autoNotes?: boolean;
  autoErase?: boolean;
}

export function createGame(p: Puzzle, opts: GameOptions = {}): GameState {
  const cells: CellState[] = p.puzzle.map((v) => ({
    value: v,
    given: v !== 0,
    notes: 0,
    wrong: false,
  }));
  return {
    puzzle: p.puzzle,
    solution: p.solution,
    difficulty: p.difficulty,
    cells,
    selected: null,
    notesMode: false,
    autoNotes: opts.autoNotes ?? false,
    autoErase: opts.autoErase ?? true,
    status: 'playing',
    mistakes: 0,
    maxMistakes: opts.maxMistakes ?? 3,
    hintsUsed: 0,
    score: 0,
    combo: 0,
    past: [],
    future: [],
  };
}

export const cellValues = (cells: CellState[]): Grid => cells.map((c) => c.value);

export function digitCounts(cells: CellState[]): number[] {
  const counts = new Array(10).fill(0);
  for (const c of cells) if (c.value) counts[c.value]++;
  return counts;
}

export function findConflicts(cells: CellState[]): Set<number> {
  const set = new Set<number>();
  for (let i = 0; i < CELLS; i++) {
    const v = cells[i].value;
    if (!v) continue;
    for (const p of PEERS[i]) {
      if (cells[p].value === v) {
        set.add(i);
        set.add(p);
      }
    }
  }
  return set;
}

function boardSolved(cells: CellState[], solution: Grid): boolean {
  for (let i = 0; i < CELLS; i++) if (cells[i].value !== solution[i]) return false;
  return true;
}

export const isWon = (s: GameState): boolean => s.status === 'won';

const HISTORY_CAP = 200;

function commit(s: GameState, cells: CellState[], extra: Partial<GameState> = {}): GameState {
  return {
    ...s,
    cells,
    past: [...s.past, s.cells].slice(-HISTORY_CAP),
    future: [],
    ...extra,
  };
}

// --- Selection (not recorded in history) ---
export function selectCell(s: GameState, i: number): GameState {
  return s.selected === i ? s : { ...s, selected: i };
}

export function moveSelection(s: GameState, dr: number, dc: number): GameState {
  const cur = s.selected ?? 40;
  const r = (Math.floor(cur / 9) + dr + 9) % 9;
  const c = ((cur % 9) + dc + 9) % 9;
  return { ...s, selected: r * 9 + c };
}

export function toggleNotesMode(s: GameState): GameState {
  return { ...s, notesMode: !s.notesMode };
}

export function setAutoNotes(s: GameState, on: boolean): GameState {
  return { ...s, autoNotes: on };
}

// --- Board mutations (recorded) ---
export function inputDigit(s: GameState, i: number, d: number): GameState {
  if (s.status !== 'playing') return s;
  const cell = s.cells[i];
  if (cell.given) return s;

  if (s.notesMode && cell.value === 0) {
    const cells = s.cells.slice();
    cells[i] = { ...cell, notes: cell.notes ^ (1 << d) };
    return commit(s, cells);
  }

  if (cell.value === d) return s;
  const wrong = s.solution[i] !== d;
  const cells = s.cells.slice();
  cells[i] = { ...cell, value: d, notes: 0, wrong };
  if (!wrong && s.autoErase) {
    for (const p of PEERS[i]) {
      const pc = cells[p];
      if (pc.notes & (1 << d)) cells[p] = { ...pc, notes: pc.notes & ~(1 << d) };
    }
  }

  const mistakes = s.mistakes + (wrong ? 1 : 0);
  const combo = wrong ? 0 : Math.min(s.combo + 1, MAX_COMBO);
  let scoreDelta = 0;
  if (wrong) {
    scoreDelta -= MISTAKE_PENALTY;
  } else {
    scoreDelta += placementScore(s.difficulty, combo);
    for (const unit of UNITS[i]) {
      if (unit.every((c) => cells[c].value === s.solution[c])) scoreDelta += UNIT_BONUS;
    }
  }
  const score = Math.max(0, s.score + scoreDelta);

  let status: GameStatus = s.status;
  if (wrong && mistakes >= s.maxMistakes) status = 'lost';
  else if (!wrong && boardSolved(cells, s.solution)) status = 'won';
  return commit(s, cells, { mistakes, combo, score, status });
}

/** Add (or subtract) score — used for end-of-game bonuses. */
export function addScore(s: GameState, delta: number): GameState {
  return { ...s, score: Math.max(0, s.score + delta) };
}

export function eraseCell(s: GameState, i: number): GameState {
  if (s.status !== 'playing') return s;
  const cell = s.cells[i];
  if (cell.given || (cell.value === 0 && cell.notes === 0)) return s;
  const cells = s.cells.slice();
  cells[i] = { ...cell, value: 0, notes: 0, wrong: false };
  return commit(s, cells);
}

/** Reveal the correct value of the next logical (or most-constrained) cell. */
export function applyHint(s: GameState): GameState {
  if (s.status !== 'playing') return s;
  const vals = cellValues(s.cells);

  let target = -1;
  const move = nextLogicalMove(vals);
  if (move?.assign && s.cells[move.assign.cell].value === 0) {
    target = move.assign.cell;
  } else {
    let bestC = 10;
    for (let i = 0; i < CELLS; i++) {
      if (s.cells[i].value === 0 && !s.cells[i].given) {
        const c = popcount(candidatesMask(vals, i));
        if (c < bestC) {
          bestC = c;
          target = i;
        }
      }
    }
  }
  if (target < 0) return s;

  const value = s.solution[target];
  const cells = s.cells.slice();
  cells[target] = { value, given: false, notes: 0, wrong: false };
  if (s.autoErase) {
    for (const p of PEERS[target]) {
      const pc = cells[p];
      if (pc.notes & (1 << value)) cells[p] = { ...pc, notes: pc.notes & ~(1 << value) };
    }
  }
  const status = boardSolved(cells, s.solution) ? 'won' : s.status;
  return commit(s, cells, { hintsUsed: s.hintsUsed + 1, selected: target, status });
}

export function undo(s: GameState): GameState {
  if (!s.past.length) return s;
  const prev = s.past[s.past.length - 1];
  return { ...s, cells: prev, past: s.past.slice(0, -1), future: [...s.future, s.cells] };
}

export function redo(s: GameState): GameState {
  if (!s.future.length) return s;
  const next = s.future[s.future.length - 1];
  return { ...s, cells: next, future: s.future.slice(0, -1), past: [...s.past, s.cells] };
}

/** Effective notes to display for a cell (auto-candidates when enabled). */
export function displayNotes(s: GameState, i: number): number {
  if (s.autoNotes && s.cells[i].value === 0 && !s.cells[i].given) {
    return candidatesMask(cellValues(s.cells), i);
  }
  return s.cells[i].notes;
}
