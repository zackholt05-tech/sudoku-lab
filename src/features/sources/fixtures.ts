/**
 * Named reference boards shared by Information and the Laboratory. Each
 * states whether a verified solution is known; the contradictory and
 * unsatisfiable fixtures exist to show how invalid states are reported.
 */

import { boardValidity } from '@/domain/candidates/information';
import { checkState, stateFromBoard } from '@/domain/deductions/state';
import { BANK } from '@/domain/generator/bank-data';
import { type Board, CELLS, decodeBoard, legalMasks, digitBit } from '@/domain/sudoku/core';
import type { UniquenessStatus } from '@/domain/sudoku/solve';

export type FixtureName = 'empty' | 'solved' | 'classic' | 'hard' | 'contradiction' | 'unsatisfiable';

export interface Fixture {
  name: FixtureName;
  title: string;
  description: string;
  givens: Board;
  values: Board;
  solution: Board | null;
  uniqueness: UniquenessStatus;
}

const CLASSIC = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
const CLASSIC_SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';

/** A locally legal digit that is not the solution digit and passes every local check (deterministic). */
function wrongButLegal(givens: Board, solution: Board): Board {
  const masks = legalMasks(givens);
  for (let i = 0; i < CELLS; i++) {
    if (givens[i]) continue;
    for (let d = 1; d <= 9; d++) {
      if (d === solution[i] || !(masks[i] & digitBit(d))) continue;
      const b = givens.slice();
      b[i] = d;
      if (checkState(stateFromBoard(b)).status === 'valid' && boardValidity(b).status === 'no-completion') return b;
    }
  }
  throw new Error('No locally legal wrong digit found.');
}

export const FIXTURE_NAMES: readonly FixtureName[] = ['empty', 'solved', 'classic', 'hard', 'contradiction', 'unsatisfiable'];

export const FIXTURE_TITLES: Record<FixtureName, string> = {
  empty: 'Empty board',
  solved: 'Solved board',
  classic: 'Classic puzzle',
  hard: 'Expert bank puzzle',
  contradiction: 'Contradiction',
  unsatisfiable: 'No completion',
};

export function loadFixture(name: FixtureName): Fixture {
  const classic = decodeBoard(CLASSIC);
  const sol = decodeBoard(CLASSIC_SOL);
  const title = FIXTURE_TITLES[name];
  switch (name) {
    case 'empty': {
      const z = new Array<number>(CELLS).fill(0);
      return { name, title, description: 'No digits: every cell has all nine candidates. Many completions exist.', givens: z, values: z, solution: null, uniqueness: 'multiple' };
    }
    case 'solved':
      return { name, title, description: 'The classic puzzle with every cell filled from its verified solution.', givens: classic, values: sol, solution: sol, uniqueness: 'unique' };
    case 'classic':
      return { name, title, description: 'A widely published 30-clue puzzle with a unique solution.', givens: classic, values: classic, solution: sol, uniqueness: 'unique' };
    case 'hard': {
      const e = BANK.find((x) => x.target === 'expert')!;
      return {
        name,
        title,
        description: `The first Expert puzzle in the app’s rated bank (seed ${e.seed}).`,
        givens: decodeBoard(e.givens),
        values: decodeBoard(e.givens),
        solution: decodeBoard(e.solution),
        uniqueness: 'unique',
      };
    }
    case 'contradiction': {
      const b = classic.slice();
      b[2] = 5; // R1C3 = 5 repeats R1C1
      return { name, title, description: 'The classic puzzle with a 5 in R1C3, repeating the 5 in R1C1.', givens: classic, values: b, solution: sol, uniqueness: 'unique' };
    }
    case 'unsatisfiable': {
      const b = wrongButLegal(classic, sol);
      const at = b.findIndex((v, i) => v !== classic[i]);
      return {
        name,
        title,
        description: `The classic puzzle with ${b[at]} in R${Math.floor(at / 9) + 1}C${(at % 9) + 1}: legal in its row, column and box, but no completion exists.`,
        givens: classic,
        values: b,
        solution: sol,
        uniqueness: 'unique',
      };
    }
  }
}
