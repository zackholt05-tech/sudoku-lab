/**
 * Play module: a start screen to choose the puzzle when no game is open, then a
 * board-centred layout with toolbar and number pad, a session inspector (timer,
 * puzzle facts, controls), justified hints, completion summary, Zen mode and
 * the full keyboard matrix.
 */
'use client';

import { useCallback, useMemo, useState } from 'react';
import { NumberPad, ToolButton } from '@/components/board/NumberPad';
import { type CellMark, SudokuBoard, moveSelection } from '@/components/board/SudokuBoard';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { IconErase, IconHint, IconNotes, IconPause, IconRedo, IconRestart, IconResume, IconUndo, IconZen } from '@/components/ui/icons';
import { Button, ErrorState, LoadingState, cx } from '@/components/ui/primitives';
import { ENGINE_VERSION } from '@/domain/deductions/engine';
import { ratingLabelText } from '@/domain/deductions/rating';
import { TECHNIQUE_BY_ID } from '@/domain/deductions/types';
import { cmdApplyHint, cmdErase, cmdPlace, cmdRedo, cmdReveal, cmdToggleNote, cmdUndo, incorrectCells } from '@/domain/sessions/reducer';
import { boxOf, cellLabel, colOf, conflictCells, encodeBoard, legalMasks, rowOf } from '@/domain/sudoku/core';
import { playEffect } from '@/features/audio/engine';
import { useApp } from '@/state/app-store';
import { isCancelled } from '@/workers/client';
import { engine } from '@/workers/engine-client';
import { CompletionPanel } from './CompletionPanel';
import { type HintState, HintPanel } from './HintPanel';
import { NewGameDialog, NewGameForm } from './NewGameDialog';
import { Timer } from './Timer';
import { useGameKeys } from './useGameKeys';
import { type GameSource, usePlaySession } from './usePlaySession';
import { Lamp } from '@/components/fx/Lamp';

