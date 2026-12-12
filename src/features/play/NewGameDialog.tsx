/**
 * New game: difficulty, daily puzzle, explicit seed, or pasted import (validated
 * in the engine worker with conflict and uniqueness checks). The form is shown
 * in a dialog during a game and inline on Play when there is no game to resume.
 */
'use client';

import { useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { Button, SegmentedControl } from '@/components/ui/primitives';
import { dateKey, dailyConfig } from '@/domain/generator/daily';
import { DIFFICULTY_LABELS, DIFFICULTY_NAME, type DifficultyLabel } from '@/domain/sudoku/puzzle';
import { ratingLabelText } from '@/domain/deductions/rating';
import { cellLabel } from '@/domain/sudoku/core';
import type { AssessOutcome } from '@/workers/engine-handlers';
import { engine } from '@/workers/engine-client';
import type { GameSource } from './usePlaySession';

type Tab = 'difficulty' | 'daily' | 'seed' | 'import';

export function NewGameDialog({
  open,
  onClose,
  onStart,
  defaultTarget,
}: {
  open: boolean;
  onClose: () => void;
  onStart: (s: GameSource) => void;
  defaultTarget: DifficultyLabel;
}) {
  return (
    <Dialog open={open} onClose={onClose} title="New game">
      <NewGameForm onStart={onStart} defaultTarget={defaultTarget} />
    </Dialog>
  );
}

export function NewGameForm({ onStart, defaultTarget }: { onStart: (s: GameSource) => void; defaultTarget: DifficultyLabel }) {
  const [tab, setTab] = useState<Tab>('difficulty');
  const [target, setTarget] = useState<DifficultyLabel>(defaultTarget);
  const [seedText, setSeedText] = useState('');
  const [importText, setImportText] = useState('');
  const [assess, setAssess] = useState<AssessOutcome | null>(null);
  const [checking, setChecking] = useState(false);
  const today = dateKey();
  const daily = dailyConfig(today);
  const seed = /^\d{1,10}$/.test(seedText.trim()) ? Number(seedText.trim()) : null;
  const seedValid = seed !== null && seed <= 0xffffffff;

  async function check() {
    setChecking(true);
    try {
      setAssess(await engine().request('assess', { text: importText }, { latest: 'assess' }));
    } catch (err) {
      setAssess({ ok: false, error: err instanceof Error ? err.message : 'Could not check the puzzle.' });
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <div className="mb-4">
        <SegmentedControl
          label="Puzzle source"
          value={tab}
          onChange={setTab}
          size="sm"
          options={[
            { value: 'difficulty', label: 'Difficulty' },
            { value: 'daily', label: 'Daily' },
            { value: 'seed', label: 'Seed' },
            { value: 'import', label: 'Import' },
          ]}
        />
      </div>

      {tab === 'difficulty' || tab === 'seed' ? (
        <div className="mb-4">
          <div className="label-instrument mb-2">Difficulty</div>
          <SegmentedControl
            label="Difficulty"
            value={target}
            onChange={setTarget}
            options={DIFFICULTY_LABELS.map((d) => ({ value: d, label: DIFFICULTY_NAME[d] }))}
          />
          <p className="mt-2 text-[13px] text-fg-3">
            Rated by the hardest technique the logical solver needs (rating-1): Easy uses singles only, Medium adds locked candidates and pairs,
            Hard adds triples and X-Wing, Expert needs Swordfish or XY-Wing.
          </p>
        </div>
      ) : null}

      {tab === 'difficulty' ? (
        <Button variant="primary" className="w-full" onClick={() => onStart({ kind: 'random', target })}>
          Generate {DIFFICULTY_NAME[target]} puzzle
        </Button>
      ) : null}

      {tab === 'daily' ? (
        <div className="space-y-3">
          <p className="text-sm text-fg-2">
            The puzzle for <span className="font-mono">{today}</span> is the same on every device: {DIFFICULTY_NAME[daily.target]}, seed{' '}
            <span className="font-mono">{daily.seed}</span>. There is no streak; it is just a shared puzzle.
          </p>
          <Button variant="primary" className="w-full" onClick={() => onStart({ kind: 'daily', key: today })}>
            Play today’s puzzle
          </Button>
        </div>
      ) : null}

      {tab === 'seed' ? (
        <div className="space-y-3">
          <label className="block text-sm">
            Seed (0–4294967295)
            <input
              value={seedText}
              onChange={(e) => setSeedText(e.target.value)}
              inputMode="numeric"
              className="mt-1 block h-10 w-full border border-line bg-canvas px-3 font-mono"
              placeholder="e.g. 20261208"
            />
          </label>
          <p className="text-[13px] text-fg-3">The same seed and difficulty give the same puzzle for generator version gen-2, on any device.</p>
          <Button variant="primary" className="w-full" disabled={!seedValid} onClick={() => seedValid && onStart({ kind: 'seeded', target, seed: seed! })}>
            Generate from seed
          </Button>
        </div>
      ) : null}

      {tab === 'import' ? (
        <div className="space-y-3">
          <label className="block text-sm">
            81 cells: digits 1–9, with 0 or . for empty cells. Spaces and line breaks are ignored.
            <textarea
              value={importText}
              onChange={(e) => {
                setImportText(e.target.value);
                setAssess(null);
              }}
              rows={5}
              spellCheck={false}
              maxLength={4096}
              className="mt-1 block w-full border border-line bg-canvas p-3 font-mono text-[13px] leading-relaxed"
              placeholder="53..7....6..195....98....6.8...6...34..8.3..17...2...6.6....28....419..5....8..79"
            />
          </label>
          <Button onClick={() => void check()} disabled={!importText.trim() || checking}>
            {checking ? 'Checking…' : 'Check puzzle'}
          </Button>
          {assess ? (
            <div role="status" className="border border-line p-3 text-sm">
              {!assess.ok ? (
                <p className="text-err">{assess.error}</p>
              ) : (
                <>
                  <p className={assess.playable ? 'text-ok' : 'text-warn'}>{assess.message}</p>
                  <p className="mt-1 text-xs text-fg-3 num-tabular">
                    {assess.record.clueCount} givens · {assess.record.id}
                    {assess.record.rating ? ` · ${ratingLabelText(assess.record.rating)}` : ''}
                  </p>
                  {assess.conflicts.length ? (
                    <p className="mt-1 text-xs text-err">Conflicts: {assess.conflicts.map(cellLabel).join(', ')}</p>
                  ) : null}
                  {assess.playable ? (
                    <Button variant="primary" className="mt-3 w-full" onClick={() => onStart({ kind: 'puzzle', record: assess.record })}>
                      Play this puzzle
                    </Button>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          <p className="text-[13px] text-fg-3">The puzzle is checked in this browser; nothing is uploaded.</p>
        </div>
      ) : null}
    </>
  );
}
