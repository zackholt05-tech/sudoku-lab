/**
 * Play session lifecycle hook: resumes the latest unfinished session or waits
 * for the player to choose a new puzzle, owns the SessionController, coordinates tab ownership and
 * page visibility, applies setting changes as recorded events, and keeps the
 * status strip truthful.
 */
'use client';

import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import type { InterpretationSettings, SettingKey } from '@/domain/sessions/events';
import { cmdSetting } from '@/domain/sessions/reducer';
import { type PuzzleSnapshot, latestActiveSession } from '@/domain/sessions/session';
import { type DifficultyLabel, PUZZLE_SCHEMA_VERSION, type PuzzleRecord } from '@/domain/sudoku/puzzle';
import { useApp } from '@/state/app-store';
import { type ControllerSnapshot, SessionController, nextAttempt } from '@/state/session-controller';
import type { Backend } from '@/storage/db';
import { type SessionClaim, claimSession, onTabMessage, takeOverSession } from '@/storage/tabs';
import { isCancelled } from '@/workers/client';
import { engine } from '@/workers/engine-client';

export type GameSource =
  | { kind: 'random'; target: DifficultyLabel }
  | { kind: 'seeded'; target: DifficultyLabel; seed: number }
  | { kind: 'daily'; key: string }
  | { kind: 'puzzle'; record: PuzzleRecord };

/** `choosing`: no game is open; the player picks the next puzzle's difficulty or source. */
export type Phase = 'loading' | 'choosing' | 'generating' | 'ready';

const noopSubscribe = () => () => {};
const nullSnapshot = (): ControllerSnapshot | null => null;

export function snapshotToRecord(p: PuzzleSnapshot): PuzzleRecord {
  return {
    schemaVersion: PUZZLE_SCHEMA_VERSION,
    id: p.id,
    givens: p.givens,
    solution: p.solution,
    uniqueness: 'unique',
    clueCount: p.clueCount,
    origin: p.origin,
    ...(p.rating ? { rating: p.rating } : {}),
    ...(p.generator ? { generator: p.generator } : {}),
  };
}

