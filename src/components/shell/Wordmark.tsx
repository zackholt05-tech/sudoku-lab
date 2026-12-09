/** Original Sudoku Lab wordmark: a 3×3 register with its centre cell set. */
export function LabMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden>
      <rect x="1" y="1" width="20" height="20" rx="2" fill="none" stroke="var(--fg-2)" strokeWidth="1.4" />
      <path d="M7.67 1v20M14.33 1v20M1 7.67h20M1 14.33h20" stroke="var(--line-strong)" strokeWidth="1" />
      <rect x="8.4" y="8.4" width="5.2" height="5.2" fill="var(--accent)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LabMark />
      <span className="font-display text-[17px] font-medium tracking-[0.01em] text-fg">
        Sudoku<span className="text-fg-3"> </span>Lab
      </span>
    </span>
  );
}
