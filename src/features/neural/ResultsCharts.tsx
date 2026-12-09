/**
 * The published results as charts, each with a table twin: how every model
 * holds up across the four evaluation cohorts, how the two round-based
 * models improve round by round, and how well each model's confidence
 * matches its accuracy (reliability diagram). All values come from the
 * Python evaluation bundle; intervals are 95% bootstrap or Wilson.
 */
'use client';

import { scaleLinear } from 'd3-scale';
import { useState } from 'react';
import { ChartCard, ChartTooltip, type Column, DataTable, AxisBottom, AxisLeft, TipRow, useWidth } from '@/components/charts/frame';
import { SegmentedControl } from '@/components/ui/primitives';
import { COHORTS, COHORT_LABEL, type CohortId, MODEL_IDS, RESULTS, SHORT_NAME, type CohortResult, fmtInt, pct } from './data';
import { DotLegend, DotPlot, type DotSeries } from './DotPlot';

const COHORT_SERIES: DotSeries[] = [
  { id: 'test', label: COHORT_LABEL.test, color: 'var(--viz-cat-1)', shape: 'diamond' },
  { id: 'test-transformed', label: COHORT_LABEL['test-transformed'], color: 'var(--viz-cat-2)', shape: 'square' },
  { id: 'seed-shift', label: COHORT_LABEL['seed-shift'], color: 'var(--viz-cat-3)', shape: 'triangle' },
  { id: 'ood-search', label: COHORT_LABEL['ood-search'], color: 'var(--viz-cat-4)', shape: 'plus' },
];

type Metric = 'cells' | 'greedy' | 'exact';
const METRIC: Record<Metric, { label: string; pick: (c: CohortResult) => { value: number | null; lo: number | null; hi: number | null; note?: string } | undefined }> = {
  cells: { label: 'Empty cells right', pick: (c) => ({ ...c.cellAccuracyMasked, note: `${fmtInt(c.puzzles)} puzzles` }) },
  greedy: { label: 'Solved by greedy decoding', pick: (c) => (c.greedySolve ? { ...c.greedySolve, note: `${fmtInt(c.greedySolve.k)} of ${fmtInt(c.greedySolve.n)} puzzles` } : undefined) },
  exact: { label: 'Whole board right in one pass', pick: (c) => ({ ...c.exactMatchMasked, note: `${fmtInt(c.exactMatchMasked.k)} of ${fmtInt(c.exactMatchMasked.n)} puzzles` }) },
};

export function GeneralizationChart() {
  const [metric, setMetric] = useState<Metric>('cells');
  const m = METRIC[metric];
  const rows = MODEL_IDS.map((id) => ({
    id,
    label: RESULTS.models[id].title,
    short: SHORT_NAME[id],
    values: Object.fromEntries(COHORTS.map((c) => [c, m.pick(RESULTS.models[id].cohorts[c])])),
  }));
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'model', header: 'Model', cell: (r) => r.label },
    ...COHORTS.map((c) => ({
      key: c,
      header: COHORT_LABEL[c],
      numeric: true,
      cell: (r: (typeof rows)[number]) => {
        const v = r.values[c];
        return v && v.value !== null ? `${pct(v.value)} (${pct(v.lo)}–${pct(v.hi)})` : '—';
      },
    })),
  ];
  return (
    <ChartCard
      title="Across cohorts"
      meta={m.label.toLowerCase()}
      controls={
        <SegmentedControl
          size="sm"
          label="Measure"
          value={metric}
          onChange={setMetric}
          options={[
            { value: 'cells', label: 'Cells' },
            { value: 'greedy', label: 'Greedy solve' },
            { value: 'exact', label: 'One pass' },
          ]}
        />
      }
      table={<DataTable columns={columns} rows={rows} caption={`${m.label} by model and cohort, with 95% intervals`} rowKey={(r) => r.id} />}
      footnote={
        <>
          Masked output. Whiskers are 95% intervals (bootstrap over puzzles for cells, Wilson for counts). “Needs search” puzzles cannot be finished by the
          rating engine&rsquo;s logic and were never trained on. Greedy decoding places the most confident legal digit, runs the model again, and stops at a
          dead end.
        </>
      }
    >
      <DotLegend series={COHORT_SERIES} />
      <DotPlot rows={rows} series={COHORT_SERIES} domain={[0, 1]} format={(v) => pct(v, 0)} label={`${m.label} for five models on four cohorts`} rowHeight={64} labelWidth={208} />
    </ChartCard>
  );
}

