'use client';

import type { Settings } from '@/lib/settings';

function Toggle({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      className={`toggle${on ? ' on' : ''}`}
      onClick={onClick}
      role="switch"
      aria-checked={on}
      type="button"
    >
      <span />
    </button>
  );
}

export default function SettingsOverlay({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (s: Settings) => void;
  onClose: () => void;
}) {
  return (
    <div className="overlay">
      <div className="overlay-card settings-card">
        <h2 className="overlay-title">Settings</h2>

        <div className="setting-row">
          <div>
            <div className="setting-name">3-strike limit</div>
            <div className="setting-desc">Lose after 3 mistakes (off = unlimited)</div>
          </div>
          <Toggle on={settings.strikes} onClick={() => onChange({ ...settings, strikes: !settings.strikes })} />
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-name">Auto pencil marks</div>
            <div className="setting-desc">Fill candidate notes automatically</div>
          </div>
          <Toggle
            on={settings.autoNotes}
            onClick={() => onChange({ ...settings, autoNotes: !settings.autoNotes })}
          />
        </div>

        <p className="setting-note">Changes apply to your next puzzle.</p>
        <button className="btn btn-primary" onClick={onClose} type="button">
          Done
        </button>
      </div>
    </div>
  );
}
