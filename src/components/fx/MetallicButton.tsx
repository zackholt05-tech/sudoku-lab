/**
 * Emphasized actions with a chrome rim (adapted from the beui metallic
 * button on 21st.dev): a slowly drifting polished-metal band shows through a
 * 2px border around a dark fill, and a highlight sweeps across on hover or
 * keyboard focus. Square, CSS-only (see `.metallic` in globals.css); reduced
 * motion stops the drift and the sweep. Use sparingly, one per view.
 */
'use client';

import Link from 'next/link';
import { type ButtonHTMLAttributes, type ComponentProps, type ReactNode, forwardRef } from 'react';
import { cx } from '@/components/ui/primitives';

type Size = 'sm' | 'md' | 'lg';

const SIZE: Record<Size, string> = {
  sm: 'h-9 px-4 text-[14px]',
  md: 'h-11 px-5 text-[15px]',
  lg: 'h-12 px-6 text-[16px]',
};

function Layers({ children }: { children: ReactNode }) {
  return (
    <>
      <span aria-hidden className="metallic-rim" />
      <span aria-hidden className="metallic-sheen" />
      <span aria-hidden className="metallic-fill" />
      <span className="relative z-10 inline-flex items-center justify-center gap-2">{children}</span>
    </>
  );
}

const base = 'metallic group relative isolate inline-flex items-center justify-center overflow-hidden font-medium select-none';

export const MetallicButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { size?: Size }>(function MetallicButton(
  { size = 'md', className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} className={cx(base, SIZE[size], 'disabled:opacity-45', className)} {...rest}>
      <Layers>{children}</Layers>
    </button>
  );
});

export function MetallicLink({ size = 'md', className, children, ...rest }: ComponentProps<typeof Link> & { size?: Size }) {
  return (
    <Link className={cx(base, SIZE[size], className)} {...rest}>
      <Layers>{children}</Layers>
    </Link>
  );
}
