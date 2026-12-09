# Difficulty rating (`rating-1`) and generation (`gen-2`)

## Rule

A puzzle is solved with the deduction engine (`deduce-1`) in canonical
technique order. The label follows the hardest technique tier the solve needed:

| Tier | Label | Techniques |
|---|---|---|
| 1 | Easy | Naked Single, Hidden Single |
| 2 | Medium | Pointing, Claiming, Naked Pair, Hidden Pair |
| 3 | Hard | Naked Triple, Hidden Triple, X-Wing |
| 4 | Expert | Swordfish, XY-Wing |

If the supported techniques stall, the puzzle **requires search under
rating-1** and gets no label. That is a statement about this technique set,
not about human solvability. Clue count is recorded but never affects the
label. The rating is implemented in `src/domain/deductions/rating.ts`.

## Generation

The generator builds a complete grid by seeded search, removes clues in a
seeded order while the solution stays unique, stops at a clue floor per target
(Easy 38, Medium 30, Hard 26, Expert 22), and rates the result. Only an exact
label match is accepted, so a generated puzzle is never mislabeled.

- **New game**: up to 2000 attempts or 2.5 s. On a miss, a puzzle from the
  rated bank is used instead and the game says so. The attempt cap equals the
  seeded cap, so a generated new game is reproduced exactly by its seed.
- **Seeded and daily puzzles**: up to 2000 attempts and no time limit, so every
  device produces the same puzzle.

## Measured distribution

Reproduce with:

```sh
npx tsx scripts/rating-distribution.ts 200 1 rating.json
BUDGET_MS=800 npx tsx scripts/rating-distribution.ts 200 1   # a device about 3× slower
```

Run on 2026-12-09: `gen-2` / `rating-1`, seeds 1 to 200 per target, new-game
budget (2.5 s or 2000 attempts), Node v24.18.0 on macOS (Apple M1 Pro).

| Target | Hit within budget | Median ms to hit | p90 ms | Max ms | Median attempts | Max attempts | Attempts rated |
|---|---|---|---|---|---|---|---|
| Easy | 200/200 (100%) | 0.3 | 0.4 | 7 | 1 | 2 | 201 |
| Medium | 200/200 (100%) | 8.3 | 25.0 | 44 | 18 | 97 | 4 739 |
| Hard | 200/200 (100%) | 196.4 | 604.5 | 1 689 | 217 | 1 771 | 58 608 |
| Expert | 200/200 (100%) | 29.6 | 93.3 | 207 | 15 | 118 | 4 473 |

How every dug attempt was rated, by clue floor:

| Target (floor) | Easy | Medium | Hard | Expert | Requires search |
|---|---|---|---|---|---|
| Easy (38) | 99.5% | 0.0% | 0.0% | 0.5% | 0.0% |
| Medium (30) | 84.6% | 4.2% | 0.2% | 2.0% | 9.0% |
| Hard (26) | 57.2% | 13.2% | 0.3% | 4.1% | 25.1% |
| Expert (22) | 42.4% | 18.0% | 0.6% | 4.5% | 34.5% |

Dug attempts whose logical path used a tier-3 technique, by outcome:

| Target | Attempts | Hard | Expert | Requires search |
|---|---|---|---|---|
| Medium | 102 | 8.8% | 32.4% | 58.8% |
| Hard | 3 099 | 6.5% | 18.8% | 74.7% |
| Expert | 339 | 8.0% | 15.3% | 76.7% |

With the budget cut to 800 ms, the Hard hit rate falls to 94.5% (189/200);
the other targets are unchanged. Under the earlier new-game cap of 1000
attempts, Hard reached 193/200 (96.5%) at 2.5 s; raising the cap to the seeded
cap removed those misses on this machine.

## Reading the results

- Labels are exact by construction; the measurement checks cost, not accuracy.
- A Hard label is rare. When a solve path reaches a tier-3 technique, it most
  often stalls (about 75% at the Hard floor) or goes on to need a tier-4
  technique (about 19%); only about 7% finish as Hard. About 1 in 300 dug
  puzzles is Hard, so Hard is the slowest target: a median of 0.2 s and up to
  1.7 s on this machine. On a device about three times slower, about 5.5% of
  Hard new games would reach the 2.5 s limit and use the rated bank, which
  Play announces.
- The bank holds 12 puzzles per label and is left unchanged: its picks are
  keyed by seed, so resizing it would change the fallback puzzle for existing
  seeds and dates.
- Lower clue floors raise the share that requires search, which is why the
  floors are not lower.
- A change to the tiers, the techniques or the floors changes `rating-1` or
  `gen-2`, and stored puzzles keep the version they were rated with.
