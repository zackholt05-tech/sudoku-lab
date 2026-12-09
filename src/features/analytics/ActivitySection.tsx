/**
 * Activity over the last year: one square per day, shaded by how many
 * sessions started that day (adapted from the 21st.dev streak field). Point
 * at or focus a day and a ripple spreads out from it through the field. The
 * original's streak counters are left out on purpose: the lab does not keep
 * score, so this shows when you played, not whether you kept a run going.
 * Days are UTC calendar days, matching the date filter.
 */
'use client';

import { type CSSProperties, type KeyboardEvent, useMemo, useRef, useState } from 'react';
import type { HistoryEntry } from '@/domain/metrics/aggregate';
import { useReducedMotion } from '@/components/fx/env';
import { ChartCard, DataTable } from '@/components/charts/frame';

const DAY = 86_400_000;
const WEEKS = 53;
const PITCH = 14; // cell 11px + gap 3px
const ROW_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', ''];
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });

/** Sessions started per UTC day for the `days` days ending on `end` (oldest first). */
export function dailyCounts(entries: readonly HistoryEntry[], end: Date, days: number): number[] {
  const endDay = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  const first = endDay - (days - 1) * DAY;
  const out = new Array<number>(days).fill(0);
  for (const { record } of entries) {
    const t = Date.parse(record.createdAt.slice(0, 10) + 'T00:00:00Z');
    const i = Math.round((t - first) / DAY);
    if (i >= 0 && i < days) out[i]++;
  }
  return out;
}

