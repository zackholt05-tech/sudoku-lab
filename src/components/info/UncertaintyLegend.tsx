/**
 * Stepped legend for local uncertainty h = log2 k (fixed 0 – log2 9 bits),
 * with the two states that have no step: resolved cells and contradictions.
 */
import { H_BOUNDS, HATCH_CSS, STEPS, seqFill } from './scales';

export function UncertaintyLegend({ caption = 'Local uncertainty h = log₂ k (bits)' }: { caption?: string }) {
  return (
    <figure className="text-[11px] text-fg-3" aria-label={`${caption}: seven equal steps from 0 to 3.17 bits; resolved cells unfilled; contradictions hatched`}>
      <figcaption className="mb-1">{caption}</figcaption>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div>
          <div className="flex" aria-hidden>
            {Array.from({ length: STEPS }, (_, i) => (
              <span key={i} className="h-3 w-7 border-l-2 border-panel first:border-l-0" style={{ background: seqFill(i) }} />
            ))}
          </div>
          <div className="mt-0.5 flex justify-between font-mono num-tabular" aria-hidden>
            <span>0</span>
            <span>{H_BOUNDS[STEPS].toFixed(2)}</span>
          </div>
        </div>
        <span className="flex items-center gap-1.5" aria-hidden>
          <span className="h-3 w-4 rounded-[2px] border border-line bg-panel" /> resolved (0 bits)
        </span>
        <span className="flex items-center gap-1.5" aria-hidden>
          <span className="h-3 w-4 rounded-[2px]" style={{ background: HATCH_CSS }} /> no candidate (contradiction)
        </span>
      </div>
    </figure>
  );
}
