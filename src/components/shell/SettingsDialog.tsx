/**
 * Global settings. Interpretation settings (error mode, auto-candidates, note
 * cleanup, auto-pause) are defaults for new games; Play applies changes to
 * the current game as recorded `setting_changed` events.
 */
'use client';

import { useRef, useState } from 'react';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Button, SegmentedControl, Switch } from '@/components/ui/primitives';
import { TRACKS } from '@/features/audio/tracks';
import { syncAudio } from '@/features/audio/engine';
import { useApp } from '@/state/app-store';
import { exportSessions, importSessions } from '@/storage/repository';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-line py-3 last:border-b-0">
      <h3 className="label-instrument mb-1">{title}</h3>
      {children}
    </section>
  );
}

export function SettingsDialog() {
  const { dialog, openDialog, prefs, setPrefs, storage, bumpSessions } = useApp();
  const [dataMsg, setDataMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const d = prefs.defaults;
  const setDefault = (patch: Partial<typeof d>) => setPrefs((p) => ({ defaults: { ...p.defaults, ...patch } }));
  // Called from the click itself, so the browser allows audio to start.
  const setAudio = (patch: Partial<typeof prefs.audio>) => {
    const audio = { ...prefs.audio, ...patch };
    setPrefs({ audio });
    void syncAudio(audio, true);
  };

  async function doExport() {
    if (!storage.backend) return;
    const bundle = await exportSessions(storage.backend);
    const blob = new Blob([JSON.stringify(bundle)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sudoku-lab-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setDataMsg(`Exported ${bundle.sessions.length} sessions.`);
  }

  async function doImport(file: File) {
    if (!storage.backend) return;
    try {
      const r = await importSessions(storage.backend, await file.text());
      bumpSessions();
      setDataMsg(
        `Imported ${r.imported}; ${r.duplicates} already present${r.rejected.length ? `; ${r.rejected.length} rejected (${r.rejected[0].reason})` : ''}.`,
      );
    } catch (err) {
      setDataMsg(err instanceof Error ? err.message : 'Import failed.');
    }
  }

  async function doDelete() {
    setConfirmDelete(false);
    if (!storage.backend) return;
    await storage.backend.clearSessions();
    await storage.backend.deleteRecords('metricCache');
    bumpSessions();
    setDataMsg('All sessions on this device were deleted.');
  }

  return (
    <>
      <Dialog open={dialog === 'settings'} onClose={() => openDialog(null)} title="Settings">
        <Section title="Appearance">
          <div className="flex items-center justify-between gap-4 py-2">
            <span className="text-sm">Theme</span>
            <SegmentedControl
              label="Theme"
              size="sm"
              value={prefs.theme}
              onChange={(theme) => setPrefs({ theme })}
              options={[
                { value: 'dark', label: 'Dark' },
                { value: 'light', label: 'Light' },
                { value: 'system', label: 'System' },
              ]}
            />
          </div>
        </Section>

        <Section title="Board">
          <Switch label="Highlight row, column and box" checked={prefs.peerHighlight} onChange={(v) => setPrefs({ peerHighlight: v })} />
          <Switch label="Highlight matching digits" checked={prefs.matchHighlight} onChange={(v) => setPrefs({ matchHighlight: v })} />
          <Switch label="Show timer" checked={prefs.showTimer} onChange={(v) => setPrefs({ showTimer: v })} />
          <Switch label="Show remaining count on the number pad" checked={prefs.showRemaining} onChange={(v) => setPrefs({ showRemaining: v })} />
        </Section>

        <Section title="Checking and assistance">
          <p className="mb-1 text-[13px] text-fg-3">Applies to the current game and is recorded in its history, because it changes how results are compared.</p>
          <div className="flex flex-wrap items-center justify-between gap-3 py-2">
            <span className="text-sm">Live error checking</span>
            <SegmentedControl
              label="Live error checking"
              size="sm"
              value={d.errorMode}
              onChange={(errorMode) => setDefault({ errorMode })}
              options={[
                { value: 'none', label: 'Off' },
                { value: 'conflicts', label: 'Conflicts' },
                { value: 'correctness', label: 'Correctness' },
              ]}
            />
          </div>
          <Switch
            label="Automatic candidates"
            description="Shows computed legal candidates in empty cells without notes. Your own notes are never changed."
            checked={d.autoCandidates}
            onChange={(v) => setDefault({ autoCandidates: v })}
          />
          <Switch
            label="Clean up notes"
            description="Placing a digit removes it from notes in the same row, column and box (recorded as part of the move)."
            checked={d.noteCleanup}
            onChange={(v) => setDefault({ noteCleanup: v })}
          />
          <Switch
            label="Pause when the tab is hidden"
            description="Hidden time is never counted. With this on, the board stays covered until you resume."
            checked={d.autoPause}
            onChange={(v) => setDefault({ autoPause: v })}
          />
        </Section>

        <Section title="Zen">
          <Switch label="Z key toggles Zen" checked={prefs.zenShortcut} onChange={(v) => setPrefs({ zenShortcut: v })} />
          <Switch label="Hide the timer in Zen" checked={prefs.zenHideTimer} onChange={(v) => setPrefs({ zenHideTimer: v })} />
        </Section>

        <Section title="Sound">
          <p className="mb-1 text-[13px] text-fg-3">Off by default and never plays in Zen unless enabled here. Audio loads only when first switched on.</p>
          <Switch label="Music" checked={prefs.audio.musicEnabled} onChange={(v) => setAudio({ musicEnabled: v })} />
          <div className="flex flex-wrap items-center justify-between gap-3 py-2">
            <span className="text-sm">Track</span>
            <SegmentedControl
              label="Music track"
              size="sm"
              value={prefs.audio.track}
              onChange={(track) => setAudio({ track })}
              options={TRACKS.map((t) => ({ value: t.id, label: t.name }))}
            />
          </div>
          <label className="flex items-center justify-between gap-4 py-2 text-sm">
            Music volume
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={prefs.audio.musicVolume}
              onChange={(e) => setAudio({ musicVolume: Number(e.target.value) })}
              className="w-40 accent-[var(--accent)]"
            />
          </label>
          <Switch label="Input sounds" checked={prefs.audio.effectsEnabled} onChange={(v) => setAudio({ effectsEnabled: v })} />
          <label className="flex items-center justify-between gap-4 py-2 text-sm">
            Input sound volume
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={prefs.audio.effectsVolume}
              onChange={(e) => setAudio({ effectsVolume: Number(e.target.value) })}
              className="w-40 accent-[var(--accent)]"
            />
          </label>
        </Section>

        <Section title="Analytics">
          <label className="flex items-center justify-between gap-4 py-2 text-sm">
            <span>
              Stall threshold
              <span className="block text-[13px] text-fg-3">Gaps between moves longer than this count as stalls.</span>
            </span>
            <span className="flex items-center gap-2">
              <input
                type="number"
                min={3}
                max={600}
                value={prefs.stallThresholdSec}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 3 && v <= 600) setPrefs({ stallThresholdSec: Math.round(v) });
                }}
                className="h-9 w-20 rounded-md border border-line bg-canvas px-2 text-right font-mono text-sm"
              />
              <span className="font-mono text-xs text-fg-3">s</span>
            </span>
          </label>
        </Section>

        <Section title="Data on this device">
          <div className="flex flex-wrap gap-2 py-2">
            <Button size="sm" onClick={() => void doExport()} disabled={!storage.backend}>
              Export sessions
            </Button>
            <Button size="sm" onClick={() => fileRef.current?.click()} disabled={!storage.backend}>
              Import sessions
            </Button>
            <Button size="sm" variant="danger" onClick={() => setConfirmDelete(true)} disabled={!storage.backend}>
              Delete all sessions
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void doImport(f);
                e.target.value = '';
              }}
            />
          </div>
          {dataMsg ? (
            <p role="status" className="text-[13px] text-fg-2">
              {dataMsg}
            </p>
          ) : null}
        </Section>
      </Dialog>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete all sessions?"
        confirmLabel="Delete everything"
        danger
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirmDelete(false)}
      >
        This removes every session, its replay history and cached metrics from this browser. Export first if you want a copy. Preferences are kept.
      </ConfirmDialog>
    </>
  );
}
