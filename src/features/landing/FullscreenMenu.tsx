/**
 * The landing page's full-screen menu (adapted from the Hyperiux immersive
 * navigation on 21st.dev). A square toggle wipes a panel up over the page
 * with a clip-path; the module links then rise in one after another, and on
 * hover each title rolls to a second copy of itself. While open, focus stays
 * in the panel, Escape closes it, and page scrolling is locked; closing
 * returns focus to the toggle. Reduced motion replaces the wipe and the
 * staggered entrance with a short fade. The animation library loads on the
 * first hover, focus or press of the toggle, not with the page.
 */
'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MetallicLink } from '@/components/fx/MetallicButton';
import { prefersReducedMotion } from '@/components/fx/env';
import { Wordmark } from '@/components/shell/Wordmark';

export interface MenuEntry {
  id: string;
  title: string;
  href: string;
  lead: string;
  /** Shown instead of a link while the module is not available. */
  status?: string;
}

const CLIP_CLOSED_START = 'polygon(0% 100%, 100% 100%, 100% 100%, 0% 100%)';
const CLIP_OPEN = 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)';
const CLIP_CLOSED_END = 'polygon(0% 0%, 100% 0%, 100% 0%, 0% 0%)';
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Gsap = typeof import('gsap').gsap;
let gsapLoad: Promise<Gsap> | null = null;
const loadGsap = () => (gsapLoad ??= import('gsap').then((m) => m.gsap));

