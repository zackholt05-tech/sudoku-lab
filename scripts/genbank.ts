// Generates the deterministic puzzle bank → writes sudoku/puzzles.ts.
// Run with: npx tsx scripts/genbank.ts
import { writeFileSync } from 'node:fs';
import { generate } from '../sudoku/generator';
import { DIFFICULTIES } from '../sudoku/types';
import { gridToString } from '../sudoku/grid';

const BANK_SIZE = 12;
const bank: Record<string, { puzzle: string; solution: string; givens: number }[]> = {};

for (const d of DIFFICULTIES) {
  const di = DIFFICULTIES.indexOf(d);
  const list: { puzzle: string; solution: string; givens: number }[] = [];
  for (let i = 0; i < BANK_SIZE; i++) {
    const p = generate(d, { seed: 90000 + di * 997 + i * 37, maxAttempts: 12000 });
    if (!p) {
      console.error('MISS', d, i);
      continue;
    }
    list.push({
      puzzle: gridToString(p.puzzle),
      solution: gridToString(p.solution),
      givens: p.givens,
    });
  }
  bank[d] = list;
  console.error(`${d}: ${list.length} puzzles`);
}

const out = `// AUTO-GENERATED deterministic puzzle bank — instant first play + generation fallback.
// Regenerate with: npx tsx scripts/genbank.ts
import type { Difficulty } from './types';

export interface BankEntry {
  puzzle: string;
  solution: string;
  givens: number;
}

export const PUZZLE_BANK: Record<Difficulty, BankEntry[]> = ${JSON.stringify(bank, null, 2)};
`;

writeFileSync(new URL('../sudoku/puzzles.ts', import.meta.url), out);
console.error('wrote sudoku/puzzles.ts');
