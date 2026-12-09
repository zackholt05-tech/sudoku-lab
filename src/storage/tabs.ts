/**
 * Multi-tab coordination.
 *
 * An active session may be edited by one tab at a time. Ownership is an
 * exclusive Web Lock held for as long as the tab plays that session; another
 * tab asking for the same lock is told the session is open elsewhere and
 * shows it read-only with a "take over" action. Taking over sends a release
 * request over BroadcastChannel; the owner flushes pending writes and lets go.
 *
 * BroadcastChannel also announces session list changes so History, Analytics
 * and Review stay current across tabs. Where Web Locks are unavailable the tab
 * proceeds as owner (single-tab assumption) and still broadcasts changes.
 *
 * Resetting history is announced in two phases: `stop` (every tab discards its
 * open game and lets go of its lock) and `done` (storage is empty; tabs reload).
 */

const CHANNEL = 'sudoku-lab';
const lockName = (sessionId: string) => `sudoku-lab:session:${sessionId}`;

export type TabMessage =
  | { type: 'sessions-changed'; sessionId?: string }
  | { type: 'release-request'; sessionId: string }
  | { type: 'history-reset'; phase: 'stop' | 'done' };

type Listener = (m: TabMessage) => void;

let channel: BroadcastChannel | null = null;
const listeners = new Set<Listener>();

function getChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === 'undefined') return channel;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (ev: MessageEvent<TabMessage>) => {
    for (const l of listeners) l(ev.data);
  };
  return channel;
}

export function broadcast(m: TabMessage): void {
  getChannel()?.postMessage(m);
}

/** Send to other tabs and to this tab's own listeners (BroadcastChannel skips the sender). */
export function announce(m: TabMessage): void {
  for (const l of [...listeners]) l(m);
  broadcast(m);
}

export function onTabMessage(l: Listener): () => void {
  getChannel();
  listeners.add(l);
  return () => listeners.delete(l);
}

export interface SessionClaim {
  /** True when this tab may edit the session. */
  owned: boolean;
  /** Give up ownership (idempotent). */
  release(): void;
}

const hasLocks = (): boolean => typeof navigator !== 'undefined' && !!navigator.locks;

/**
 * Try to claim edit rights for a session without waiting. `onLost` runs when
 * another tab asks to take over; call `release()` after flushing writes.
 */
export async function claimSession(sessionId: string, onReleaseRequested: () => void): Promise<SessionClaim> {
  if (!hasLocks()) return { owned: true, release: () => {} };

  let releaseLock: (() => void) | null = null;
  const owned = await new Promise<boolean>((resolve) => {
    void navigator.locks.request(lockName(sessionId), { ifAvailable: true }, (lock) => {
      if (!lock) {
        resolve(false);
        return undefined;
      }
      resolve(true);
      return new Promise<void>((done) => {
        releaseLock = done;
      });
    });
  });

  if (!owned) return { owned: false, release: () => {} };

  const off = onTabMessage((m) => {
    if (m.type === 'release-request' && m.sessionId === sessionId) onReleaseRequested();
  });
  return {
    owned: true,
    release() {
      off();
      releaseLock?.();
      releaseLock = null;
    },
  };
}

/** Ask the owning tab to let go, then wait (bounded) for the lock. */
export async function takeOverSession(sessionId: string, onReleaseRequested: () => void, timeoutMs = 4000): Promise<SessionClaim> {
  if (!hasLocks()) return { owned: true, release: () => {} };
  broadcast({ type: 'release-request', sessionId });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const claim = await claimSession(sessionId, onReleaseRequested);
    if (claim.owned) return claim;
    await new Promise((r) => setTimeout(r, 150));
  }
  return { owned: false, release: () => {} };
}

/**
 * Wait (bounded) until no tab holds any of these sessions, then hold them all.
 * Returns the claims, or null if some tab did not let go in time.
 */
export async function claimAllWhenFree(sessionIds: readonly string[], timeoutMs = 5000): Promise<SessionClaim[] | null> {
  const claims: SessionClaim[] = [];
  const deadline = Date.now() + timeoutMs;
  for (const id of sessionIds) {
    let claim = await claimSession(id, () => {});
    while (!claim.owned && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
      claim = await claimSession(id, () => {});
    }
    if (!claim.owned) {
      for (const c of claims) c.release();
      return null;
    }
    claims.push(claim);
  }
  return claims;
}
