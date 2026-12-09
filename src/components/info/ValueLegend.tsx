/**
 * Legend listing each value of a small discrete scale with its fill
 * (candidate count 1–9, reduction 0–8), for the Information board layers.
 */
import { seqFill } from './scales';

export function ValueLegend({ caption, items }: { caption: string; items: { label: string; step: number }[] }) {
  return (
    <figure className="text-[11px] text-fg-3" aria-label={`${caption}: ${items.map((i) => i.label).join(', ')}, light to strong fill; resolved cells unfilled`}>
      <figcaption className="mb-1">{caption}</figcaption>
      <div className="flex flex-wrap" aria-hidden>
        {items.map((i) => (
          <span key={i.label} className="flex w-7 flex-col items-center border-l-2 border-panel first:border-l-0">
            <span className="h-3 w-full" style={{ background: seqFill(i.step) }} />
            <span className="mt-0.5 font-mono num-tabular">{i.label}</span>
          </span>
        ))}
      </div>
    </figure>
  );
}