export function ActivitySection({ entries, today = new Date() }: { entries: readonly HistoryEntry[]; today?: Date }) {
  const reduced = useReducedMotion();
  const end = useMemo(() => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())), [today]);
  // Whole weeks back to a Monday, ending today.
  const lead = (end.getUTCDay() + 6) % 7;
  const n = (WEEKS - 1) * 7 + lead + 1;
  const values = useMemo(() => dailyCounts(entries, end, n), [entries, end, n]);
  const first = new Date(end.getTime() - (n - 1) * DAY);
  const date = (i: number) => new Date(first.getTime() + i * DAY);
  const cols = Math.ceil(n / 7);
  const top = Math.max(1, ...values);
  const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / top) * 4)));
  const at = (i: number) => ({ c: Math.floor(i / 7), r: i % 7 });

  const total = values.reduce((a, b) => a + b, 0);
  const active = values.filter((v) => v > 0).length;
  const busiest = values.indexOf(Math.max(...values));

  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  const [focus, setFocus] = useState(n - 1);
  const [tip, setTip] = useState<number | null>(null);
  const [wave, setWave] = useState<{ c: number; r: number; k: number } | null>(null);
  const lastWave = useRef(0);

  const show = (i: number) => {
    setTip(i);
    if (reduced) return;
    const now = performance.now();
    if (now - lastWave.current < 220) return;
    lastWave.current = now;
    const { c, r } = at(i);
    setWave((w) => ({ c, r, k: (w?.k ?? 0) + 1 }));
  };

  const onKey = (e: KeyboardEvent, i: number) => {
    const to = { ArrowRight: i + 7, ArrowLeft: i - 7, ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const j = Math.max(0, Math.min(n - 1, to));
    setFocus(j);
    cells.current[j]?.focus();
  };

  const months: { c: number; t: string }[] = [];
  for (let i = 0; i < n; i++) if (date(i).getUTCDate() === 1) months.push({ c: at(i).c, t: fmt(date(i), { month: 'short' }) });

  const label = (i: number) => `${fmt(date(i), { weekday: 'long', day: 'numeric', month: 'long' })}: ${values[i] ? `${values[i]} session${values[i] === 1 ? '' : 's'}` : 'no sessions'}`;
  const t = tip === null ? null : at(tip);

  return (
    <ChartCard
      title="Activity"
      meta={`Last ${WEEKS} weeks`}
      footnote="One square per UTC day, shaded by the number of sessions started that day; the strongest shade marks your busiest day in the period."
      table={
        <DataTable
          caption="Sessions per active day"
          rowKey={(r) => String(r.i)}
          rows={values.flatMap((v, i) => (v ? [{ i, v }] : []))}
          columns={[
            { key: 'day', header: 'Day', cell: (r) => fmt(date(r.i), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) },
            { key: 'n', header: 'Sessions', numeric: true, cell: (r) => r.v },
          ]}
        />
      }
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="shrink-0 lg:w-48">
          <p className="font-display text-[34px] leading-none font-light text-fg num-tabular">{total.toLocaleString('en-US')}</p>
          <p className="mt-2 font-display text-[14px] font-medium text-fg-2">sessions in the last {WEEKS} weeks</p>
          <p className="mt-1 text-[13px] text-fg-3">
            {active} active {active === 1 ? 'day' : 'days'}
            {total ? `; most on ${fmt(date(busiest), { day: 'numeric', month: 'short' })} (${values[busiest]})` : ''}
          </p>
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto pb-1">
          <div className="relative inline-grid grid-cols-[28px_auto] grid-rows-[16px_auto] pt-1">
            <span aria-hidden />
            <div aria-hidden className="relative h-4" style={{ width: cols * PITCH }}>
              {months.map((m) => (
                <span key={m.c} className="absolute top-0 text-[11px] text-fg-3" style={{ left: m.c * PITCH }}>
                  {m.t}
                </span>
              ))}
            </div>
            <div aria-hidden className="grid grid-rows-7 gap-[3px] pr-1.5 text-[10px] leading-[11px] text-fg-3">
              {ROW_LABELS.map((d, i) => (
                <span key={i}>{d}</span>
              ))}
            </div>
            <div
              role="grid"
              aria-label="Sessions per day, one square per day"
              className="activity-field relative grid gap-[3px]"
              data-wave={wave ? (wave.k % 2 ? 'a' : 'b') : undefined}
              style={{ gridTemplateColumns: `repeat(${cols}, 11px)`, gridTemplateRows: 'repeat(7, 11px)' }}
              onPointerLeave={() => setTip(null)}
            >
              {Array.from({ length: 7 }, (_, r) => (
                <div key={r} role="row" className="contents">
                  {Array.from({ length: cols }, (_, c) => {
                    const i = c * 7 + r;
                    if (i >= n) return <span key={c} role="gridcell" style={{ gridColumn: c + 1, gridRow: r + 1 }} />;
                    const d = wave ? Math.max(Math.abs(c - wave.c), Math.abs(r - wave.r)) : 0;
                    return (
                      <span key={c} role="gridcell" style={{ gridColumn: c + 1, gridRow: r + 1 }}>
                        <button
                          ref={(el) => {
                            cells.current[i] = el;
                          }}
                          type="button"
                          tabIndex={i === focus ? 0 : -1}
                          className="activity-cell block size-[11px]"
                          data-l={level(values[i])}
                          style={{ '--d': d, '--f': Math.max(0, 1 - d / 14) } as CSSProperties}
                          aria-label={label(i)}
                          onPointerEnter={() => show(i)}
                          onFocus={() => {
                            setFocus(i);
                            show(i);
                          }}
                          onBlur={() => setTip(null)}
                          onKeyDown={(e) => onKey(e, i)}
                        />
                      </span>
                    );
                  })}
                </div>
              ))}
              {t && tip !== null ? (
                <p
                  aria-hidden
                  className="pointer-events-none absolute z-10 border border-line-strong bg-elevated px-2 py-1 text-[12px] whitespace-nowrap text-fg"
                  style={{
                    top: t.r * PITCH - 30,
                    left: Math.min(Math.max(0, t.c * PITCH - 60), cols * PITCH - 150),
                  }}
                >
                  <span className="font-medium">{values[tip] ? `${values[tip]} session${values[tip] === 1 ? '' : 's'}` : 'No sessions'}</span>{' '}
                  <span className="text-fg-3">{fmt(date(tip), { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                </p>
              ) : null}
            </div>
          </div>
          <p aria-hidden className="mt-3 flex items-center gap-1.5 text-[11px] text-fg-3">
            Fewer
            {[0, 1, 2, 3, 4].map((l) => (
              <span key={l} className="activity-cell inline-block size-[11px]" data-l={l} />
            ))}
            More
          </p>
        </div>
      </div>
    </ChartCard>
  );
}
