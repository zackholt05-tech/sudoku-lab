/**
 * Workbench: one model, one board, one forward pass in the worker. The
 * board shows the decoded output (masked or raw, any round for the GNN and
 * RRN, attention for the transformer); the side panel picks the model and
 * view and inspects the selected cell. Boards the models were never
 * trained on are flagged; boards they cannot read (conflicts, a cell with
 * no legal digit, nothing to fill) are refused. Comparison with the
 * solution happens only on request. The run can be exported as JSON.
 */
'use client';

import { useEffect, useMemo, useState } from 'react';
import { type Board, conflictCells, encodeBoard } from '@/domain/sudoku/core';
import { checkInput, decode, type ScoreMode } from '@/ml/decode';
import { type ModelEntry, primaryOutput } from '@/ml/manifest';
import type { OutputTensor } from '@/ml/runtime';
import { Button, ErrorState, Metric, SegmentedControl } from '@/components/ui/primitives';
import { isCancelled } from '@/workers/client';
import { neural } from '@/workers/neural-client';
import type { PuzzleSource } from '../sources/load';
import { AttentionControls, type AttentionPick, attentionRow } from './AttentionControls';
import { CellInspector } from './CellInspector';
import { ORT_WASM_GZIP_BYTES } from '@/ml/runtime-size';
import { TRAIN_CLUES, fmtBytes } from './data';
import { exportRun } from './exportRun';
import { ModelPicker } from './ModelPicker';
import { allowDownloads, ensureModel, useDownloadsAllowed, useModelLoad } from './models';
import { type BoardView, ProbBoard, ScaleLegend } from './ProbBoard';

type Run = { key: string } & ({ status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; outputs: Record<string, OutputTensor>; ms: number });

