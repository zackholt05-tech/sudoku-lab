// Core Sudoku types shared across the engine and UI. More game/UI state types
// are added in later checkpoints (game.ts).

export type Difficulty = 'easy' | 'medium' | 'hard' | 'extreme';

export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard', 'extreme'];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  extreme: 'Extreme',
};

/** 81-length, row-major grid. 0 = empty, 1..9 = a digit. */
export type Grid = number[];

export interface Puzzle {
  /** The clue grid shown to the player (0 = blank). */
  puzzle: Grid;
  /** The unique full solution. */
  solution: Grid;
  difficulty: Difficulty;
  /** Number of given clues. */
  givens: number;
}

// Messages between the main thread and the generation Web Worker. Grids are
// passed as 81-char strings (structured-clone friendly).
export interface GenRequest {
  id: number;
  difficulty: Difficulty;
  seed?: number;
  timeBudgetMs?: number;
}

export interface GenResponse {
  id: number;
  difficulty: Difficulty;
  ok: boolean;
  puzzle?: string;
  solution?: string;
  givens?: number;
}