export function PlayScreen() {
  const { controller, snapshot, phase, error, notice, setNotice, startNew, restart, takeOver } = usePlaySession();
  const { prefs, zen, setZen } = useApp();
  const [selected, setSelected] = useState<number | null>(null);
  const [notesMode, setNotesMode] = useState(false);
  const [hint, setHint] = useState<HintState>({ status: 'idle' });
  const [newGameOpen, setNewGameOpen] = useState(false);
  const [pendingSource, setPendingSource] = useState<GameSource | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [announce, setAnnounce] = useState('');

  const state = snapshot?.state ?? null;
  const active = state?.status === 'active';
  const canEdit = !!state && active && !state.paused && !snapshot?.readOnly;
  const valuesKey = state ? encodeBoard(state.values) : '';

  const conflicts = useMemo(() => (state && state.settings.errorMode !== 'none' ? conflictCells(state.values) : new Set<number>()), [state]);
  const incorrect = useMemo(() => new Set(state && state.settings.errorMode === 'correctness' ? incorrectCells(state) : []), [state]);
  const autoCandidates = useMemo(() => (state?.settings.autoCandidates ? legalMasks(state.values) : null), [state]);
  const counts = useMemo(() => {
    const c = new Array<number>(10).fill(0);
    if (state) for (const v of state.values) c[v]++;
    return c;
  }, [state]);

  const hintStale = hint.status === 'done' && hint.values !== valuesKey;
  const hintOverlay = useMemo(() => {
    const marks = new Map<number, CellMark>();
    const elims = new Map<number, number>();
    const places = new Map<number, number>();
    if (hint.status !== 'done' || hintStale || hint.result.kind !== 'chain') return { marks, elims, places };
    const d = hint.result.chain[hint.step];
    for (const c of d.cells) marks.set(c, 'hint-src');
    for (const e of d.eliminations) elims.set(e.cell, (elims.get(e.cell) ?? 0) | (1 << (e.digit - 1)));
    for (const p of d.placements) {
      marks.set(p.cell, 'hint-dst');
      places.set(p.cell, p.digit);
    }
    return { marks, elims, places };
  }, [hint, hintStale]);
  const invalidCells = useMemo(
    () => new Set(hint.status === 'done' && !hintStale && hint.result.kind === 'invalid' ? hint.result.cells : []),
    [hint, hintStale],
  );

  const say = (t: string) => setAnnounce(t);

  const selectCell = useCallback((cell: number) => {
    setSelected((cur) => {
      if (cur !== cell) playEffect('select');
      return cell;
    });
  }, []);

  // ------------------------------------------------------------ actions

  const enter = useCallback(
    (d: number) => {
      if (!controller || !canEdit || selected === null || !state) return;
      if (notesMode) {
        const e = controller.dispatch(cmdToggleNote(state, selected, d));
        if (e) {
          playEffect('note');
          say(`${state.notes[selected] & (1 << (d - 1)) ? 'Removed' : 'Added'} note ${d} at ${cellLabel(selected)}`);
        }
      } else {
        const e = controller.dispatch(cmdPlace(state, selected, d));
        if (e) {
          const next = controller.state;
          const flagged =
            (next.settings.errorMode !== 'none' && conflictCells(next.values).has(selected)) ||
            (next.settings.errorMode === 'correctness' && next.solution !== null && next.solution[selected] !== d);
          playEffect(next.status === 'completed' ? 'complete' : flagged ? 'error' : completesUnit(next.values, selected) ? 'unit' : 'place');
          say(`${cellLabel(selected)} set to ${d}${flagged ? ', flagged' : ''}${next.status === 'completed' ? '. Puzzle solved.' : ''}`);
        }
      }
    },
    [controller, canEdit, selected, state, notesMode],
  );

  const erase = useCallback(() => {
    if (!controller || !canEdit || selected === null || !state) return;
    if (controller.dispatch(cmdErase(state, selected))) {
      playEffect('erase');
      say(`Cleared ${cellLabel(selected)}`);
    }
  }, [controller, canEdit, selected, state]);

  const undo = useCallback(() => {
    if (controller && canEdit && controller.dispatch(cmdUndo(controller.state))) say('Undone');
  }, [controller, canEdit]);
  const redo = useCallback(() => {
    if (controller && canEdit && controller.dispatch(cmdRedo(controller.state))) say('Redone');
  }, [controller, canEdit]);

  const requestHint = useCallback(async () => {
    if (!controller || !canEdit) return;
    const values = encodeBoard(controller.state.values);
    setHint({ status: 'loading' });
    try {
      const result = await engine().request('hint', { values }, { latest: 'hint' });
      // Record the request only if it still describes the current board.
      if (encodeBoard(controller.state.values) === values) {
        if (result.kind === 'chain') {
          const last = result.chain[result.chain.length - 1];
          controller.dispatch({
            kind: 'hint_requested',
            outcome: 'chain',
            deduction: { technique: last.technique, stateHash: last.stateHash, engineVersion: ENGINE_VERSION, chainLength: result.chain.length },
            targetCell: last.placements[0].cell,
          });
        } else if (result.kind !== 'solved') {
          controller.dispatch({ kind: 'hint_requested', outcome: result.kind });
        }
      }
      setHint({ status: 'done', values, result, step: result.kind === 'chain' ? result.chain.length - 1 : 0 });
      if (result.kind === 'chain') playEffect('hint');
      say(result.kind === 'chain' ? 'Hint ready' : result.kind === 'stalled' ? 'No supported technique applies' : 'Board is inconsistent');
    } catch (err) {
      if (!isCancelled(err)) setHint({ status: 'error', message: err instanceof Error ? err.message : 'Hint failed.' });
    }
  }, [controller, canEdit]);

  const applyHint = useCallback(() => {
    if (!controller || hint.status !== 'done' || hint.result.kind !== 'chain' || hintStale) return;
    const last = hint.result.chain[hint.result.chain.length - 1];
    const p = last.placements[0];
    const e = controller.dispatch(
      cmdApplyHint(controller.state, p.cell, p.digit, {
        technique: last.technique,
        stateHash: last.stateHash,
        engineVersion: ENGINE_VERSION,
        chainLength: hint.result.chain.length,
      }),
    );
    if (e) {
      playEffect(controller.state.status === 'completed' ? 'complete' : 'place');
      setSelected(p.cell);
      say(`Hint applied: ${cellLabel(p.cell)} set to ${p.digit}`);
      setHint({ status: 'idle' });
    }
  }, [controller, hint, hintStale]);

  const reveal = useCallback(() => {
    if (!controller || selected === null) return;
    if (controller.dispatch(cmdReveal(controller.state, selected))) {
      playEffect(controller.state.status === 'completed' ? 'complete' : 'place');
      say(`Revealed ${cellLabel(selected)}`);
      setHint({ status: 'idle' });
    }
  }, [controller, selected]);

  const askNew = (source: GameSource) => {
    setNewGameOpen(false);
    const s = controller?.state;
    const hasWork = !!s && s.status === 'active' && (s.undoStack.length > 0 || s.redoStack.length > 0);
    if (hasWork) setPendingSource(source);
    else {
      setHint({ status: 'idle' });
      setSelected(null);
      void startNew(source);
    }
  };

  const togglePause = useCallback(() => {
    if (!controller || !active || snapshot?.readOnly) return;
    if (controller.state.paused) controller.resume();
    else controller.pause();
  }, [controller, active, snapshot?.readOnly]);

  useGameKeys(
    phase === 'ready' && !!controller,
    {
      digit: enter,
      erase,
      toggleNotes: () => setNotesMode((n) => !n),
      undo,
      redo,
      hint: () => void requestHint(),
      toggleZen: () => setZen(!zen),
      togglePause,
      escape: () => {
        if (hint.status !== 'idle') {
          setHint({ status: 'idle' });
          return true;
        }
        if (zen) {
          setZen(false);
          return true;
        }
        return false;
      },
      move: (k) => selectCell(moveSelection(selected ?? 0, k) ?? selected ?? 0),
    },
    prefs.zenShortcut,
  );

  // ------------------------------------------------------------ render

  if (phase === 'choosing' && !controller) {
    return (
      <div className="mx-auto w-full max-w-[560px] space-y-4 px-4 py-8 sm:px-6 sm:py-12">
        <div>
          <h1 className="font-display text-[22px] font-medium tracking-[-0.01em] text-fg">New game</h1>
          <p className="text-[13px] text-fg-3">Choose a difficulty, or play the daily puzzle, a seed, or your own.</p>
        </div>
        {notice ? (
          <div role="status" className="border border-line bg-panel px-3 py-2 text-[13px] text-fg-2">
            {notice}
          </div>
        ) : null}
        {error ? <ErrorState title="Could not start a puzzle">{error}</ErrorState> : null}
        <section aria-label="Choose a puzzle" className="border border-line bg-panel p-4">
          <NewGameForm
            onStart={(source) => {
              setHint({ status: 'idle' });
              setSelected(null);
              void startNew(source);
            }}
            defaultTarget={prefs.lastTarget}
          />
        </section>
      </div>
    );
  }
  if (!state || !controller) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <LoadingState label={phase === 'generating' ? 'Generating a puzzle with a unique solution…' : 'Opening your last game…'} />
      </div>
    );
  }

  const paused = active && !!state.paused;
  const showTimer = prefs.showTimer && !(zen && prefs.zenHideTimer);
  const revealCell = selected !== null && state.givens[selected] === 0 && state.values[selected] === 0 ? selected : null;

  return (
    <div className={cx('mx-auto flex w-full max-w-[1180px] flex-col gap-5 p-3 sm:p-5 lg:flex-row lg:items-start lg:gap-8', zen && 'max-w-[640px] justify-center lg:flex-col lg:items-stretch')}>
      <div aria-live="polite" className="sr-only">
        {announce}
      </div>

      <div
        className="mx-auto flex w-full min-w-0 flex-col gap-3"
        // Fit the board, toolbar and pad in the viewport height on desktop.
        style={{ maxWidth: zen ? 'min(680px, max(300px, calc(100dvh - 200px)))' : 'min(600px, max(300px, calc(100dvh - 290px)))' }}
      >
        {snapshot?.readOnly ? (
          <div role="status" className="flex items-center justify-between gap-3 border border-warn/40 bg-warn-surface px-3 py-2 text-sm">
            <span className="text-fg-2">This game is open in another tab. It is shown read-only here.</span>
            <Button size="sm" onClick={() => void takeOver()}>
              Continue here
            </Button>
          </div>
        ) : null}
        {snapshot?.saveError ? (
          <div role="alert" className="border border-err/40 bg-err-surface px-3 py-2 text-sm text-err">
            Progress is not being saved ({snapshot.saveError}). Keep this tab open; export your data from Settings if the problem continues.
          </div>
        ) : null}

        <div className="flex items-end justify-between gap-3 px-0.5">
          <div className="min-w-0">
            {!zen ? (
              <div className="label-instrument">
                {ratingLabelText(controller.puzzle.rating)}
                {controller.attempt > 1 ? ` · attempt ${controller.attempt}` : ''}
                {state.assistance.hintsApplied || state.assistance.reveals ? ' · assisted' : ''}
              </div>
            ) : null}
          </div>
          {showTimer ? <Timer read={() => controller.elapsed()} running={active && !paused} className="font-display text-[28px] leading-none font-light text-fg" /> : null}
        </div>

        <Lamp>
          <div className="relative">
            <SudokuBoard
              values={state.values}
              givens={state.givens}
              notes={state.notes}
              autoCandidates={autoCandidates}
              selected={selected}
              onSelect={selectCell}
              peerHighlight={prefs.peerHighlight}
              matchHighlight={prefs.matchHighlight}
              conflicts={invalidCells.size ? new Set([...conflicts, ...invalidCells]) : conflicts}
              incorrect={incorrect}
              cellMarks={hintOverlay.marks}
              eliminations={hintOverlay.elims}
              placements={hintOverlay.places}
              concealed={paused}
              label={`Sudoku board, ${ratingLabelText(controller.puzzle.rating)}`}
            />
            {paused ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                <p className="text-sm text-fg-2">{state.paused === 'visibility' ? 'Paused while the tab was hidden.' : 'Paused.'} The timer is stopped.</p>
                <Button variant="primary" onClick={() => controller.resume()}>
                  <IconResume size={16} /> Resume
                </Button>
              </div>
            ) : null}
          </div>
        </Lamp>

        <div className="flex gap-1.5">
          <ToolButton label="Undo" shortcut="Control+Z" onClick={undo} disabled={!canEdit || !state.undoStack.length}>
            <IconUndo />
          </ToolButton>
          <ToolButton label="Redo" shortcut="Control+Shift+Z" onClick={redo} disabled={!canEdit || !state.redoStack.length}>
            <IconRedo />
          </ToolButton>
          <ToolButton label="Erase" shortcut="Backspace" onClick={erase} disabled={!canEdit || selected === null}>
            <IconErase />
          </ToolButton>
          <ToolButton label="Notes" shortcut="N" onClick={() => setNotesMode((n) => !n)} pressed={notesMode}>
            <IconNotes />
          </ToolButton>
          {!zen ? (
            <ToolButton label="Hint" shortcut="H" onClick={() => void requestHint()} disabled={!canEdit}>
              <IconHint />
            </ToolButton>
          ) : null}
        </div>
        <NumberPad counts={counts} showRemaining={prefs.showRemaining && !zen} notesMode={notesMode} onDigit={enter} disabled={!canEdit} />
      </div>

      {!zen ? (
        <aside className="flex w-full flex-col gap-4 lg:sticky lg:top-16 lg:w-[340px] lg:shrink-0" aria-label="Session inspector">
          {notice ? (
            <div role="status" className="border border-line bg-panel px-3 py-2 text-[13px] text-fg-2">
              {notice}{' '}
              <button type="button" className="text-fg-3 underline" onClick={() => setNotice(null)}>
                Dismiss
              </button>
            </div>
          ) : null}
          {error && phase === 'ready' ? <ErrorState title="Could not start the new puzzle">{error}</ErrorState> : null}

          {state.status === 'completed' ? (
            <CompletionPanel controller={controller} onNewGame={() => setNewGameOpen(true)} onRestart={() => void restart()} />
          ) : hint.status !== 'idle' ? (
            <HintPanel
              hint={hint}
              stale={hintStale}
              onStep={(i) => hint.status === 'done' && setHint({ ...hint, step: i })}
              onApply={applyHint}
              onReveal={reveal}
              onRetry={() => void requestHint()}
              onClose={() => setHint({ status: 'idle' })}
              revealCell={revealCell}
            />
          ) : null}

          <section className="border border-line bg-panel">
            <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <h2 className="label-instrument">Session</h2>
              <span className="text-[12px] text-fg-3">{state.status === 'active' ? (paused ? 'paused' : 'active') : state.status}</span>
            </header>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 px-4 py-3 text-[13px]">
              <dt className="text-fg-3">Puzzle</dt>
              <dd className="truncate font-mono text-fg-2">{controller.puzzle.id}</dd>
              <dt className="text-fg-3">Rating</dt>
              <dd className="text-fg-2">
                {ratingLabelText(controller.puzzle.rating)}
                {controller.puzzle.rating?.hardestTechnique ? (
                  <span className="text-fg-3"> · {TECHNIQUE_BY_ID[controller.puzzle.rating.hardestTechnique].name}</span>
                ) : null}
              </dd>
              <dt className="text-fg-3">Givens</dt>
              <dd className="font-mono text-fg-2">{controller.puzzle.clueCount}</dd>
              <dt className="text-fg-3">Source</dt>
              <dd className="text-fg-2">
                {controller.puzzle.origin}
                {controller.puzzle.generator ? <span className="font-mono text-fg-3"> · seed {controller.puzzle.generator.seed}</span> : null}
              </dd>
              <dt className="text-fg-3">Checking</dt>
              <dd className="text-fg-2">
                {state.settings.errorMode === 'none' ? 'off' : state.settings.errorMode}
                {state.settings.autoCandidates ? ' · auto candidates' : ''}
              </dd>
            </dl>
            <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
              <Button size="sm" variant="primary" onClick={() => setNewGameOpen(true)}>
                New game
              </Button>
              <Button size="sm" onClick={togglePause} disabled={!active || snapshot?.readOnly}>
                {paused ? <IconResume size={14} /> : <IconPause size={14} />} {paused ? 'Resume' : 'Pause'}
              </Button>
              <Button size="sm" onClick={() => setConfirmRestart(true)} disabled={snapshot?.readOnly}>
                <IconRestart size={14} /> Restart
              </Button>
              <Button size="sm" onClick={() => setZen(true)}>
                <IconZen size={14} /> Zen
              </Button>
            </div>
          </section>
        </aside>
      ) : null}

      <NewGameDialog open={newGameOpen} onClose={() => setNewGameOpen(false)} onStart={askNew} defaultTarget={prefs.lastTarget} />
      <ConfirmDialog
        open={pendingSource !== null}
        title="Replace the unfinished game?"
        confirmLabel="Start new game"
        onCancel={() => setPendingSource(null)}
        onConfirm={() => {
          const s = pendingSource;
          setPendingSource(null);
          setHint({ status: 'idle' });
          setSelected(null);
          if (s) void startNew(s);
        }}
      >
        The current game will be saved as abandoned. You can still review it later.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmRestart}
        title="Restart this puzzle?"
        confirmLabel="Restart"
        onCancel={() => setConfirmRestart(false)}
        onConfirm={() => {
          setConfirmRestart(false);
          setHint({ status: 'idle' });
          void restart();
        }}
      >
        A new attempt starts from the givens and is linked to this one. {state.status === 'active' ? 'This attempt will be saved as abandoned.' : ''} Repeat attempts are
        compared separately from first attempts.
      </ConfirmDialog>
    </div>
  );
}

/** True when the cell's row, column or box is now fully filled. */
function completesUnit(values: readonly number[], cell: number): boolean {
  const r = rowOf(cell);
  const c = colOf(cell);
  const b = boxOf(cell);
  let row = true;
  let col = true;
  let box = true;
  for (let i = 0; i < 81; i++) {
    if (values[i] !== 0) continue;
    if (rowOf(i) === r) row = false;
    if (colOf(i) === c) col = false;
    if (boxOf(i) === b) box = false;
  }
  return row || col || box;
}
