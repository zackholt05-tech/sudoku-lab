import { generate } from './generator';
import { gridToString } from './grid';
import type { GenRequest, GenResponse } from './types';

// Dedicated worker: generates puzzles off the main thread so the UI never
// blocks. Typed via a minimal cast to avoid dom/webworker lib conflicts.
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<GenRequest>) => void) | null;
  postMessage: (m: GenResponse) => void;
};

ctx.onmessage = (e: MessageEvent<GenRequest>) => {
  const { id, difficulty, seed, timeBudgetMs } = e.data;
  const p = generate(difficulty, {
    seed,
    maxAttempts: 20000,
    timeBudgetMs: timeBudgetMs ?? 4000,
  });
  if (p) {
    ctx.postMessage({
      id,
      difficulty,
      ok: true,
      puzzle: gridToString(p.puzzle),
      solution: gridToString(p.solution),
      givens: p.givens,
    });
  } else {
    ctx.postMessage({ id, difficulty, ok: false });
  }
};
