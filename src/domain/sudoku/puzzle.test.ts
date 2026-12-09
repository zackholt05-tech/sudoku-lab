import { describe, expect, it } from 'vitest';
import { assessPuzzle, isPlayable, makePuzzleRecord, parsePuzzleText, puzzleIdOf } from './puzzle';

const P = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';

describe('parsePuzzleText', () => {
  it('accepts 0 or . for empties and ignores whitespace', () => {
    const dotted = P.replace(/0/g, '.');
    const spaced = dotted.match(/.{9}/g)!.join('\n  ');
    const a = parsePuzzleText(spaced);
    expect(a.ok && a.board.join('')).toBe(P);
  });

  it('rejects unexpected characters with their position', () => {
    const r = parsePuzzleText(`x${P.slice(1)}`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('position 1');
  });

  it('rejects the wrong length', () => {
    const r = parsePuzzleText(P.slice(1));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('80');
  });
});

describe('assessment and records', () => {
  it('derives stable content IDs', () => {
    expect(puzzleIdOf(P)).toMatch(/^sl1-[0-9a-f]{16}$/);
    expect(puzzleIdOf(P)).toBe(puzzleIdOf(P.split('').map(Number)));
    expect(puzzleIdOf(P)).not.toBe(puzzleIdOf(`1${P.slice(1)}`));
  });

  it('classifies unique, multiple and conflicting puzzles', () => {
    const board = P.split('').map(Number);
    const unique = assessPuzzle(board);
    expect(unique.uniqueness).toBe('unique');
    expect(isPlayable(makePuzzleRecord(unique, 'imported'))).toBe(true);

    expect(assessPuzzle(new Array(81).fill(0)).uniqueness).toBe('multiple');

    const conflict = board.slice();
    conflict[2] = 5; // duplicates the 5 at R1C1
    const c = assessPuzzle(conflict);
    expect(c.uniqueness).toBe('unsolvable');
    expect(c.conflicts).toContain(0);
    expect(isPlayable(makePuzzleRecord(c, 'imported'))).toBe(false);
  });
});
