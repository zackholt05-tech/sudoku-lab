/**
 * Application frame: top bar, module navigation (a menu bar in the top bar
 * on desktop, a bottom bar on mobile), status strip, and the global
 * settings/help dialogs. Zen mode collapses everything except the work area
 * and an exit control.
 */
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { IconHelp, IconMoon, IconSettings, IconSun, IconZen } from '@/components/ui/icons';
import { IconButton, cx } from '@/components/ui/primitives';
import { resolveTheme, useApp } from '@/state/app-store';
import { ABOUT, MODULES, isAboutPath, isLandingPath, moduleForPath } from './modules';
import { Wordmark } from './Wordmark';
import { MenuBar } from './MenuBar';
import { SettingsDialog } from './SettingsDialog';
import { HelpDialog } from './HelpDialog';
import { StatusStrip } from './StatusStrip';
import { AudioSync } from '@/features/audio/AudioSync';

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '/';
  const current = moduleForPath(pathname);
  const onAbout = isAboutPath(pathname);
  const title = current?.title ?? (onAbout ? ABOUT.title : null);
  const { prefs, loadPrefs, setPrefs, zen, setZen, openDialog, initStorage, storage, dismissMigrationNotes } = useApp();

  useEffect(() => {
    loadPrefs();
    void initStorage();
  }, [loadPrefs, initStorage]);

  // Zen belongs to Play; leaving Play exits it.
  useEffect(() => {
    if (zen && current?.id !== 'play') setZen(false);
  }, [zen, current, setZen]);

  const dark = resolveTheme(prefs.theme) === 'dark';

  if (isLandingPath(pathname))
    return (
      <>
        <a href="#main" className="sr-only-focusable fixed top-2 left-2 z-50 border border-line-strong bg-panel px-3 py-2 text-fg">
          Skip to content
        </a>
        {children}
      </>
    );

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only-focusable fixed top-2 left-2 z-50 border border-line-strong bg-panel px-3 py-2 text-fg">
        Skip to content
      </a>
      {!zen ? (
        <header className="sticky top-0 z-30 flex h-12 items-center gap-4 border-b border-line bg-canvas/95 px-3 backdrop-blur-sm md:px-4">
          <Link href="/" aria-label="Sudoku Lab home">
            <Wordmark />
          </Link>
          {title ? (
            <>
              <span className="hidden h-4 w-px bg-line sm:block md:hidden" aria-hidden />
              <span className="hidden font-display text-sm font-medium text-fg-2 sm:block md:hidden">{title}</span>
            </>
          ) : null}
          <span className="hidden h-5 w-px bg-line md:block" aria-hidden />
          <MenuBar current={current?.id ?? (onAbout ? 'about' : null)} />
          <div className="ml-auto flex items-center gap-0.5">
            {/* On small screens the bottom bar holds the six modules; About sits up here. */}
            <Link
              href={ABOUT.href}
              aria-label={ABOUT.label}
              title={ABOUT.label}
              aria-current={onAbout ? 'page' : undefined}
              className={cx(
                'inline-flex h-10 min-w-10 items-center justify-center border transition-colors hover:bg-elevated hover:text-fg md:hidden',
                onAbout ? 'border-line-strong bg-accent-surface text-accent' : 'border-transparent text-fg-2',
              )}
            >
              <ABOUT.Icon />
            </Link>
            <IconButton label={dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => setPrefs({ theme: dark ? 'light' : 'dark' })}>
              {dark ? <IconSun /> : <IconMoon />}
            </IconButton>
            <IconButton label="Settings" onClick={() => openDialog('settings')}>
              <IconSettings />
            </IconButton>
            <IconButton label="Help and shortcuts" onClick={() => openDialog('help')}>
              <IconHelp />
            </IconButton>
          </div>
        </header>
      ) : (
        <div className="fixed top-3 right-3 z-30">
          <IconButton label="Exit Zen (Esc)" onClick={() => setZen(false)} className="border-line bg-panel">
            <IconZen />
          </IconButton>
        </div>
      )}

      <div className="flex min-h-0 flex-1">

        <div className="flex min-w-0 flex-1 flex-col">
          {storage.migrationNotes.length && !zen ? (
            <div role="status" className="flex items-start justify-between gap-3 border-b border-line bg-accent-surface px-4 py-2.5 text-sm text-fg-2">
              <div>
                <span className="font-medium text-fg">Data from Sudoku Space was imported.</span> {storage.migrationNotes.join(' ')}
              </div>
              <button type="button" onClick={dismissMigrationNotes} className="shrink-0 text-fg-3 underline hover:text-fg">
                Dismiss
              </button>
            </div>
          ) : null}
          {storage.warning && !zen ? (
            <div role="alert" className="border-b border-warn/40 bg-warn-surface px-4 py-2 text-sm text-warn">
              {storage.warning}
            </div>
          ) : null}
          <main id="main" className={cx('min-w-0 flex-1', !zen && 'pb-20 md:pb-0')}>
            {children}
          </main>
          {!zen ? <StatusStrip /> : null}
        </div>
      </div>

      {!zen ? (
        <nav aria-label="Modules" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-line bg-canvas/95 backdrop-blur-sm md:hidden">
          {MODULES.map((m) => {
            const active = current?.id === m.id;
            return (
              <Link
                key={m.id}
                href={m.href}
                aria-current={active ? 'page' : undefined}
                className={cx('relative flex min-h-14 flex-col items-center justify-center gap-0.5 font-display text-[10px] font-medium', active ? 'text-accent' : 'text-fg-3')}
              >
                <m.Icon size={20} />
                <span>{m.label}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      <SettingsDialog />
      <HelpDialog />
      <AudioSync />
    </div>
  );
}
