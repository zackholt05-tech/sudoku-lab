'use client';

import { THEMES, type ThemeId } from '@/lib/themes';

export default function ThemesPanel({
  theme,
  onSelect,
  onBack,
}: {
  theme: ThemeId;
  onSelect: (t: ThemeId) => void;
  onBack: () => void;
}) {
  return (
    <div className="overlay">
      <div className="overlay-card settings-card">
        <h2 className="overlay-title">Themes</h2>
        <p className="setting-note" style={{ marginTop: 0 }}>
          Swaps the palette, background, and soundtrack. Gameplay is unchanged.
        </p>

        <div className="theme-grid">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={`theme-card${t.id === theme ? ' active' : ''}`}
              onClick={() => onSelect(t.id)}
              type="button"
            >
              <div className="theme-swatch" aria-hidden>
                {t.swatch.map((c, i) => (
                  <span key={i} style={{ background: c }} />
                ))}
              </div>
              <div className="theme-info">
                <div className="theme-name">{t.label}</div>
                <div className="theme-tag">{t.tagline}</div>
              </div>
              {t.id === theme && <span className="theme-badge">Active</span>}
            </button>
          ))}
        </div>

        <button className="btn btn-primary" onClick={onBack} type="button">
          Back
        </button>
      </div>
    </div>
  );
}
