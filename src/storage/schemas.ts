/**
 * Runtime validation for everything that crosses a trust boundary: records
 * read back from IndexedDB, imported JSON files and legacy localStorage.
 *
 * Shapes are validated here; semantic consistency (e.g. an event matching the
 * board it modifies) is enforced by replaying through the session reducer.
 * Unknown keys are stripped rather than trusted.
 */

import { z } from 'zod';
import { TECHNIQUES } from '@/domain/deductions/types';

const cell = z.int().min(0).max(80);
const value = z.int().min(0).max(9);
const digit = z.int().min(1).max(9);
const mask = z.int().min(0).max(0x1ff);
const board81 = z.string().regex(/^[0-9]{81}$/);
const nonNeg = z.number().min(0).max(1e12);

export const InterpretationSettingsSchema = z.object({
  errorMode: z.enum(['none', 'conflicts', 'correctness']),
  autoCandidates: z.boolean(),
  noteCleanup: z.boolean(),
  autoPause: z.boolean(),
});

const CellChangeSchema = z.object({
  cell,
  valueBefore: value,
  valueAfter: value,
  notesBefore: mask,
  notesAfter: mask,
});
const changes = z.array(CellChangeSchema).min(1).max(21);

const techniqueId = z.enum(TECHNIQUES.map((t) => t.id) as [string, ...string[]]);
const DeductionRefSchema = z.object({
  technique: techniqueId,
  stateHash: z.string().max(64),
  engineVersion: z.string().max(32),
  chainLength: z.int().min(1).max(200),
});

const base = {
  schemaVersion: z.literal(1),
  sessionId: z.string().regex(/^s-[0-9a-f]{16}$/),
  seq: z.int().min(0).max(1_000_000),
  elapsedActiveMs: nonNeg,
  wallTimeIso: z.string().max(40).optional(),
};

export const SolveEventSchema = z.discriminatedUnion('kind', [
  z.object({
    ...base,
    kind: z.literal('session_started'),
    puzzleId: z.string().max(40),
    settings: InterpretationSettingsSchema,
    importedState: z.object({ values: board81, notes: z.array(mask).length(81) }).optional(),
  }),
  z.object({ ...base, kind: z.literal('place'), cell, value: digit, previousValue: value, changes }),
  z.object({ ...base, kind: z.literal('erase'), cell, previousValue: value, changes }),
  z.object({
    ...base,
    kind: z.literal('note_toggle'),
    cell,
    digit,
    noteMaskBefore: mask,
    noteMaskAfter: mask,
    changes,
  }),
  z.object({
    ...base,
    kind: z.literal('hint_requested'),
    outcome: z.enum(['chain', 'stalled', 'invalid']),
    deduction: DeductionRefSchema.optional(),
    targetCell: cell.optional(),
  }),
  z.object({
    ...base,
    kind: z.literal('hint_applied'),
    cell,
    value: digit,
    previousValue: value,
    deduction: DeductionRefSchema,
    changes,
  }),
  z.object({ ...base, kind: z.literal('reveal_applied'), cell, value: digit, previousValue: value, changes }),
  z.object({ ...base, kind: z.literal('undo'), targetSeq: z.int().min(0) }),
  z.object({ ...base, kind: z.literal('redo'), targetSeq: z.int().min(0) }),
  z.object({ ...base, kind: z.literal('pause') }),
  z.object({ ...base, kind: z.literal('resume') }),
  z.object({ ...base, kind: z.literal('visibility_pause') }),
  z.object({ ...base, kind: z.literal('visibility_resume') }),
  z.object({
    ...base,
    kind: z.literal('setting_changed'),
    key: z.enum(['errorMode', 'autoCandidates', 'noteCleanup', 'autoPause']),
    from: z.union([z.boolean(), z.enum(['none', 'conflicts', 'correctness'])]),
    to: z.union([z.boolean(), z.enum(['none', 'conflicts', 'correctness'])]),
  }),
  z.object({
    ...base,
    kind: z.literal('checkpoint'),
    values: board81,
    notes: z.array(mask).length(81),
    stateHash: z.string().max(64),
  }),
  z.object({ ...base, kind: z.literal('session_completed') }),
  z.object({ ...base, kind: z.literal('session_abandoned'), reason: z.enum(['replaced', 'restarted', 'manual']) }),
]);

const label = z.enum(['easy', 'medium', 'hard', 'expert']);

const RatingSchema = z.object({
  version: z.literal('rating-1'),
  label: label.nullable(),
  requiresSearch: z.boolean(),
  hardestTier: z.int().min(0).max(4),
  hardestTechnique: techniqueId.nullable(),
  score: z.number().min(0).max(100_000),
  steps: z.int().min(0).max(10_000),
  techniqueCounts: z.record(z.string(), z.int().min(0)),
  clueCount: z.int().min(0).max(81),
});

export const PuzzleSnapshotSchema = z.object({
  id: z.string().max(40),
  givens: board81,
  solution: board81.nullable(),
  clueCount: z.int().min(0).max(81),
  origin: z.enum(['generated', 'bank', 'imported', 'fixture', 'legacy']),
  rating: RatingSchema.optional(),
  generator: z
    .object({ version: z.string().max(16), seed: z.int().min(0).max(0xffffffff), target: label.optional() })
    .optional(),
});

export const SessionRecordSchema = z.object({
  schemaVersion: z.literal(1),
  id: base.sessionId,
  puzzle: PuzzleSnapshotSchema,
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
  status: z.enum(['active', 'completed', 'abandoned']),
  elapsedActiveMs: nonNeg,
  lastSeq: z.int().min(-1),
  settingsAtStart: InterpretationSettingsSchema,
  assistance: z.object({
    hintRequests: z.int().min(0),
    hintsApplied: z.int().min(0),
    reveals: z.int().min(0),
    autoCandidatesUsed: z.boolean(),
    errorModes: z.array(z.enum(['none', 'conflicts', 'correctness'])).max(3),
  }),
  attempt: z.int().min(1),
  restartOf: base.sessionId.optional(),
  filled: z.int().min(0).max(81),
  versions: z.object({ engine: z.string().max(32), rating: z.string().max(32), events: z.int() }),
  legacy: z.object({ source: z.literal('sudoku-space'), note: z.string().max(400) }).optional(),
});

/** Versioned export bundle written by "Export data". */
export const EXPORT_FORMAT = 'sudoku-lab-export';
export const ExportBundleSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(1),
  exportedAt: z.string().max(40),
  sessions: z
    .array(z.object({ record: SessionRecordSchema, events: z.array(SolveEventSchema).max(50_000) }))
    .max(20_000),
});

export type ExportBundle = z.infer<typeof ExportBundleSchema>;
export { z };
