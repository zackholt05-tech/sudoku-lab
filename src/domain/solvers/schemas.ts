/**
 * Runtime validation for Laboratory data crossing a boundary: requests into
 * the solver worker and benchmark specifications.
 */

import { z } from 'zod';

const board = z.string().regex(/^[0-9]{81}$/, 'A board is 81 digits 0–9.');

export const SolverConfigSchema = z.object({
  algorithmId: z.string().min(1),
  options: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])),
  seed: z.number().int().min(0).max(0xffffffff),
  budget: z.object({
    maxNodes: z.number().int().positive().optional(),
    maxMs: z.number().positive().max(600_000),
    maxTraceEvents: z.number().int().min(0).max(2_000_000).optional(),
  }),
});

export const SolveRequestSchema = z.object({
  givens: board,
  config: SolverConfigSchema,
  trace: z.boolean(),
  treeNodes: z.number().int().min(0).max(20_000).optional(),
});

export const BenchmarkSpecSchema = z.object({
  puzzles: z.array(z.object({ id: z.string().min(1), label: z.string(), givens: board, rating: z.string().nullable().optional(), source: z.string().max(200).optional() })).min(1).max(200),
  configs: z.array(SolverConfigSchema).min(1).max(12),
  warmups: z.number().int().min(0).max(20),
  repeats: z.number().int().min(1).max(200),
  seed: z.number().int().min(0).max(0xffffffff),
  batch: z.number().int().min(1).max(1000).optional(),
});

export type SolveRequest = z.infer<typeof SolveRequestSchema>;
