/**
 * Descriptive statistics used by every metric (`metrics-1`). Quantiles use
 * linear interpolation between order statistics (Hyndman–Fan type 7, the
 * common spreadsheet/R default); standard deviation is the sample SD (n − 1).
 */

export interface Describe {
  n: number;
  mean: number;
  median: number;
  q1: number;
  q3: number;
  iqr: number;
  p90: number;
  min: number;
  max: number;
  /** Sample standard deviation; null when n < 2. */
  sd: number | null;
  /** Coefficient of variation sd / mean; null when sd is null or mean ≤ 0. */
  cv: number | null;
}

/** Quantile p ∈ [0, 1] of an ascending array (type 7). */
export function quantile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return Number.NaN;
  const h = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

export function median(values: readonly number[]): number | null {
  return values.length ? quantile([...values].sort((a, b) => a - b), 0.5) : null;
}

export function describe(values: readonly number[]): Describe | null {
  const n = values.length;
  if (!n) return null;
  const s = [...values].sort((a, b) => a - b);
  const mean = s.reduce((a, b) => a + b, 0) / n;
  const sd = n >= 2 ? Math.sqrt(s.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)) : null;
  const q1 = quantile(s, 0.25);
  const q3 = quantile(s, 0.75);
  return {
    n,
    mean,
    median: quantile(s, 0.5),
    q1,
    q3,
    iqr: q3 - q1,
    p90: quantile(s, 0.9),
    min: s[0],
    max: s[n - 1],
    sd,
    cv: sd !== null && mean > 0 ? sd / mean : null,
  };
}
