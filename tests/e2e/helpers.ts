/** Shared e2e steps: load the deterministic fixture history through the real import path. */
import { type Page, expect } from '@playwright/test';
import { historyBundle } from '../fixtures/history';

export async function importFixtureHistory(page: Page, path = '/analytics/') {
  await page.goto(path);
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'history.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(historyBundle())),
  });
  await expect(dialog.getByRole('status')).toHaveText(/^Imported 17; 0 already present/, { timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

/**
 * Open Play and start a puzzle from the start screen (fresh storage has no game
 * to resume, so Play waits for a choice). Returns the board.
 */
export async function startNewGame(page: Page) {
  await page.goto('/play/');
  await page.getByRole('region', { name: 'Choose a puzzle' }).getByRole('button', { name: /^Generate \w+ puzzle$/ }).click();
  const grid = page.getByRole('grid', { name: /Sudoku board/ });
  await expect(grid).toBeVisible({ timeout: 15_000 });
  return grid;
}

export interface StoredEvent {
  kind: string;
  seq: number;
  sessionId: string;
}

/** Every stored event and each session's last sequence number, read straight from IndexedDB. */
export async function storedEvents(page: Page): Promise<{ events: StoredEvent[]; lastSeq: Record<string, number> }> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const q = indexedDB.open('sudoku-lab');
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
    const all = <T,>(store: string) =>
      new Promise<T[]>((res) => {
        const g = db.transaction(store).objectStore(store).getAll();
        g.onsuccess = () => res(g.result as T[]);
      });
    const events = await all<StoredEvent>('events');
    const sessions = await all<{ id: string; lastSeq: number }>('sessions');
    db.close();
    return { events, lastSeq: Object.fromEntries(sessions.map((s) => [s.id, s.lastSeq])) };
  });
}
