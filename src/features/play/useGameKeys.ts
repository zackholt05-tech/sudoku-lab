/**
 * Keyboard matrix for Play. Ignores events while typing in fields, inside
 * open dialogs, or when modifier combinations belong to the browser.
 */
'use client';

import { useEffect, useEffectEvent } from 'react';

export interface GameKeyHandlers {
  digit(d: number): void;
  erase(): void;
  toggleNotes(): void;
  undo(): void;
  redo(): void;
  hint(): void;
  toggleZen(): void;
  togglePause(): void;
  escape(): boolean;
  move(key: string): void;
}

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function useGameKeys(enabled: boolean, h: GameKeyHandlers, zenShortcut: boolean): void {
  const onKey = useEffectEvent((e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if (document.querySelector('dialog[open]')) return;
      const k = e.key;
      const mod = e.ctrlKey || e.metaKey;
      const handlers = h;
      if (mod && !e.altKey) {
        if ((k === 'z' || k === 'Z') && e.shiftKey) {
          e.preventDefault();
          handlers.redo();
        } else if (k === 'z' || k === 'Z') {
          e.preventDefault();
          handlers.undo();
        } else if ((k === 'y' || k === 'Y') && e.ctrlKey) {
          e.preventDefault();
          handlers.redo();
        }
        return;
      }
      if (e.altKey) return;
      if (/^[1-9]$/.test(k)) {
        e.preventDefault();
        handlers.digit(Number(k));
      } else if (k === 'Backspace' || k === 'Delete' || k === '0') {
        e.preventDefault();
        handlers.erase();
      } else if (k.startsWith('Arrow')) {
        e.preventDefault();
        handlers.move(k);
      } else if (k === 'n' || k === 'N') {
        handlers.toggleNotes();
      } else if (k === 'h' || k === 'H') {
        handlers.hint();
      } else if ((k === 'z' || k === 'Z') && zenShortcut) {
        handlers.toggleZen();
      } else if (k === ' ') {
        // Only when focus is on the game, not on another control.
        const t = e.target as HTMLElement | null;
        if (!t || t === document.body || t.closest('[role="grid"]')) {
          e.preventDefault();
          handlers.togglePause();
        }
      } else if (k === 'Escape') {
        if (handlers.escape()) e.preventDefault();
      }
  });
  useEffect(() => {
    if (!enabled) return;
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [enabled]);
}
