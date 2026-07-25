import type { Difficulty, Puzzle, GenRequest, GenResponse } from '@/sudoku/types';
import { gridFromString } from '@/sudoku/grid';
import { bankPuzzle } from '@/sudoku/bank';
import { mulberry32 } from '@/sudoku/rng';

// Supplies puzzles to the game: always instant (a freshly-generated one if the
// worker has one ready, otherwise a bank puzzle), while a Web Worker keeps
// generating fresh puzzles in the background. If the worker can't be created
// (bundling/environment issue), the bank alone keeps the game fully playable.

let worker: Worker | null = null;
let workerBroken = false;
let reqId = 0;
const pending = new Map<number, (r: GenResponse) => void>();
const prefetched: Partial<Record<Difficulty, Puzzle>> = {};

function ensureWorker(): Worker | null {
  if (worker || workerBroken) return worker;
  try {
    worker = new Worker(new URL('../sudoku/generator.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (e: MessageEvent<GenResponse>) => {
      const cb = pending.get(e.data.id);
      if (cb) {
        pending.delete(e.data.id);
        cb(e.data);
      }
    };
    worker.onerror = () => {
      workerBroken = true;
    };
  } catch {
    workerBroken = true;
    worker = null;
  }
  return worker;
}

function prefetch(difficulty: Difficulty): void {
  if (prefetched[difficulty]) return;
  const w = ensureWorker();
  if (!w) return; // no worker → the bank covers us
  const id = ++reqId;
  pending.set(id, (r) => {
    if (r.ok && r.puzzle && r.solution) {
      prefetched[difficulty] = {
        puzzle: gridFromString(r.puzzle),
        solution: gridFromString(r.solution),
        difficulty,
        givens: r.givens ?? 0,
      };
    }
  });
  const req: GenRequest = { id, difficulty, timeBudgetMs: 4000 };
  w.postMessage(req);
}

/** Get a puzzle to play now, and queue a fresh one for next time. */
export function getPuzzle(difficulty: Difficulty): Puzzle {
  const ready = prefetched[difficulty];
  if (ready) {
    delete prefetched[difficulty];
    prefetch(difficulty);
    return ready;
  }
  prefetch(difficulty);
  return bankPuzzle(difficulty);
}

/** Warm the worker + queue one puzzle per difficulty (call once on entry). */
export function warmPuzzles(difficulties: Difficulty[]): void {
  for (const d of difficulties) prefetch(d);
}

/**
 * The deterministic daily puzzle (seeded). Generated in the worker; falls back
 * to a *seeded* bank pick so the result stays consistent across devices even if
 * the worker is unavailable.
 */
export function getDaily(difficulty: Difficulty, seed: number): Promise<Puzzle> {
  return new Promise((resolve) => {
    const w = ensureWorker();
    const fallback = () => resolve(bankPuzzle(difficulty, mulberry32(seed)));
    if (!w) {
      fallback();
      return;
    }
    const id = ++reqId;
    pending.set(id, (r) => {
      if (r.ok && r.puzzle && r.solution) {
        resolve({
          puzzle: gridFromString(r.puzzle),
          solution: gridFromString(r.solution),
          difficulty,
          givens: r.givens ?? 0,
        });
      } else {
        fallback();
      }
    });
    const req: GenRequest = { id, difficulty, seed, timeBudgetMs: 20000 };
    w.postMessage(req);
  });
}
