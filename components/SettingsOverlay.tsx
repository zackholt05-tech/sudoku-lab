'use client';

import { useState } from 'react';
import type { Settings } from '@/lib/settings';
import { themeById, type ThemeId } from '@/lib/themes';
import { getMusicVolume, setMusicVolume, getSfxVolume, setSfxVolume } from '@/audio/audioManager';
import ThemesPanel from './ThemesPanel';

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      className={`toggle${on ? ' on' : ''}`}
      onClick={onClick}
      role="switch"
      aria-checked={on}
      aria-label={label}
      type="button"
    >
      <span />
    </button>
  );
}

function Slider({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <input
      className="slider"
      type="range"
      min={0}
      max={100}
      value={Math.round(value * 100)}
      onChange={(e) => onChange(Number(e.target.value) / 100)}
      aria-label={label}
    />
  );
}

// Sectioned settings overlay: Audio (volume), Gameplay (toggles), Appearance (themes).
export default function SettingsOverlay({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<'main' | 'themes'>('main');
  const [musicVol, setMusicVol] = useState(() => getMusicVolume());
  const [sfxVol, setSfxVol] = useState(() => getSfxVolume());

  if (view === 'themes') {
    return (
      <ThemesPanel
        theme={settings.theme}
        onSelect={(t: ThemeId) => onChange({ ...settings, theme: t })}
        onBack={() => setView('main')}
      />
    );
  }

  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });

  return (
    <div className="overlay">
      <div className="overlay-card settings-card">
        <h2 className="overlay-title">Settings</h2>

        <div className="settings-section">Audio</div>
        <div className="setting-row">
          <div className="setting-name">Music volume</div>
          <Slider
            label="Music volume"
            value={musicVol}
            onChange={(v) => {
              setMusicVol(v);
              setMusicVolume(v);
            }}
          />
        </div>
        <div className="setting-row">
          <div className="setting-name">Effects volume</div>
          <Slider
            label="Effects volume"
            value={sfxVol}
            onChange={(v) => {
              setSfxVol(v);
              setSfxVolume(v);
            }}
          />
        </div>

        <div className="settings-section">Gameplay</div>
        <div className="setting-row">
          <div>
            <div className="setting-name">3-strike limit</div>
            <div className="setting-desc">Lose after 3 mistakes (off = unlimited)</div>
          </div>
          <Toggle
            label="3-strike limit"
            on={settings.strikes}
            onClick={() => set({ strikes: !settings.strikes })}
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-name">Auto pencil marks</div>
            <div className="setting-desc">Fill candidate notes automatically</div>
          </div>
          <Toggle
            label="Auto pencil marks"
            on={settings.autoNotes}
            onClick={() => set({ autoNotes: !settings.autoNotes })}
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-name">Auto-erase marks</div>
            <div className="setting-desc">Clear pencil marks when you place a number</div>
          </div>
          <Toggle
            label="Auto-erase marks"
            on={settings.autoErase}
            onClick={() => set({ autoErase: !settings.autoErase })}
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-name">Highlight related cells</div>
            <div className="setting-desc">Peers and matching numbers</div>
          </div>
          <Toggle
            label="Highlight related cells"
            on={settings.highlight}
            onClick={() => set({ highlight: !settings.highlight })}
          />
        </div>
        <div className="setting-row">
          <div>
            <div className="setting-name">Show timer</div>
            <div className="setting-desc">Display the clock while you play</div>
          </div>
          <Toggle
            label="Show timer"
            on={settings.showTimer}
            onClick={() => set({ showTimer: !settings.showTimer })}
          />
        </div>

        <div className="settings-section">Appearance</div>
        <button className="setting-row nav-row" onClick={() => setView('themes')} type="button">
          <div>
            <div className="setting-name">Theme</div>
            <div className="setting-desc">Look, sound &amp; background</div>
          </div>
          <span className="nav-value">{themeById(settings.theme).label}</span>
        </button>

        <p className="setting-note">
          Strikes, auto-notes &amp; auto-erase take effect on your next puzzle.
        </p>
        <button className="btn btn-primary" onClick={onClose} type="button">
          Done
        </button>
      </div>
    </div>
  );
}
