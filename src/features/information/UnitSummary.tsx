/**
 * Per-unit candidate aggregates for rows, columns and boxes on one fixed
 * scale (0 – 9·log2 9 bits). Each family covers every cell exactly once;
 * the three families overlap, so they are never added together.
 */
"use client";

import { H_MAX } from "@/domain/candidates/information";
import { RegionBars } from "@/components/charts/RegionBars";
import { type InfoView, reportsU } from "./view";

const FAMILIES = [
  { kind: "row", title: "Rows", prefix: "R" },
  { kind: "col", title: "Columns", prefix: "C" },
  { kind: "box", title: "Boxes", prefix: "B" },
] as const;

export function UnitSummary({ view }: { view: InfoView }) {
  const max = 9 * H_MAX;
  const ok = reportsU(view.validity.status);
  return (
    <div className="space-y-3">
      {ok ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {FAMILIES.map((f) => (
            <RegionBars
              key={f.kind}
              title={`${f.title}: U (bits)`}
              max={max}
              format={(v) => v.toFixed(1)}
              bars={view.measured.units
                .filter((u) => u.unit.kind === f.kind)
                .map((u) => ({
                  label: `${f.prefix}${u.unit.index + 1}`,
                  value: u.U,
                  detail: `${u.unresolved} unresolved, Σk ${u.sumK}`,
                }))}
            />
          ))}
        </div>
      ) : (
        <p className="text-[13px] text-fg-2" data-testid="units-withheld">
          U per unit is not reported for this state
          {view.validity.reason ? `: ${view.validity.reason}` : "."} Unresolved
          cells and Σk are listed in the table.
        </p>
      )}
      <p className="text-[11px] text-fg-3">
        Each family covers every cell once, so each family’s totals equal the
        board’s ({ok ? `U ${view.measured.totals.U.toFixed(2)} bits, ` : ""}Σk{" "}
        {view.measured.totals.sumK}). Every cell belongs to one row, one column
        and one box, so adding all three families counts each cell three times.
      </p>
      <details className="text-[12px]">
        <summary className="cursor-pointer text-fg-2">
          Table of all 27 units
        </summary>
        <table className="mt-2 w-full text-[12px]">
          <thead className="text-fg-3">
            <tr>
              <th scope="col" className="text-left font-normal">
                Unit
              </th>
              <th scope="col" className="text-right font-normal">
                Unresolved
              </th>
              <th scope="col" className="text-right font-normal">
                Σk
              </th>
              <th scope="col" className="text-right font-normal">
                U (bits)
              </th>
              <th scope="col" className="text-right font-normal">
                Mean h
              </th>
            </tr>
          </thead>
          <tbody className="font-mono num-tabular">
            {view.measured.units.map((u) => (
              <tr key={u.unit.id} className="border-t border-line">
                <th
                  scope="row"
                  className="text-left font-sans font-normal text-fg-2"
                >
                  {FAMILIES.find((f) => f.kind === u.unit.kind)!.title.slice(
                    0,
                    -1,
                  )}{" "}
                  {u.unit.index + 1}
                </th>
                <td className="text-right">{u.unresolved}</td>
                <td className="text-right">{u.sumK}</td>
                <td className="text-right">{ok ? u.U.toFixed(2) : "—"}</td>
                <td className="text-right">
                  {ok && u.meanH !== null ? u.meanH.toFixed(2) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