export function usePlaySession() {
  const { initStorage, prefs, prefsLoaded, setPrefs, setStatus, bumpSessions, zen } = useApp();
  const [controller, setController] = useState<SessionController | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const claimRef = useRef<SessionClaim | null>(null);
  const ctlRef = useRef<SessionController | null>(null);
  const prevDefaults = useRef<InterpretationSettings | null>(null);

  const snapshot = useSyncExternalStore(controller?.subscribe ?? noopSubscribe, controller?.getSnapshot ?? nullSnapshot, nullSnapshot);

  // Release requests from other tabs are routed to whichever controller is current.
  const releaseRef = useRef<() => void>(() => {});
  // True between the two phases of a history reset (see storage/reset.ts).
  const resettingRef = useRef(false);

  /**
   * Make `c` the current controller. Writes are enabled only once this tab
   * owns the session lock (pass `claim` when it was already acquired), so two
   * tabs never append events to the same session.
   */
  const adopt = useCallback(async (c: SessionController, claim?: SessionClaim) => {
    if (resettingRef.current) {
      // History is being reset: a game that finished loading meanwhile must not be saved.
      claim?.release();
      await c.discard();
      return;
    }
    const old = ctlRef.current;
    if (old && old !== c) await old.dispose(); // final save before letting go of the lock
    if (claimRef.current && claimRef.current !== claim) claimRef.current.release();
    claimRef.current = null;
    ctlRef.current = c;
    setController(c);
    setPhase('ready');
    releaseRef.current = () => {
      // Another tab is taking over: save the current active time, stop writing, then let go.
      void (async () => {
        await c.heartbeat();
        c.setReadOnly(true);
        await c.flush();
        if (ctlRef.current !== c) return;
        claimRef.current?.release();
        claimRef.current = null;
      })();
    };
    const got = claim ?? (await claimSession(c.sessionId, () => releaseRef.current()));
    if (ctlRef.current !== c) {
      got.release();
      return;
    }
    claimRef.current = got.owned ? got : null;
    c.setReadOnly(!got.owned);
  }, []);

  const deps = useCallback(() => ({ onPersisted: () => bumpSessions() }), [bumpSessions]);

  /** Start a new session from a source (caller confirms replacing unfinished work). */
  const startNew = useCallback(
    async (source: GameSource, opts: { restartOf?: string } = {}) => {
      const backend = await initStorage();
      setPhase('generating');
      setError(null);
      setNotice(null);
      try {
        let record: PuzzleRecord;
        if (source.kind === 'random') {
          const r = await engine().request('generate', { target: source.target }, { latest: 'generate' });
          record = r.record;
          if (r.source === 'bank') setNotice('Generation took too long, so a rated puzzle from the built-in catalogue was used.');
          setPrefs({ lastTarget: source.target });
        } else if (source.kind === 'seeded') {
          record = await engine().request('seeded', { target: source.target, seed: source.seed }, { latest: 'generate' });
        } else if (source.kind === 'daily') {
          record = (await engine().request('daily', { key: source.key }, { latest: 'generate' })).record;
        } else {
          record = source.record;
        }
        const old = ctlRef.current;
        if (old && old.state.status === 'active') old.abandon(opts.restartOf ? 'restarted' : 'replaced');
        const c = await SessionController.start(record, { ...useApp.getState().prefs.defaults }, { backend, ...deps() }, {
          attempt: await nextAttempt(backend, record.id),
          ...(opts.restartOf ? { restartOf: opts.restartOf } : {}),
        });
        await adopt(c);
      } catch (err) {
        if (isCancelled(err)) return;
        setError(err instanceof Error ? err.message : 'Could not start a puzzle.');
        setPhase(ctlRef.current ? 'ready' : 'choosing');
      }
    },
    [initStorage, setPrefs, adopt, deps],
  );

  const restart = useCallback(async () => {
    const c = ctlRef.current;
    if (!c) return;
    await startNew({ kind: 'puzzle', record: snapshotToRecord(c.puzzle) }, { restartOf: c.sessionId });
  }, [startNew]);

  const takeOver = useCallback(async () => {
    const c = ctlRef.current;
    if (!c) return;
    const backend = await initStorage();
    const claim = await takeOverSession(c.sessionId, () => releaseRef.current());
    if (!claim.owned) {
      setNotice('The other tab did not release the game. Close it, then try again.');
      return;
    }
    // Reload from storage so we continue from the other tab's latest state.
    const r = await SessionController.open(backend, c.sessionId, deps(), { readOnly: true });
    if (r.ok) await adopt(r.controller, claim);
    else {
      claim.release();
      setError(r.reason);
    }
  }, [initStorage, adopt, deps]);

  // While read-only, follow the owning tab's saves (and pick up ownership if it is gone).
  const sessionsVersion = useApp((st) => st.sessionsVersion);
  const refreshReadOnly = useEffectEvent(async () => {
    const c = ctlRef.current;
    if (!c || !c.readOnly) return;
    const backend = await initStorage();
    const r = await SessionController.open(backend, c.sessionId, deps(), { readOnly: true });
    if (r.ok && ctlRef.current === c) await adopt(r.controller);
  });
  useEffect(() => {
    void refreshReadOnly();
  }, [sessionsVersion]);

  /** Resume the most recent active session, else let the player choose a new puzzle. */
  const loadLatest = useEffectEvent(async (backend: Backend, stale: () => boolean) => {
    const { sessions } = await backend.listSessions();
    const active = latestActiveSession(sessions);
    if (stale()) return;
    if (active) {
      const r = await SessionController.open(backend, active.id, deps(), { readOnly: true });
      if (stale()) {
        if (r.ok) void r.controller.dispose();
        return;
      }
      if (r.ok) {
        await adopt(r.controller);
        return;
      }
      setNotice(`Your last game could not be resumed: ${r.reason} The saved data was kept.`);
    }
    setPhase('choosing');
  });

  // Initial load.
  useEffect(() => {
    if (!prefsLoaded) return;
    let cancelled = false;
    void (async () => {
      const backend = await initStorage();
      await loadLatest(backend, () => cancelled);
    })();
    return () => {
      cancelled = true;
    };
  }, [prefsLoaded, initStorage]); // initStorage is a stable store action

  // History reset from any tab: drop the open game without saving and let go of
  // its lock (`stop`), then load again once storage is empty (`done`).
  const onHistoryReset = useEffectEvent(async (phase: 'stop' | 'done') => {
    if (phase === 'stop') {
      resettingRef.current = true;
      const c = ctlRef.current;
      ctlRef.current = null;
      setController(null);
      setPhase('loading');
      setNotice(null);
      await c?.discard();
      claimRef.current?.release();
      claimRef.current = null;
      return;
    }
    resettingRef.current = false;
    await loadLatest(await initStorage(), () => false);
  });
  useEffect(() => onTabMessage((m) => (m.type === 'history-reset' ? void onHistoryReset(m.phase) : undefined)), []);

  // Dispose on unmount.
  useEffect(
    () => () => {
      claimRef.current?.release();
      void ctlRef.current?.dispose();
      ctlRef.current = null;
    },
    [],
  );

  // Page visibility → controller (stops the clock; records visibility pauses).
  useEffect(() => {
    if (!controller) return;
    const sync = () => controller.setVisible(document.visibilityState === 'visible');
    const hide = () => controller.setVisible(false);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', sync);
    sync();
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', sync);
    };
  }, [controller]);

  // Interpretation settings changed in Settings → recorded on the live session.
  useEffect(() => {
    const prev = prevDefaults.current;
    prevDefaults.current = prefs.defaults;
    if (!prev || !controller) return;
    for (const key of Object.keys(prefs.defaults) as SettingKey[]) {
      if (prev[key] !== prefs.defaults[key]) controller.dispatch(cmdSetting(controller.state, key, prefs.defaults[key]));
    }
  }, [prefs.defaults, controller]);

  // Status strip.
  useEffect(() => {
    if (!snapshot) {
      setStatus({});
      return;
    }
    setStatus({
      puzzleId: controller?.puzzle.id,
      mode: zen ? 'zen' : snapshot.state.status === 'active' ? (snapshot.state.paused ? 'paused' : 'playing') : snapshot.state.status,
      unsaved: snapshot.unsaved,
      readOnly: snapshot.readOnly,
    });
  }, [snapshot, controller, zen, setStatus]);
  useEffect(() => () => setStatus({}), [setStatus]);

  return { controller, snapshot, phase, error, notice, setNotice, startNew, restart, takeOver };
}
