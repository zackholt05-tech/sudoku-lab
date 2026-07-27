import { describe, it, expect } from 'vitest';
import {
  createGame,
  inputDigit,
  eraseCell,
  toggleNotesMode,
  undo,
  redo,
  applyHint,
  isWon,
} from './game';
import type { Puzzle } from './types';
import { gridFromString } from './grid';

const P = '53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79';
const SOL = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
const puzzle: Puzzle = {
  puzzle: gridFromString(P),
  solution: gridFromString(SOL),
  difficulty: 'easy',
  givens: 30,
};

describe('game reducer', () => {
  it('places a correct value with no mistake', () => {
    let s = createGame(puzzle);
    s = inputDigit(s, 2, Number(SOL[2])); // cell 2 is empty; correct value
    expect(s.cells[2].value).toBe(Number(SOL[2]));
    expect(s.cells[2].wrong).toBe(false);
    expect(s.mistakes).toBe(0);
  });

  it('flags and counts a mistake', () => {
    let s = createGame(puzzle);
    const wrong = SOL[2] === '4' ? 5 : 4;
    s = inputDigit(s, 2, wrong);
    expect(s.cells[2].wrong).toBe(true);
    expect(s.mistakes).toBe(1);
  });

  it('loses after reaching maxMistakes', () => {
    let s = createGame(puzzle, { maxMistakes: 2 });
    s = inputDigit(s, 2, SOL[2] === '1' ? 2 : 1);
    s = inputDigit(s, 3, SOL[3] === '1' ? 2 : 1);
    expect(s.mistakes).toBe(2);
    expect(s.status).toBe('lost');
  });

  it('toggles pencil notes with undo/redo', () => {
    let s = createGame(puzzle);
    s = toggleNotesMode(s);
    s = inputDigit(s, 2, 5);
    s = inputDigit(s, 2, 8);
    const both = s.cells[2].notes;
    expect(both & (1 << 5)).toBeTruthy();
    expect(both & (1 << 8)).toBeTruthy();
    s = undo(s);
    expect(s.cells[2].notes & (1 << 8)).toBeFalsy();
    s = redo(s);
    expect(s.cells[2].notes).toBe(both);
  });

  it('erases user values but not givens', () => {
    let s = createGame(puzzle);
    s = inputDigit(s, 2, Number(SOL[2]));
    s = eraseCell(s, 2);
    expect(s.cells[2].value).toBe(0);
    const given = s.cells[0].value;
    s = eraseCell(s, 0);
    expect(s.cells[0].value).toBe(given);
  });

  it('wins when the board matches the solution', () => {
    let s = createGame(puzzle);
    for (let i = 0; i < 81; i++) {
      if (s.cells[i].value !== s.solution[i]) s = inputDigit(s, i, s.solution[i]);
    }
    expect(isWon(s)).toBe(true);
  });

  it('hint reveals one correct cell', () => {
    let s = createGame(puzzle);
    const emptyBefore = s.cells.filter((c) => c.value === 0).length;
    s = applyHint(s);
    expect(s.hintsUsed).toBe(1);
    expect(s.cells.filter((c) => c.value === 0).length).toBe(emptyBefore - 1);
    const i = s.selected as number;
    expect(s.cells[i].value).toBe(s.solution[i]);
  });

  it('auto-erase clears a placed digit from peer pencil marks when enabled', () => {
    let s = createGame(puzzle, { autoErase: true });
    const d = Number(SOL[2]); // correct value for cell 2
    s = toggleNotesMode(s);
    s = inputDigit(s, 3, d); // pencil-mark d in cell 3 (a row peer of cell 2)
    expect(s.cells[3].notes & (1 << d)).toBeTruthy();
    s = toggleNotesMode(s);
    s = inputDigit(s, 2, d); // place d correctly in cell 2
    expect(s.cells[3].notes & (1 << d)).toBeFalsy();
  });

  it('auto-erase off leaves peer pencil marks intact', () => {
    let s = createGame(puzzle, { autoErase: false });
    const d = Number(SOL[2]);
    s = toggleNotesMode(s);
    s = inputDigit(s, 3, d);
    s = toggleNotesMode(s);
    s = inputDigit(s, 2, d);
    expect(s.cells[3].notes & (1 << d)).toBeTruthy();
  });
});
