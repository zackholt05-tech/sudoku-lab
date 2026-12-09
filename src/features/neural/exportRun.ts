/**
 * Download a workbench run as JSON: the model (id, version, SHA-256), the
 * runtime, the board it read and, for every cell, the decoded digit,
 * confidence, entropy and full distribution.
 */
import { type Board, cellLabel, encodeBoard } from '@/domain/sudoku/core';
import type { Decoded, ScoreMode } from '@/ml/decode';
import type { ModelEntry } from '@/ml/manifest';
import type { PuzzleSource } from '../sources/load';
import { useNeural } from './models';

export function exportRun({ source, input, entry, mode, round, decoded, ms }: { source: PuzzleSource; input: Board; entry: ModelEntry; mode: ScoreMode; round: number | null; decoded: Decoded; ms: number }): void {
  const data = {
    format: 'neural-lab-run-1',
    exportedAt: new Date().toISOString(),
    model: { id: entry.id, title: entry.title, version: entry.version, sha256: entry.sha256, plan: entry.training.plan },
    runtime: useNeural.getState().runtimeVersion,
    source: { title: source.title, givens: encodeBoard(source.givens) },
    input: encodeBoard(input),
    output: { mode, round: round === null ? 'final' : round + 1, forwardPassMs: Number(ms.toFixed(3)) },
    cells: Array.from({ length: 81 }, (_, i) => ({
      cell: cellLabel(i),
      input: input[i] || null,
      digit: decoded.digit[i],
      confidence: Number(decoded.confidence[i].toFixed(6)),
      entropyBits: Number(decoded.entropy[i].toFixed(6)),
      probabilities: Array.from(decoded.probs.subarray(i * 9, i * 9 + 9), (p) => Number(p.toFixed(6))),
    })),
  };
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(data, null, 1)}\n`], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `neural-lab-${entry.id}-${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
