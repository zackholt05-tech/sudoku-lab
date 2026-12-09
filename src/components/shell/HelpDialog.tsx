/** Help: module overview and the complete keyboard matrix. */
'use client';

import { Dialog } from '@/components/ui/Dialog';
import { Kbd } from '@/components/ui/primitives';
import { useApp } from '@/state/app-store';

/** The written methodology lives with the source, in the repository's docs folder. */
const METHODOLOGY_URL = 'https://github.com/zackholt05-tech/sudoku-lab/tree/main/docs';

const KEYS: [React.ReactNode, string][] = [
  [<><Kbd>1</Kbd>–<Kbd>9</Kbd></>, 'Place a digit, or toggle a note in notes mode'],
  [<><Kbd>←</Kbd> <Kbd>↑</Kbd> <Kbd>→</Kbd> <Kbd>↓</Kbd></>, 'Move between cells'],
  [<><Kbd>Backspace</Kbd> / <Kbd>Delete</Kbd></>, 'Clear the cell (digit first, then notes)'],
  [<Kbd key="n">N</Kbd>, 'Toggle notes mode'],
  [<><Kbd>Ctrl/⌘</Kbd> <Kbd>Z</Kbd></>, 'Undo'],
  [<><Kbd>Ctrl/⌘</Kbd> <Kbd>Shift</Kbd> <Kbd>Z</Kbd> or <Kbd>Ctrl</Kbd> <Kbd>Y</Kbd></>, 'Redo'],
  [<Kbd key="h">H</Kbd>, 'Open a hint'],
  [<Kbd key="z">Z</Kbd>, 'Toggle Zen (can be disabled in settings)'],
  [<Kbd key="sp">Space</Kbd>, 'Pause or resume (when the board has focus)'],
  [<Kbd key="esc">Esc</Kbd>, 'Close the inspector or dialog, or exit Zen'],
];

export function HelpDialog() {
  const { dialog, openDialog } = useApp();
  return (
    <Dialog open={dialog === 'help'} onClose={() => openDialog(null)} title="Help" wide>
      <div className="grid gap-6 md:grid-cols-[1fr_1.2fr]">
        <section>
          <h3 className="label-instrument mb-2">Modules</h3>
          <dl className="space-y-2 text-sm">
            {[
              ['Play', 'Solve generated, daily, seeded or imported puzzles with explained hints.'],
              ['Analytics', 'Your solve history as measured, documented metrics.'],
              ['Information', 'How much uncertainty remains on a board, and where.'],
              ['Laboratory', 'Classical solvers traced step by step and benchmarked.'],
              ['Neural Lab', 'Learned models evaluated against exact solvers, in your browser.'],
              ['Review', 'Replay any session and see what a solver could prove at each move.'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="font-medium text-fg">{k}</dt>
                <dd className="text-fg-3">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-sm text-fg-3">
            Everything runs and is stored in this browser. The{' '}
            <a href={METHODOLOGY_URL} target="_blank" rel="noopener noreferrer" className="text-accent underline">
              methodology notes
            </a>{' '}
            on GitHub explain how puzzles are rated and metrics are defined.
          </p>
        </section>
        <section>
          <h3 className="label-instrument mb-2">Keyboard</h3>
          <table className="w-full text-sm">
            <tbody>
              {KEYS.map(([k, v], i) => (
                <tr key={i} className="border-b border-line last:border-b-0">
                  <td className="py-1.5 pr-3 whitespace-nowrap">{k}</td>
                  <td className="py-1.5 text-fg-2">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[13px] text-fg-3">Shortcuts are ignored while typing in a field or when a dialog is open.</p>
        </section>
      </div>
    </Dialog>
  );
}
