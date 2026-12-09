/**
 * Inspector for the selected cell: status, its three units, placed peers,
 * candidates in each layer, its contribution to U and the formula used.
 */
'use client';

import { describeCell, placedPeers } from '@/domain/candidates/information';
import { CELL_UNITS, cellLabel, maskDigits } from '@/domain/sudoku/core';
import type { InfoView } from './view';

const UNIT_NAME = { row: 'Row', col: 'Column', box: 'Box' } as const;

export function CellInspector({ view, cell }: { view: InfoView; cell: number }) {
  const c = view.measured.cells[cell];
  const U = view.measured.totals.U;
  const valid = view.validity.status === 'valid' || view.validity.status === 'solved';
  const peers = placedPeers(view.values, cell);
  const digits = (m: number) => (m ? maskDigits(m).join(' ') : 'none');
  return (
    <div className="space-y-3 text-[13px]" aria-live="polite">
      <p className="text-fg">{describeCell(c)}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        {c.value === 0 ? (
          <>
            <Row k="Legal candidates" v={digits(view.legal[cell])} />
            {view.basis !== view.legal ? <Row k="Solver state" v={digits(view.basis[cell])} /> : null}
            <Row k="Logical candidates" v={view.logical ? digits(view.logical.masks[cell]) : 'not available for this state'} />
            <Row k="Player notes" v={view.notes ? digits(view.notes[cell]) : 'not part of this source'} />
          </>
        ) : null}
        <Row k="k" v={c.k === null ? '—' : String(c.k)} />
        <Row k="h" v={c.h === null ? 'undefined (contradiction)' : `${c.h.toFixed(3)} bits`} />
        {c.status === 'open' ? (
          <Row k="Formula" v={`h = log₂ k = log₂ ${c.k} = ${c.h!.toFixed(3)} bits`} />
        ) : c.status === 'given' || c.status === 'placed' ? (
          <Row k="Formula" v="resolved cell: h = 0" />
        ) : null}
        {c.h !== null && valid && U > 0 ? <Row k="Share of U" v={`${((100 * c.h) / U).toFixed(1)}% of ${U.toFixed(2)} bits`} /> : null}
      </dl>
      <div>
        <h4 className="label-instrument mb-1">Units</h4>
        <table className="w-full text-[12px]">
          <thead className="text-fg-3">
            <tr>
              <th scope="col" className="text-left font-normal">Unit</th>
              <th scope="col" className="text-right font-normal">Unresolved</th>
              <th scope="col" className="text-right font-normal">Σk</th>
              <th scope="col" className="text-right font-normal">U (bits)</th>
            </tr>
          </thead>
          <tbody className="font-mono num-tabular">
            {CELL_UNITS[cell].map((uid) => {
              const u = view.measured.units[uid];
              return (
                <tr key={uid}>
                  <th scope="row" className="text-left font-sans font-normal text-fg-2">
                    {UNIT_NAME[u.unit.kind]} {u.unit.index + 1}
                  </th>
                  <td className="text-right">{u.unresolved}</td>
                  <td className="text-right">{u.sumK}</td>
                  <td className="text-right">{valid ? u.U.toFixed(2) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-fg-2">
        <span className="text-fg-3">Placed peers ({peers.length} of 20): </span>
        {peers.length ? peers.map((p) => `${cellLabel(p.cell)}=${p.value}`).join(', ') : 'none'}
      </p>
      <p className="text-[11px] leading-relaxed text-fg-3">
        h treats every local candidate as equally likely. Summed over cells it is a marginal proxy that ignores how cells constrain each other, so it is not the entropy of the solution and not a count of completions.
      </p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt className="text-fg-3">{k}</dt>
      <dd className="font-mono text-fg num-tabular">{v}</dd>
    </>
  );
}
