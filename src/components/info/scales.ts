/**
 * Fixed scales for candidate information displays. Domains never adapt to
 * the data, so a color means the same amount in every state and theme:
 * uncertainty h over [0, log2 9] bits, candidate count k over 1–9, and
 * proof reductions over 0–8 candidates.
 */

import { type CellInfo, H_MAX } from '@/domain/candidates/information';

export const STEPS = 7;
const clampStep = (s: number) => Math.max(0, Math.min(STEPS - 1, s));

/** Step for an uncertainty in bits (equal-width bins over [0, log2 9]). */
export const hStep = (h: number) => clampStep(Math.floor((h / H_MAX) * STEPS));
/** Step for a candidate count 1–9. */
export const kStep = (k: number) => clampStep(Math.round(((k - 1) * (STEPS - 1)) / 8));
/** Step for a reduction 0–8 candidates. */
export const rStep = (r: number) => clampStep(Math.round((r * (STEPS - 1)) / 8));

export const seqFill = (step: number) => `var(--viz-seq-${step})`;
export const seqInk = (step: number) => `var(--viz-seq-ink-${step})`;

/** Lower bound (bits) of each uncertainty step, for legends. */
export const H_BOUNDS = Array.from({ length: STEPS + 1 }, (_, i) => (i * H_MAX) / STEPS);

/** Hatch used for contradictory cells (no defined uncertainty). */
export const HATCH_CSS = 'repeating-linear-gradient(45deg, var(--viz-mask) 0 4px, var(--err) 4px 5px)';

/** Uncertainty tint for an information cell (null for resolved cells). */
export function uncertaintyTint(c: CellInfo): { fill: string; ink: string; label: string } | null {
  if (c.status === 'open') {
    const s = hStep(c.h!);
    return { fill: seqFill(s), ink: seqInk(s), label: `${c.k} legal candidate${c.k === 1 ? '' : 's'}, ${c.h!.toFixed(2)} bits` };
  }
  if (c.status === 'dead') return { fill: HATCH_CSS, ink: 'var(--fg)', label: 'no legal candidate (contradiction)' };
  return null;
}
