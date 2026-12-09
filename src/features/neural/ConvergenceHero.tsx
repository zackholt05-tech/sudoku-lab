/**
 * Neural Lab hero: the recurrent relational network solving the solver
 * suite's hard puzzle round by round, computed in the visitor's browser.
 * The board starts from the rules alone (every legal digit equally likely)
 * and each of the model's eight rounds is shown as it came out of the
 * network (masked). The strip under the board charts, per round, how many
 * empty cells the model has right; it doubles as the round control. With
 * reduced motion it rests on the last round; with Save-Data it waits for a
 * click before downloading anything.
 */
'use client';

import { useEffect, useMemo, useState } from 'react';
import { goldenById } from '@/domain/solvers/golden';
import { CELLS, decodeBoard } from '@/domain/sudoku/core';
import { type Decoded, decode } from '@/ml/decode';
import { ORT_WASM_GZIP_BYTES } from '@/ml/runtime-size';
import { DotLoader } from '@/components/fx/DotLoader';
import { Button, cx } from '@/components/ui/primitives';
import { neural } from '@/workers/neural-client';
import { RESULTS, fmtBytes, fmtParams } from './data';
import { ensureModel, loadManifest, prefersSaveData, useModelLoad } from './models';
import { ProbBoard } from './ProbBoard';

const HERO_MODEL = 'rrn-small';
const HERO_PUZZLE = goldenById('rated-hard')!;
const STEP_MS = 950;

interface Round {
  decoded: Decoded;
  correct: number;
  confident: number;
  meanBits: number;
}

type HeroState =
  | { status: 'starting' }
  | { status: 'waiting' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; rounds: Round[]; ms: number; params: number };

function summarize(decoded: Decoded, givens: readonly number[], solution: readonly number[]): Round {
  let correct = 0;
  let confident = 0;
  let bits = 0;
  let open = 0;
  for (let i = 0; i < CELLS; i++) {
    if (givens[i]) continue;
    open++;
    if (decoded.digit[i] === solution[i]) correct++;
    if (decoded.confidence[i] >= 0.9) confident++;
    bits += decoded.entropy[i];
  }
  return { decoded, correct, confident, meanBits: bits / open };
}