export function FullscreenMenu({ entries }: { entries: readonly MenuEntry[] }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLElement | null)[]>([]);
  const toggle = useRef<HTMLButtonElement>(null);
  const tween = useRef<{ kill: () => unknown } | null>(null);
  const busy = useRef(false);

  const show = useCallback(async () => {
    const el = panel.current;
    if (!el || busy.current) return;
    busy.current = true;
    setOpen(true);
    const gsap = await loadGsap();
    tween.current?.kill();
    const done = () => {
      busy.current = false;
    };
    gsap.set(inner.current, { opacity: 1, scale: 1 });
    if (prefersReducedMotion()) {
      gsap.set(el, { clipPath: CLIP_OPEN, autoAlpha: 0 });
      gsap.set(rows.current, { opacity: 1, y: 0 });
      tween.current = gsap.to(el, { autoAlpha: 1, duration: 0.2, ease: 'power2.out', onComplete: done });
      return;
    }
    gsap.set(el, { clipPath: CLIP_CLOSED_START, autoAlpha: 1 });
    gsap.set(rows.current, { opacity: 0, y: 28 });
    tween.current = gsap
      .timeline({ onComplete: done })
      .to(el, { clipPath: CLIP_OPEN, duration: 0.95, ease: 'power4.inOut' })
      .to(rows.current, { opacity: 1, y: 0, duration: 0.7, ease: 'power2.out', stagger: 0.06 }, '-=0.35');
  }, []);

  const hide = useCallback(async () => {
    const el = panel.current;
    if (!el) return;
    setOpen(false);
    busy.current = true;
    const gsap = await loadGsap();
    tween.current?.kill();
    const done = () => {
      busy.current = false;
      gsap.set(el, { clipPath: CLIP_CLOSED_END, autoAlpha: 0 });
    };
    if (prefersReducedMotion()) {
      tween.current = gsap.to(el, { autoAlpha: 0, duration: 0.2, ease: 'power2.out', onComplete: done });
      return;
    }
    tween.current = gsap
      .timeline({ onComplete: done })
      .to(inner.current, { scale: 0.96, opacity: 0.4, duration: 0.6, ease: 'power2.in' })
      .to(el, { clipPath: CLIP_CLOSED_END, duration: 0.85, ease: 'power4.inOut' }, '<');
  }, []);

  // The panel is created on first use, then opened once it exists.
  const onToggle = () => {
    if (open) void hide();
    else if (!mounted) setMounted(true);
    else void show();
  };
  useEffect(() => {
    if (mounted && !open && panel.current && !busy.current && panel.current.dataset.ready !== '1') {
      panel.current.dataset.ready = '1';
      void show();
    }
  }, [mounted, open, show]);

  // Scroll lock, focus trap, Escape, and focus back to the toggle on close.
  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    const trigger = toggle.current;
    if (!el) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const first = requestAnimationFrame(() => (el.querySelector<HTMLElement>('[data-menu-close]') ?? el).focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void hide();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.getClientRects().length > 0);
      if (!items.length) return;
      const a = items[0];
      const z = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === a || !el.contains(document.activeElement))) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && (document.activeElement === z || !el.contains(document.activeElement))) {
        e.preventDefault();
        a.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(first);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (trigger && document.contains(trigger)) trigger.focus();
    };
  }, [open, hide]);

  useEffect(() => () => void tween.current?.kill(), []);

  return (
    <>
      <button
        ref={toggle}
        type="button"
        onClick={onToggle}
        onPointerEnter={() => void loadGsap()}
        onFocus={() => void loadGsap()}
        aria-expanded={open}
        aria-controls="site-menu"
        className="inline-flex h-9 items-center gap-2.5 border border-line px-3 font-display text-[14px] font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
      >
        <span aria-hidden className="flex w-4 flex-col gap-[5px]">
          <span className="block h-px w-full bg-current" />
          <span className="block h-px w-full bg-current" />
        </span>
        Menu
      </button>
      {mounted
        ? createPortal(
            <div
              ref={panel}
              id="site-menu"
              role="dialog"
              aria-modal="true"
              aria-label="Site menu"
              tabIndex={-1}
              className="fixed inset-0 z-[60] overflow-y-auto bg-canvas text-fg outline-none"
              style={{ clipPath: CLIP_CLOSED_START, visibility: 'hidden' }}
            >
              <div ref={inner} className="flex min-h-dvh flex-col">
                <div className="border-b border-line">
                  <div className="mx-auto flex h-14 max-w-[1240px] items-center justify-between px-5 md:px-8">
                    <Link href="/" aria-label="Sudoku Lab home" onClick={() => void hide()}>
                      <Wordmark />
                    </Link>
                    <button
                      type="button"
                      data-menu-close
                      onClick={() => void hide()}
                      className="inline-flex h-9 items-center gap-2.5 border border-line-strong px-3 font-display text-[14px] font-medium text-fg transition-colors hover:bg-elevated"
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
                        <path d="M1 1l10 10M11 1L1 11" stroke="currentColor" strokeWidth="1.25" />
                      </svg>
                      Close
                    </button>
                  </div>
                </div>
                <nav aria-label="Menu" className="mx-auto w-full max-w-[1240px] flex-1 px-5 py-8 md:px-8 md:py-12">
                  <ol>
                    {entries.map((e, i) => (
                      <li
                        key={e.id}
                        ref={(n) => {
                          rows.current[i] = n;
                        }}
                        className="border-b border-line"
                      >
                        <MenuRow entry={e} n={i + 1} onNavigate={hide} />
                      </li>
                    ))}
                  </ol>
                </nav>
                <div className="border-t border-line">
                  <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-4 px-5 py-6 md:px-8">
                    <span className="text-[13px] text-fg-3">Local-only. No network required after the page loads.</span>
                    <MetallicLink href="/play/" size="sm" onClick={() => void hide()}>
                      Start playing →
                    </MetallicLink>
                  </div>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function MenuRow({ entry, n, onNavigate }: { entry: MenuEntry; n: number; onNavigate: () => void }) {
  const head = (
    <>
      <span className="w-10 shrink-0 font-mono text-[12px] text-fg-3 num-tabular">{String(n).padStart(2, '0')}</span>
      <span className="min-w-0 flex-1 font-display text-[clamp(34px,6vw,76px)] leading-[1.05] font-medium tracking-[-0.03em]">
        {entry.status ? entry.title : <RollingText text={entry.title} />}
        {entry.status ? <span className="mt-1 block font-display text-[13px] font-medium tracking-normal text-fg-2 md:hidden">{entry.status}</span> : null}
      </span>
      <span className="hidden max-w-[19rem] shrink-0 text-right text-[14px] leading-snug text-fg-3 md:block">
        {entry.status ? <span className="mb-1 block font-display font-medium text-fg-2">{entry.status}</span> : null}
        {entry.lead}
      </span>
    </>
  );
  if (entry.status) return <div className="flex items-center gap-4 py-4 text-fg-3 md:py-5">{head}</div>;
  return (
    <Link href={entry.href} onClick={onNavigate} className="group/row flex items-center gap-4 py-4 transition-colors hover:text-accent focus-visible:text-accent md:py-5">
      {head}
    </Link>
  );
}

/** Each letter slides up to reveal a copy below it, one after another. The shift is larger than the line box so no descender of the outgoing letter stays in view. */
function RollingText({ text }: { text: string }) {
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="relative inline-block overflow-hidden pb-[0.1em] align-bottom leading-[1.08]">
        {[...text].map((ch, i) => (
          <span
            key={i}
            className="relative inline-block whitespace-pre transition-transform duration-500 ease-[cubic-bezier(0.625,0.05,0,1)] group-hover/row:-translate-y-[1.4em] group-focus-visible/row:-translate-y-[1.4em] motion-reduce:transition-none motion-reduce:group-hover/row:translate-y-0"
            style={{ textShadow: '0 1.4em currentColor', transitionDelay: `${i * 0.015}s` }}
          >
            {ch}
          </span>
        ))}
      </span>
    </>
  );
}