export function Workbench({
  source,
  input,
  playerCells,
  models,
  entry,
  onModel,
}: {
  source: PuzzleSource;
  input: Board;
  playerCells: ReadonlySet<number>;
  models: ModelEntry[];
  entry: ModelEntry;
  onModel: (id: string) => void;
}) {
  const check = useMemo(() => checkInput(input), [input]);
  const [result, setResult] = useState<Run>({ key: '', status: 'loading' });
  const [mode, setMode] = useState<ScoreMode>('masked');
  const [view, setView] = useState<BoardView>('cloud');
  const [roundPick, setRoundPick] = useState<{ id: string; round: number | null }>({ id: entry.id, round: null });
  const round = roundPick.id === entry.id ? roundPick.round : null;
  const setRound = (r: number | null) => setRoundPick({ id: entry.id, round: r });
  const [selected, setSelected] = useState(() => Math.max(0, input.findIndex((v) => !v)));
  const [revealed, setRevealed] = useState(false);
  const [attention, setAttention] = useState<AttentionPick>({ on: false, layer: 0, head: 'mean' });
  const load = useModelLoad(entry.id);
  const allowed = useDownloadsAllowed();
  const givensKey = encodeBoard(input);
  const runKey = `${entry.id}|${givensKey}`;
  const run: Run = result.key === runKey ? result : { key: runKey, status: 'loading' };

  useEffect(() => {
    if (!check.ok || !allowed) return;
    let live = true;
    const key = `${entry.id}|${givensKey}`;
    ensureModel(entry)
      .then(() => neural().request('infer', { id: entry.id, givens: givensKey }, { latest: 'workbench' }))
      .then((r) => live && setResult({ key, status: 'ready', outputs: r.outputs, ms: r.ms }))
      .catch((err: unknown) => {
        if (!live || isCancelled(err)) return;
        setResult({ key, status: 'failed', message: err instanceof Error ? err.message : String(err) });
      });
    return () => {
      live = false;
    };
  }, [entry, givensKey, check.ok, allowed]);

  const outputs = run.status === 'ready' ? run.outputs : null;
  const roundSpec = entry.outputs.find((o) => o.schema === 'rounds-81x9-logits-v1');
  const roundsOut = outputs && roundSpec ? outputs[roundSpec.name] : undefined;
  const roundCount = roundsOut?.dims[1] ?? 0;
  const attnOut = entry.outputs.find((o) => o.schema === 'layers-heads-81x81-attention-v1');
  const decoded = useMemo(() => {
    if (!outputs) return null;
    if (roundsOut && round !== null && round < roundCount) return decode(input, roundsOut.data, mode, round * 729);
    return decode(input, outputs[primaryOutput(entry)].data, mode);
  }, [outputs, roundsOut, round, roundCount, input, mode, entry]);
  const weights = attention.on && attnOut && outputs ? attentionRow(outputs[attnOut.name], attention, selected) : null;
  const conflicts = useMemo(() => {
    if (!decoded) return new Set<number>();
    const all = conflictCells(Array.from(decoded.board));
    return new Set([...all].filter((i) => !input[i]));
  }, [decoded, input]);
  const solution = source.solution;
  const wrong = useMemo(() => {
    if (!revealed || !decoded || !solution) return undefined;
    return new Set(Array.from({ length: 81 }, (_, i) => i).filter((i) => !input[i] && decoded.board[i] !== solution[i]));
  }, [revealed, decoded, solution, input]);

  const empty = input.filter((v) => !v).length;
  const clues = 81 - empty - playerCells.size;
  const flags = [
    playerCells.size ? `The board includes ${playerCells.size} player entr${playerCells.size === 1 ? 'y' : 'ies'} (dotted). The models were trained only on puzzles' givens, so this input is outside their training data.` : null,
    clues < TRAIN_CLUES.min || clues > TRAIN_CLUES.max ? `${clues} clues: the models were trained on puzzles with ${TRAIN_CLUES.min}–${TRAIN_CLUES.max}, so treat this output as out of distribution.` : null,
    source.uniqueness === 'multiple' ? 'This puzzle has more than one solution; the models were trained only on puzzles with exactly one.' : null,
    source.uniqueness === 'unsolvable' ? 'This puzzle has no solution, so no prediction can be right.' : null,
  ].filter(Boolean) as string[];
  const confident = decoded ? Array.from(decoded.confidence).filter((c, i) => !input[i] && c >= 0.9).length : 0;
  const meanConf = decoded ? Array.from(decoded.confidence).reduce((s, c, i) => (input[i] ? s : s + c), 0) / Math.max(1, empty) : 0;
  const policyValue = outputs?.value?.data[0];

  if (!check.ok) return <ErrorState title="The models cannot read this board">{check.message}</ErrorState>;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="relative">
          <ProbBoard
            input={input}
            decoded={decoded}
            view={attention.on && weights ? 'digits' : view}
            selected={selected}
            onSelect={setSelected}
            wrong={wrong}
            conflicts={conflicts}
            weights={weights}
            playerCells={playerCells}
            label={`${source.title}, read by ${entry.title}. Use the arrow keys to move between cells.`}
          />
          {!allowed ? (
            <div className="absolute inset-x-0 bottom-0 m-3 flex flex-wrap items-center gap-3 text-plate px-4 py-3 text-[13px] text-fg-2">
              <span>Data saver is on, so no model has been downloaded.</span>
              <Button size="sm" variant="primary" onClick={allowDownloads}>
                Run {entry.title} (up to {fmtBytes(ORT_WASM_GZIP_BYTES + entry.bytes)})
              </Button>
            </div>
          ) : run.status !== 'ready' ? (
            <div className="absolute inset-x-0 bottom-0 m-3 text-plate px-4 py-3 text-[13px] text-fg-2" role="status">
              {run.status === 'failed'
                ? <span className="text-err">{run.message}</span>
                : load.status === 'loading' && load.phase === 'download'
                  ? `Downloading ${entry.title}… ${Math.round((100 * load.done) / Math.max(1, load.total))}%`
                  : load.status === 'loading'
                    ? 'Starting the runtime…'
                    : 'Running the model…'}
            </div>
          ) : null}
        </div>
        {attention.on && weights ? <ScaleLegend view="attention" /> : view === 'confidence' || view === 'entropy' ? <ScaleLegend view={view} /> : null}
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 border border-line bg-panel p-4 sm:grid-cols-4">
          <Metric label="Forward pass" value={run.status === 'ready' ? run.ms.toFixed(1) : '—'} unit="ms" hint="in this browser" />
          <Metric label="Mean confidence" value={decoded ? `${Math.round(meanConf * 100)}` : '—'} unit="%" hint={`over ${empty} empty cells`} />
          <Metric label="Confident" value={decoded ? confident : '—'} hint="cells at 90% or more" />
          <Metric label="Conflicts" value={decoded ? conflicts.size : '—'} hint="predicted digits that repeat" />
        </div>
        {flags.length ? (
          <ul className="space-y-1 border-l-2 border-warn pl-3 text-[13px] leading-relaxed text-fg-2" aria-label="Distribution warnings">
            {flags.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!decoded || !solution} onClick={() => setRevealed((r) => !r)} aria-pressed={revealed}>
            {revealed ? 'Hide the comparison' : 'Compare with the solution'}
          </Button>
          <Button size="sm" variant="ghost" disabled={!decoded || run.status !== 'ready'} onClick={() => decoded && run.status === 'ready' && exportRun({ source, input, entry, mode, round, decoded, ms: run.ms })}>
            Export JSON
          </Button>
          <span className="text-[12px] text-fg-3" aria-live="polite">
            {revealed && wrong && decoded ? `${empty - wrong.size} of ${empty} empty cells match the solution; mismatches are outlined.` : !solution ? 'This source has no known unique solution.' : ''}
          </span>
        </div>
      </div>

      <div className="space-y-5">
        <ModelPicker models={models} selected={entry.id} onSelect={onModel} />
        <div className="flex flex-wrap gap-x-5 gap-y-3">
          <Control label="Output">
            <SegmentedControl size="sm" label="Output" value={mode} onChange={setMode} options={[{ value: 'masked', label: 'Masked' }, { value: 'raw', label: 'Raw' }]} />
          </Control>
          <Control label="View">
            <SegmentedControl
              size="sm"
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: 'cloud', label: 'Cloud' },
                { value: 'digits', label: 'Digits' },
                { value: 'confidence', label: 'Confidence' },
                { value: 'entropy', label: 'Entropy' },
              ]}
            />
          </Control>
        </div>
        {roundCount ? (
          <Control label={`Round ${round === null ? roundCount : round + 1} of ${roundCount}`}>
            <input
              type="range"
              min={1}
              max={roundCount}
              value={round === null ? roundCount : round + 1}
              onChange={(e) => setRound(Number(e.target.value) === roundCount ? null : Number(e.target.value) - 1)}
              aria-label="Message-passing round"
              className="hero-scrub block w-full max-w-sm"
              style={{ ['--fill' as string]: `${(100 * ((round === null ? roundCount : round + 1) - 1)) / Math.max(1, roundCount - 1)}%` }}
            />
          </Control>
        ) : null}
        {attnOut ? <AttentionControls spec={attnOut.shape} pick={attention} onPick={setAttention} cell={selected} /> : null}
        {entry.family === 'policy' ? (
          <p className="border-l-2 border-warn pl-3 text-[13px] leading-relaxed text-fg-2">
            Experimental. The policy scores (cell, digit) placements; the board shows its preferred digit per cell.
            {policyValue !== undefined ? ` Its value estimate for this board is ${policyValue.toFixed(2)} (−1 predicts a dead end, +1 a solve).` : ''}
          </p>
        ) : null}
        <div className="border border-line bg-panel p-4">
          {decoded ? (
            <CellInspector cell={selected} given={input[selected]} decoded={decoded} mode={mode} rounds={roundsOut ? { data: roundsOut.data, count: roundCount } : null} />
          ) : (
            <p className="text-[13px] text-fg-3">Select a cell once the model has run.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function Control({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="label-instrument">{label}</div>
      {children}
    </div>
  );
}
