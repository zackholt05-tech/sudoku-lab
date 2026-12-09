/**
 * Experiment tab: up to four algorithm configurations run on the chosen
 * board with full tracing, one after another in the laboratory worker.
 * Stop ends the current run early and keeps its trace (later runs are
 * skipped); Cancel discards the experiment. Finished runs open in playback
 * and the side-by-side comparison.
 */
'use client';

import { useRef, useState } from 'react';
import { ALGORITHM_BY_ID } from '@/domain/solvers/registry';
import { encodeBoard } from '@/domain/sudoku/core';
import { isCancelled } from '@/workers/client';
import type { SolveResponse } from '@/workers/lab-handlers';
import { lab } from '@/workers/lab-client';
import { Button, Panel } from '@/components/ui/primitives';
import { BudgetEditor, LANE_COLOR, LaneList } from './ConfigEditor';
import { Comparison } from './Comparison';
import { STATUS_TEXT, statusDetail } from './describe';
import { type Budgets, type LaneConfig, budgetProblem, laneLabel, laneProblem, toSolverConfig } from './experiment';
import { type LaneResult, Playback } from './Playback';

type LaneState = { status: 'queued' } | { status: 'running'; label: string } | { status: 'done'; res: SolveResponse } | { status: 'skipped' } | { status: 'failed'; message: string };

interface Experiment {
  id: number;
  lanes: LaneConfig[];
  start: number[];
  states: LaneState[];
}

export function ExperimentTab({
  start,
  playerEntries,
  lanes,
  setLanes,
  budgets,
  setBudgets,
}: {
  /** Board the runs start from (givens, or a session state). */
  start: readonly number[];
  playerEntries: ReadonlySet<number>;
  lanes: LaneConfig[];
  setLanes: (l: LaneConfig[]) => void;
  budgets: Budgets;
  setBudgets: (b: Budgets) => void;
}) {
  const [exp, setExp] = useState<Experiment | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const ctl = useRef<{ cancel: AbortController; stop: AbortController } | null>(null);

  const problem = lanes.map(laneProblem).find(Boolean) ?? budgetProblem(budgets);

  async function run() {
    const cancel = new AbortController();
    const stop = new AbortController();
    ctl.current = { cancel, stop };
    const id = Date.now();
    const runLanes = lanes.slice();
    const board = start.slice();
    const b = budgets;
    setNotice(null);
    setExp({ id, lanes: runLanes, start: board, states: runLanes.map(() => ({ status: 'queued' })) });
    setBusy(true);
    const update = (i: number, s: LaneState) => setExp((e) => (e && e.id === id ? { ...e, states: e.states.map((x, j) => (j === i ? s : x)) } : e));
    try {
      for (let i = 0; i < runLanes.length; i++) {
        if (stop.signal.aborted) {
          update(i, { status: 'skipped' });
          continue;
        }
        update(i, { status: 'running', label: 'Starting…' });
        try {
          const res = await lab().request(
            'solve',
            { givens: encodeBoard(board), config: toSolverConfig(runLanes[i], b, true), trace: true, treeNodes: 1500 },
            { signal: cancel.signal, stopSignal: stop.signal, onProgress: (p) => update(i, { status: 'running', label: p.label ?? '' }) },
          );
          update(i, { status: 'done', res });
        } catch (err) {
          if (isCancelled(err)) {
            setExp((e) => (e && e.id === id ? null : e));
            setNotice('Cancelled. Nothing from this experiment was kept.');
            return;
          }
          update(i, { status: 'failed', message: err instanceof Error ? err.message : String(err) });
        }
      }
    } finally {
      ctl.current = null;
      setBusy(false);
    }
  }

  const done: LaneResult[] =
    exp?.states.flatMap((s, i) => (s.status === 'done' ? [{ lane: exp.lanes[i], family: ALGORITHM_BY_ID[exp.lanes[i].algorithmId].family, res: s.res }] : [])) ?? [];
  const traced = done.filter((r) => r.res.trace);

  return (
    <div className="space-y-4">
      <Panel title="Configurations">
        <div className="space-y-3">
          <LaneList lanes={lanes} setLanes={setLanes} disabled={busy} />
          <BudgetEditor budgets={budgets} onChange={setBudgets} traced disabled={busy} />
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            {busy ? (
              <>
                <Button size="sm" onClick={() => ctl.current?.stop.abort()}>
                  Stop (keep the trace so far)
                </Button>
                <Button size="sm" variant="danger" onClick={() => ctl.current?.cancel.abort()}>
                  Cancel
                </Button>
              </>
            ) : (
              <Button size="sm" variant="primary" disabled={problem !== null} onClick={() => void run()}>
                Run {lanes.length === 1 ? 'experiment' : `${lanes.length} runs`}
              </Button>
            )}
            {problem && !busy ? <span className="text-[12px] text-err">{problem}</span> : null}
            {notice ? (
              <span role="status" className="text-[12px] text-fg-2">
                {notice}
              </span>
            ) : null}
          </div>
          {exp ? (
            <ol aria-label="Run status" className="space-y-1">
              {exp.states.map((s, i) => (
                <li key={exp.lanes[i].key} className="flex flex-wrap items-center gap-2 text-[12px]">
                  <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ background: LANE_COLOR[i] }} />
                  <span className="text-fg-2">
                    Run {i + 1} · {laneLabel(exp.lanes[i])}:
                  </span>
                  <span role={s.status === 'running' ? 'status' : undefined} className={s.status === 'failed' ? 'text-err' : 'text-fg-3'}>
                    {s.status === 'queued'
                      ? 'waiting'
                      : s.status === 'running'
                        ? `running · ${s.label}`
                        : s.status === 'done'
                          ? s.res.result.status === 'solved'
                            ? 'solved'
                            : `${STATUS_TEXT[s.res.result.status].toLowerCase()}: ${statusDetail(s.res.result)}`
                          : s.status === 'skipped'
                            ? 'not run (stopped)'
                            : `failed: ${s.message}`}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      </Panel>

      {exp && !busy && traced.length ? <Playback key={exp.id} runs={traced} start={exp.start} playerEntries={playerEntries} /> : null}
      {exp && !busy && done.length ? (
        <Panel title="Comparison">
          <Comparison runs={done} />
        </Panel>
      ) : null}
    </div>
  );
}
