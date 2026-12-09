/**
 * Desktop module navigation in the top bar (adapted from the 21st.dev
 * animated menu bar): square icon buttons whose labels slide open on hover
 * or keyboard focus and stay open for the current page. The labels are
 * always in the accessible name; only their width animates. About follows
 * the six modules, past a divider.
 */
'use client';

import Link from 'next/link';
import { cx } from '@/components/ui/primitives';
import { ABOUT, MODULES } from './modules';

/** `current` is a module id, or 'about' on the About page. */
export function MenuBar({ current }: { current: string | null }) {
  return (
    <nav aria-label="Modules" className="hidden items-center gap-1 md:flex">
      {MODULES.map((m) => (
        <MenuItem key={m.id} href={m.href} label={m.label} Icon={m.Icon} active={current === m.id} />
      ))}
      <span aria-hidden className="mx-1 h-5 w-px bg-line" />
      <MenuItem href={ABOUT.href} label={ABOUT.label} Icon={ABOUT.Icon} active={current === 'about'} />
    </nav>
  );
}

function MenuItem({ href, label, Icon, active }: { href: string; label: string; Icon: (typeof MODULES)[number]['Icon']; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'menu-item relative flex h-9 items-center border px-2 font-display text-[13px] font-medium transition-colors',
        active ? 'border-line-strong bg-elevated text-fg' : 'border-transparent text-fg-3 hover:bg-elevated/70 hover:text-fg',
      )}
    >
      {active ? <span aria-hidden className="metal-brushed absolute inset-x-2 -bottom-px h-[2px]" /> : null}
      <Icon size={18} />
      <span className="menu-label">
        <span>{label}</span>
      </span>
    </Link>
  );
}
