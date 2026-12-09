/**
 * Small shared UI primitives: Button, IconButton, SegmentedControl, Switch,
 * Kbd, Metric and the empty/loading/error states. Styling follows the
 * instrument aesthetic: flat surfaces, thin borders, 4–8px radii.
 */
'use client';

import { type ButtonHTMLAttributes, type ReactNode, forwardRef, useId } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink border-accent hover:brightness-110',
  secondary: 'bg-panel text-fg border-line hover:border-line-strong',
  ghost: 'bg-transparent text-fg-2 border-transparent hover:text-fg hover:bg-elevated',
  danger: 'bg-err-surface text-err border-err/40 hover:border-err',
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }>(
  function Button({ variant = 'secondary', size = 'md', className, type = 'button', ...rest }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        className={cx(
          'inline-flex items-center justify-center gap-2 rounded-md border font-medium transition-colors disabled:opacity-45',
          size === 'sm' ? 'h-8 px-2.5 text-[13px]' : 'h-10 px-3.5 text-sm',
          VARIANT[variant],
          className,
        )}
        {...rest}
      />
    );
  },
);

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; pressed?: boolean }>(
  function IconButton({ label, pressed, className, type = 'button', children, ...rest }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={label}
        aria-pressed={pressed}
        className={cx(
          'inline-flex h-10 min-w-10 items-center justify-center rounded-md border border-transparent text-fg-2 transition-colors hover:bg-elevated hover:text-fg disabled:opacity-40',
          pressed && 'border-accent/50 bg-accent-surface text-accent',
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    );
  },
);

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'md',
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: ReactNode; disabled?: boolean }[];
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-line bg-panel p-0.5">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              'rounded-[4px] px-3 transition-colors disabled:opacity-40',
              size === 'sm' ? 'h-7 text-[13px]' : 'h-9 text-sm',
              active ? 'bg-elevated text-fg shadow-[inset_0_0_0_1px_var(--line-strong)]' : 'text-fg-2 hover:text-fg',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  description?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-sm text-fg">{label}</span>
        {description ? <span className="mt-0.5 block text-[13px] text-fg-3">{description}</span> : null}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'relative mt-0.5 h-6 w-10 shrink-0 rounded-full border transition-colors disabled:opacity-40',
          checked ? 'border-accent bg-accent' : 'border-line-strong bg-elevated',
        )}
      >
        <span
          className={cx(
            'absolute top-[3px] h-4 w-4 rounded-full transition-transform',
            checked ? 'translate-x-[19px] bg-accent-ink' : 'translate-x-[3px] bg-fg-2',
          )}
        />
      </button>
    </div>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => (
  <kbd className="inline-flex min-w-[1.6em] items-center justify-center rounded-sm border border-line bg-elevated px-1 font-mono text-[11px] text-fg-2">
    {children}
  </kbd>
);

/** Numeric readout: instrument label above a Geom display value. */
export function Metric({ label, value, unit, hint }: { label: string; value: ReactNode; unit?: string; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="label-instrument">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className="font-display text-[26px] leading-none font-light text-fg num-tabular">{value}</span>
        {unit ? <span className="font-mono text-xs text-fg-3">{unit}</span> : null}
      </div>
      {hint ? <div className="mt-1 text-xs text-fg-3">{hint}</div> : null}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-line p-6">
      <div className="text-sm font-medium text-fg">{title}</div>
      {children ? <div className="max-w-prose text-sm text-fg-3">{children}</div> : null}
      {action}
    </div>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <div role="status" className="flex items-center gap-3 text-sm text-fg-3">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div role="alert" className="rounded-lg border border-err/40 bg-err-surface p-4">
      <div className="text-sm font-medium text-err">{title}</div>
      {children ? <div className="mt-1 text-sm text-fg-2">{children}</div> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** Panel with an instrument-style header; a titled panel is a named region. */
export function Panel({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section aria-labelledby={title ? id : undefined} className={cx('rounded-lg border border-line bg-panel', className)}>
      {title || actions ? (
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <h2 id={id} className="label-instrument">
            {title}
          </h2>
          {actions}
        </header>
      ) : null}
      <div className="p-4">{children}</div>
    </section>
  );
}
