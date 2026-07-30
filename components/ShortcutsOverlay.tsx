'use client';

function Kbd({ children }: { children: string }) {
  return <kbd className="kbd">{children}</kbd>;
}

type Tok = { key: string } | { sep: string };

function isMac(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent || '')
  );
}

// A themed, dismissible keyboard-shortcuts legend. Opened by '?' or the HUD "?"
// button; closed via Close, backdrop, or '?'/Esc (handled in GameScreen).
export default function ShortcutsOverlay({ onClose }: { onClose: () => void }) {
  const mod = isMac() ? '⌘' : 'Ctrl';

  const rows: { toks: Tok[]; label: string }[] = [
    { toks: [{ key: '1' }, { sep: '–' }, { key: '9' }], label: 'Enter a number' },
    {
      toks: [{ key: 'Shift' }, { sep: '+' }, { key: '1' }, { sep: '–' }, { key: '9' }],
      label: 'Highlight all of a number',
    },
    { toks: [{ key: '0' }, { key: 'Del' }, { key: '⌫' }], label: 'Erase' },
    { toks: [{ key: '↑' }, { key: '↓' }, { key: '←' }, { key: '→' }], label: 'Move selection' },
    { toks: [{ key: 'N' }, { key: 'Space' }], label: 'Notes ↔ answer mode' },
    { toks: [{ key: 'H' }], label: 'Hint' },
    { toks: [{ key: mod }, { sep: '+' }, { key: 'Z' }], label: 'Undo' },
    {
      toks: [{ key: mod }, { sep: '+' }, { key: 'Shift' }, { sep: '+' }, { key: 'Z' }],
      label: 'Redo',
    },
    { toks: [{ key: 'Esc' }], label: 'Clear highlight' },
    { toks: [{ key: '?' }], label: 'Show this help' },
  ];

  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay-card" onClick={(e) => e.stopPropagation()}>
        <h2 className="overlay-title">Shortcuts</h2>
        <div className="shortcuts-list">
          {rows.map((row) => (
            <div className="shortcut-row" key={row.label}>
              <span className="shortcut-keys">
                {row.toks.map((t, j) =>
                  'key' in t ? (
                    <Kbd key={j}>{t.key}</Kbd>
                  ) : (
                    <span className="kbd-sep" key={j}>
                      {t.sep}
                    </span>
                  ),
                )}
              </span>
              <span className="shortcut-label">{row.label}</span>
            </div>
          ))}
        </div>
        <button className="btn btn-primary" onClick={onClose} type="button">
          Close
        </button>
      </div>
    </div>
  );
}