export function ConvergenceHero() {
  const givens = useMemo(() => decodeBoard(HERO_PUZZLE.givens), []);
  const solution = useMemo(() => decodeBoard(HERO_PUZZLE.solution!), []);
  const open = givens.filter((v) => !v).length;
  const prior = useMemo(() => summarize(decode(givens, new Float32Array(CELLS * 9), 'masked'), givens, solution), [givens, solution]);
  const [state, setState] = useState<HeroState>({ status: 'starting' });
  const [asked, setAsked] = useState(false);
  const [reduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [round, setRound] = useState(0);
  const [playing, setPlaying] = useState(false);
  const load = useModelLoad(HERO_MODEL);

  useEffect(() => {
    let live = true;
    (async () => {
      if (!asked && prefersSaveData()) return setState({ status: 'waiting' });
      const manifest = await loadManifest();
      const entry = manifest.models.find((m) => m.id === HERO_MODEL);
      if (!entry) throw new Error('The recurrent model is missing from the registry.');
      await ensureModel(entry);
      const givensText = HERO_PUZZLE.givens;
      await neural().request('infer', { id: entry.id, givens: givensText });
      const timed = await neural().request('infer', { id: entry.id, givens: givensText });
      const rl = timed.outputs.round_logits;
      const n = rl.dims[1];
      const rounds = [prior, ...Array.from({ length: n }, (_, r) => summarize(decode(givens, rl.data, 'masked', r * CELLS * 9), givens, solution))];
      if (!live) return;
      setState({ status: 'ready', rounds, ms: timed.ms, params: entry.parameters });
      setRound(reduced ? n : 0);
      setPlaying(!reduced);
    })().catch((err: unknown) => live && setState({ status: 'failed', message: err instanceof Error ? err.message : String(err) }));
    return () => {
      live = false;
    };
  }, [asked, givens, solution, prior, reduced]);

  const rounds = state.status === 'ready' ? state.rounds : null;
  const last = rounds ? rounds.length - 1 : 8;
  const animating = playing && !!rounds && round < last;
  useEffect(() => {
    if (!animating) return;
    const t = setTimeout(() => setRound((r) => r + 1), round === 0 ? STEP_MS * 1.4 : STEP_MS);
    return () => clearTimeout(t);
  }, [animating, round]);

  const shown = rounds ? rounds[round] : prior;
  const caption =
    state.status === 'ready'
      ? round === 0
        ? `Before the model: every legal digit equally likely (taking the smallest would get ${prior.correct} of ${open} empty cells right).`
        : `Round ${round} of ${last}: ${shown.correct} of ${open} empty cells right, ${shown.confident} at 90% confidence or more, ${shown.meanBits.toFixed(2)} bits of uncertainty per cell on average.`
      : null;

  return (
    <figure className="w-full">
      <div className="relative">
        <ProbBoard
          input={givens}
          decoded={shown.decoded}
          view="cloud"
          label={`The solver suite's hard puzzle with the recurrent model's prediction ${round === 0 ? 'before its first round' : `after round ${round}`}: dots are candidate digits sized by probability; digits appear where the model is confident.`}
        />
        {state.status !== 'ready' ? (
          <div className="absolute inset-x-0 bottom-0 m-3 text-plate px-4 py-3 text-[13px] text-fg-2">
            <HeroStatus state={state} load={load} onLoad={() => setAsked(true)} />
          </div>
        ) : null}
      </div>
      <div className="text-plate border-t-0 px-4 pt-3 pb-4">
        <RoundStrip rounds={rounds} prior={prior} open={open} round={round} onRound={(r) => (setPlaying(false), setRound(r))} />
        <div className="mt-3 flex items-center gap-3">
          <Button
            size="sm"
            variant="ghost"
            disabled={!rounds}
            onClick={() => {
              if (animating) return setPlaying(false);
              if (round >= last) setRound(0);
              setPlaying(true);
            }}
          >
            {animating ? 'Pause' : round >= last ? 'Replay' : 'Play'}
          </Button>
          <span className="text-[12px] text-fg-3 num-tabular">{state.status === 'ready' ? `Forward pass ${state.ms.toFixed(1)} ms on this device` : ' '}</span>
        </div>
        <figcaption className="mt-3 min-h-[3.2em] text-[13px] leading-relaxed text-fg-3" aria-live="polite">
          {caption ?? 'The board shows the legal candidates while the model loads.'}
        </figcaption>
        <p className="mt-2 text-[12px] leading-relaxed text-fg-3">
          Recurrent relational network{state.status === 'ready' ? `, ${fmtParams(state.params)} parameters` : ''}. In each round every cell exchanges messages with the 20 cells
          that share its row, column or box. Masked output: digits the rules already exclude get no probability.
        </p>
      </div>
    </figure>
  );
}

function HeroStatus({ state, load, onLoad }: { state: HeroState; load: ReturnType<typeof useModelLoad>; onLoad: () => void }) {
  if (state.status === 'waiting')
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span>Data saver is on, so nothing has been downloaded.</span>
        <Button size="sm" variant="primary" onClick={onLoad}>
          Load the model (about {fmtBytes(ORT_WASM_GZIP_BYTES + RESULTS.models[HERO_MODEL].compressedBytes)})
        </Button>
      </div>
    );
  if (state.status === 'failed') return <span className="text-err">The model could not run here. {state.message}</span>;
  const label =
    load.status === 'loading' && load.phase === 'download'
      ? `Downloading the recurrent model… ${Math.round((100 * load.done) / Math.max(1, load.total))}%`
      : load.status === 'loading'
        ? `Starting the ONNX runtime (about ${fmtBytes(ORT_WASM_GZIP_BYTES)} the first time)…`
        : 'Running the model…';
  return (
    <span className="flex items-center gap-3" role="status">
      <DotLoader className="shrink-0" />
      {label}
    </span>
  );
}

/** Per-round share of empty cells the model has right, as bars that also pick the round. */
function RoundStrip({ rounds, prior, open, round, onRound }: { rounds: Round[] | null; prior: Round; open: number; round: number; onRound: (r: number) => void }) {
  const items = rounds ?? [prior, ...Array.from({ length: 8 }, () => null)];
  return (
    <div role="radiogroup" aria-label="Round" className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((r, i) => {
        const share = r ? r.correct / open : 0;
        const active = i === round;
        return (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={!r || !rounds}
            onClick={() => onRound(i)}
            aria-label={r ? `${i === 0 ? 'Before the model' : `Round ${i}`}: ${r.correct} of ${open} cells right` : `Round ${i}`}
            className="group flex flex-col items-stretch disabled:cursor-default"
          >
            <span className="relative h-12 w-full border-b border-line-strong">
              <span
                className={cx('absolute inset-x-[18%] bottom-0 transition-all duration-500', active ? 'bg-accent' : 'bg-fg-3/45 group-hover:bg-fg-3/80')}
                style={{ height: `${share * 100}%` }}
              />
            </span>
            <span className={cx('mt-1 text-center font-mono text-[10px] num-tabular', active ? 'text-fg' : 'text-fg-3')}>{i === 0 ? '0' : i}</span>
            <span className={cx('text-center font-mono text-[10px] num-tabular', active ? 'text-fg' : 'text-fg-3')}>{r ? `${Math.round(share * 100)}%` : ''}</span>
          </button>
        );
      })}
    </div>
  );
}
