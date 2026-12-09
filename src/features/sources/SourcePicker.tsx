/**
 * Chooses a puzzle source: the current game (read-only), a named reference
 * board, a solver-suite puzzle, a seeded puzzle or a pasted puzzle. Session
 * sources come from Review links and are shown with a way back to the replay.
 */
'use client';

import Link from 'next/link';
import { useState } from 'react';
import { DIFFICULTY_LABELS, DIFFICULTY_NAME, type DifficultyLabel, parsePuzzleText } from '@/domain/sudoku/puzzle';
import { encodeBoard } from '@/domain/sudoku/core';
import { Button, SegmentedControl } from '@/components/ui/primitives';
import { GOLDEN } from '@/domain/solvers/golden';
import { FIXTURE_NAMES, FIXTURE_TITLES, type FixtureName } from './fixtures';
import type { SourceSpec } from './spec';

type Tab = 'session' | 'current' | 'fixture' | 'golden' | 'seed' | 'import';
const field = 'h-8 rounded-md border border-line bg-panel px-2 text-[13px] text-fg';

export function SourcePicker({
  spec,
  onOpen,
  replayHref,
  suite = false,
}: {
  spec: SourceSpec;
  onOpen: (s: SourceSpec) => void;
  replayHref: string | null;
  /** Offer the solver suite (Laboratory). */
  suite?: boolean;
}) {
  const [tab, setTab] = useState<Tab>(spec.kind);
  const [fixture, setFixture] = useState<FixtureName>(spec.kind === 'fixture' ? spec.name : 'classic');
  const [golden, setGolden] = useState(spec.kind === 'golden' ? spec.id : GOLDEN[2].id);
  const [seed, setSeed] = useState(spec.kind === 'seed' ? String(spec.seed) : '1');
  const [target, setTarget] = useState<DifficultyLabel>(spec.kind === 'seed' ? spec.target : 'medium');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const openSeed = () => {
    const n = Number(seed);
    if (!/^\d+$/.test(seed.trim()) || n > 0xffffffff) return setError('Enter a whole number from 0 to 4294967295.');
    setError(null);
    onOpen({ kind: 'seed', seed: n, target });
  };
  const openImport = () => {
    const r = parsePuzzleText(text);
    if (!r.ok) return setError(r.error);
    setError(null);
    onOpen({ kind: 'import', puzzle: encodeBoard(r.board) });
  };

  return (
    <div className="space-y-3">
      <SegmentedControl
        size="sm"
        label="Source"
        value={tab}
        options={[
          ...(spec.kind === 'session' ? [{ value: 'session' as const, label: 'Stored session' }] : []),
          { value: 'current', label: 'Current game' },
          ...(suite ? [{ value: 'golden' as const, label: 'Suite' }] : []),
          { value: 'fixture', label: 'Fixture' },
          { value: 'seed', label: 'Seed' },
          { value: 'import', label: 'Paste' },
        ]}
        onChange={(t) => {
          setTab(t);
          setError(null);
        }}
      />
      {tab === 'session' && spec.kind === 'session' ? (
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-fg-2">
          <span>
            Session <span className="font-mono">{spec.session}</span>, opened from Review. Read-only: the stored history is not changed.
          </span>
          {replayHref ? (
            <Link href={replayHref} className="text-accent underline-offset-2 hover:underline">
              Back to the replay
            </Link>
          ) : null}
        </div>
      ) : tab === 'current' ? (
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-fg-2">
          <span>The game in progress, as last saved. Read-only: Play is not affected.</span>
          <Button size="sm" onClick={() => onOpen({ kind: 'current' })}>
            Open current game
          </Button>
        </div>
      ) : tab === 'golden' ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[13px] text-fg-2">
            Suite puzzle
            <select className={field} value={golden} onChange={(e) => setGolden(e.target.value)}>
              {GOLDEN.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" onClick={() => onOpen({ kind: 'golden', id: golden })}>
            Open
          </Button>
        </div>
      ) : tab === 'fixture' ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[13px] text-fg-2">
            Fixture
            <select className={field} value={fixture} onChange={(e) => setFixture(e.target.value as FixtureName)}>
              {FIXTURE_NAMES.map((n) => (
                <option key={n} value={n}>
                  {FIXTURE_TITLES[n]}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" onClick={() => onOpen({ kind: 'fixture', name: fixture })}>
            Open
          </Button>
        </div>
      ) : tab === 'seed' ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-[13px] text-fg-2">
            Seed
            <input className={`${field} w-32 font-mono`} inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-[13px] text-fg-2">
            Target
            <select className={field} value={target} onChange={(e) => setTarget(e.target.value as DifficultyLabel)}>
              {DIFFICULTY_LABELS.map((d) => (
                <option key={d} value={d}>
                  {DIFFICULTY_NAME[d]}
                </option>
              ))}
            </select>
          </label>
          <Button size="sm" onClick={openSeed}>
            Generate
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <label className="block text-[13px] text-fg-2">
            Puzzle (81 cells; digits, with 0 or . for empty)
            <textarea className={`${field} mt-1 block h-20 w-full py-1.5 font-mono`} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
          </label>
          <Button size="sm" onClick={openImport}>
            Open
          </Button>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-[12px] text-err">
          {error}
        </p>
      ) : null}
    </div>
  );
}