const ROUND_MODELS = [
  { id: 'gnn-small', short: 'GNN', color: 'var(--viz-cat-5)', dash: '5 4', labelDy: 16 },
  { id: 'rrn-small', short: 'RRN', color: 'var(--viz-cat-1)', dash: undefined, labelDy: -2 },
];

export function RoundsChart() {
  const [cohort, setCohort] = useState<CohortId>('test');
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const series = ROUND_MODELS.map((s) => ({ ...s, title: RESULTS.models[s.id].title, values: RESULTS.models[s.id].cohorts[cohort].roundAccuracy ?? [] }));
  const rounds = Math.max(...series.map((s) => s.values.length));
  const m = { top: 14, right: 84, bottom: 38, left: 44 };
  const h = 320;
  const x = scaleLinear().domain([1, rounds]).range([0, Math.max(100, width - m.left - m.right)]);
  const y = scaleLinear().domain([0.4, 1]).range([h - m.top - m.bottom, 0]);
  const columns: Column<number>[] = [
    { key: 'round', header: 'Round', cell: (r) => String(r + 1), numeric: true },
    ...series.map((s) => ({ key: s.id, header: s.title, numeric: true, cell: (r: number) => pct(s.values[r]) })),
  ];
  return (
    <ChartCard
      title="Round by round"
      meta={`${COHORT_LABEL[cohort].toLowerCase()} · empty cells right`}
      controls={
        <SegmentedControl
          size="sm"
          label="Cohort"
          value={cohort}
          onChange={setCohort}
          options={[
            { value: 'test', label: COHORT_LABEL.test },
            { value: 'ood-search', label: COHORT_LABEL['ood-search'] },
          ]}
        />
      }
      table={<DataTable columns={columns} rows={Array.from({ length: rounds }, (_, r) => r)} caption="Masked cell accuracy after each message-passing round" rowKey={(r) => String(r)} />}
      footnote="The graph network (GNN, dashed) runs 4 rounds and the recurrent network (RRN) 8; each round, every cell exchanges messages with the 20 cells in its row, column and box. Over their first four rounds the two track each other closely; the recurrent network then keeps improving with the same weights."
    >
      <div ref={ref} className="relative w-full">
        {width ? (
          <svg
            width={width}
            height={h}
            role="img"
            aria-label={`Accuracy after each round for the graph and recurrent networks on the ${COHORT_LABEL[cohort]} cohort`}
            onMouseMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              const r = Math.round(x.invert(e.clientX - box.left - m.left));
              setHover(Math.min(rounds, Math.max(1, r)) - 1);
            }}
            onMouseLeave={() => setHover(null)}
          >
            <g transform={`translate(${m.left},${m.top})`}>
              <AxisLeft scale={y} width={x.range()[1]} tickValues={[0.4, 0.6, 0.8, 1]} format={(v) => pct(v, 0)} />
              <AxisBottom scale={x} height={y.range()[0]} tickValues={Array.from({ length: rounds }, (_, i) => i + 1)} label="round" />
              {hover !== null ? <line x1={x(hover + 1)} x2={x(hover + 1)} y1={0} y2={y.range()[0]} stroke="var(--viz-axis)" strokeDasharray="2 3" /> : null}
              {[...series].reverse().map((s) => {
                const pts = s.values.map((v, i) => [x(i + 1), y(v)] as const);
                const last = pts[pts.length - 1];
                return (
                  <g key={s.id}>
                    <path d={`M${pts.map((p) => p.join(',')).join('L')}`} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeDasharray={s.dash} />
                    {pts.map(([px, py], i) => (
                      <circle key={i} cx={px} cy={py} r={hover === i ? 4.5 : 3} fill={s.color} stroke="var(--panel)" strokeWidth={1.5} />
                    ))}
                    {last ? (
                      <text x={last[0] + 8} y={last[1] + s.labelDy} dy="0.32em" className="fill-fg-2 text-[11px]">
                        {s.short} {pct(s.values[s.values.length - 1], 0)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          </svg>
        ) : (
          <div style={{ height: h }} />
        )}
        {hover !== null && width ? (
          <ChartTooltip x={m.left + x(hover + 1)} y={m.top + 40} containerWidth={width}>
            <div className="mb-1 text-fg-2">Round {hover + 1}</div>
            {series.map((s) => (s.values[hover] !== undefined ? <TipRow key={s.id} value={pct(s.values[hover])} label={s.title} color={s.color} /> : null))}
          </ChartTooltip>
        ) : null}
      </div>
    </ChartCard>
  );
}

export function ReliabilityChart() {
  const [model, setModel] = useState<string>('rrn-small');
  const [mode, setMode] = useState<'masked' | 'raw'>('masked');
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const cal = RESULTS.models[model].calibration[mode];
  const bins = cal.table.filter((b) => b.count > 0 && b.accuracy !== null && b.confidence !== null);
  const total = bins.reduce((s, b) => s + b.count, 0);
  const size = Math.min(width, 360);
  const m = { top: 12, right: 12, bottom: 38, left: 44 };
  const inner = Math.max(120, size - m.left - m.right);
  const s = scaleLinear().domain([0, 1]).range([0, inner]);
  const yS = scaleLinear().domain([0, 1]).range([inner, 0]);
  const r = (count: number) => 2.5 + Math.sqrt(count / total) * 16;
  const columns: Column<(typeof bins)[number]>[] = [
    { key: 'bin', header: 'Confidence bin', cell: (b) => `${pct(b.lo, 0)}–${pct(b.hi, 0)}` },
    { key: 'count', header: 'Cells', cell: (b) => fmtInt(b.count), numeric: true },
    { key: 'conf', header: 'Mean confidence', cell: (b) => pct(b.confidence), numeric: true },
    { key: 'acc', header: 'Accuracy', cell: (b) => pct(b.accuracy), numeric: true },
  ];
  const hb = hover !== null ? bins[hover] : null;
  return (
    <ChartCard
      title="Confidence against accuracy"
      meta={`test · ECE ${(cal.ece * 100).toFixed(1)} points`}
      controls={
        <>
          <select aria-label="Model" value={model} onChange={(e) => setModel(e.target.value)} className="h-7 border border-line bg-panel px-1.5 text-[12px] text-fg-2">
            {MODEL_IDS.map((id) => (
              <option key={id} value={id}>
                {RESULTS.models[id].title}
              </option>
            ))}
          </select>
          <SegmentedControl size="sm" label="Output" value={mode} onChange={setMode} options={[{ value: 'masked', label: 'Masked' }, { value: 'raw', label: 'Raw' }]} />
        </>
      }
      table={<DataTable columns={columns} rows={bins} caption={`Reliability of ${RESULTS.models[model].title}, ${mode} output, test cohort`} rowKey={(b) => String(b.lo)} />}
      footnote="Each empty cell's top probability, binned; dots sit on the diagonal when a model is right as often as it is confident, and below it when overconfident. Dot area is the share of cells in the bin. ECE is the weighted mean gap."
    >
      <div ref={ref} className="relative flex w-full justify-center">
        {width ? (
          <svg width={size} height={inner + m.top + m.bottom} role="img" aria-label={`Reliability diagram for ${RESULTS.models[model].title}, ${mode} output; expected calibration error ${(cal.ece * 100).toFixed(1)} points`}>
            <g transform={`translate(${m.left},${m.top})`}>
              <AxisLeft scale={yS} width={inner} tickValues={[0, 0.5, 1]} format={(v) => pct(v, 0)} />
              <AxisBottom scale={s} height={inner} tickValues={[0, 0.5, 1]} format={(v) => pct(v, 0)} label="confidence" />
              <line x1={0} y1={inner} x2={inner} y2={0} stroke="var(--viz-axis)" strokeDasharray="3 4" />
              <path d={`M${bins.map((b) => `${s(b.confidence!)},${yS(b.accuracy!)}`).join('L')}`} fill="none" stroke="var(--accent)" strokeWidth={1.5} opacity={0.6} />
              {bins.map((b, i) => (
                <circle
                  key={b.lo}
                  cx={s(b.confidence!)}
                  cy={yS(b.accuracy!)}
                  r={r(b.count)}
                  fill="var(--accent)"
                  fillOpacity={hover === i ? 0.85 : 0.5}
                  stroke="var(--panel)"
                  strokeWidth={1.5}
                  tabIndex={0}
                  aria-label={`Confidence ${pct(b.confidence)}, accuracy ${pct(b.accuracy)}, ${fmtInt(b.count)} cells`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="outline-none"
                />
              ))}
            </g>
          </svg>
        ) : (
          <div style={{ height: 320 }} />
        )}
        {hb ? (
          <ChartTooltip x={(width - size) / 2 + m.left + s(hb.confidence!)} y={m.top + yS(hb.accuracy!)} containerWidth={width}>
            <TipRow value={pct(hb.accuracy)} label="accuracy" />
            <TipRow value={pct(hb.confidence)} label="mean confidence" />
            <div className="mt-1 text-fg-3">{fmtInt(hb.count)} cells</div>
          </ChartTooltip>
        ) : null}
      </div>
    </ChartCard>
  );
}
