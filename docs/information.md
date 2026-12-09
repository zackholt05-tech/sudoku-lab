# Information methodology (`info-1`)

The Information module shows how much candidate uncertainty is left on a board
and where it sits. It reads a board state and never writes to storage or to the
game in progress. The definitions are implemented in
`src/domain/candidates/information.ts`.

## Sources

- **Current game**: the game in progress as last saved, read-only.
- **Stored session**: any recorded session, at any event. Opened from Review
  with *Open in Information*; the selected event is kept in the URL.
- **Seed**: the puzzle the generator produces for a seed and target label.
- **Paste**: an 81-character puzzle (digits, with `0` or `.` for empty cells).
- **Fixtures**: an empty board, a solved board, a classic 30-clue puzzle, an
  Expert puzzle from the rated bank, a board with a duplicate digit, and a
  board that breaks no rule but has no completion.

Each source is a URL (`/information/?source=…`), so a view can be linked. A
malformed link falls back to the classic fixture with a message.

## Definitions

For an unresolved cell *i*:

- **k<sub>i</sub>** is the number of candidates in the basis (below).
- **h<sub>i</sub> = log<sub>2</sub> k<sub>i</sub>** bits. It is the entropy of
  a uniform choice among the cell's candidates. A resolved cell has h = 0.
  The maximum is log<sub>2</sub> 9 ≈ 3.17 bits.
- **U = Σ h<sub>i</sub>** over unresolved cells, and **Σk** is the candidate
  total. An empty board has Σk = 729 and U = 81 · log<sub>2</sub> 9 ≈ 256.76
  bits.
- **Mean h** is U divided by the number of unresolved cells.

U is a **marginal candidate-uncertainty proxy**. It treats each cell on its own
and ignores how cells constrain each other, so it is not the entropy of the
solution and not a count of completions. A puzzle with a unique solution still
has U > 0 until the candidates are reduced.

### Candidate bases

- **Local legal candidates** (default): digits not already placed in the
  cell's row, column or box. This is the basis for timelines of recorded
  events, Review overlays and exports.
- **Logical candidates**: the legal candidates after the supported deductions
  (engine `deduce-1`) are applied to a fixpoint. Computed only for valid,
  unsolved states. *Logical U* and the *reductions* layer (legal k − logical
  k) use this basis.
- **Logical solve timeline**: the candidate state of the canonical logical
  solve, step by step: legal candidates minus every elimination so far.
- **Player notes**: shown as a layer for stored sessions, exactly as recorded,
  and never used to compute U.

## Validity

Every state is checked before its numbers are interpreted:

| Status | Meaning | U and mean h |
|---|---|---|
| Valid | No rule is broken and a completion exists | shown |
| Solved | Every cell is filled and no rule is broken | shown (0) |
| Contradiction | A unit repeats a digit, or an empty cell has no candidate | withheld |
| No completion | No rule is broken, but no completion exists (a placed digit differs from the verified solution, or a bounded search finds none) | withheld |
| Not verified | The bounded search hit its limit | withheld |

"Withheld" covers every sum of h: the board's U and mean h, the per-unit
values, the cell's share of U, the Review overlay total and the exports.
Counts (unresolved cells, Σk, k) and each cell's own h stay visible.

A cell with a duplicate is marked as a conflict; an empty cell with no
candidate is hatched. Timelines hatch intervals that have no valid
interpretation instead of drawing a value there.

## Views

- **Board layers**: uncertainty h, candidate count k, logical candidates,
  reductions, the player's notes (sessions only) and plain values.
- **Cell inspector**: candidates in each basis, k, h with its formula, the
  cell's share of U, its row, column and box totals, and its placed peers.
- **Timeline**: U and Σk over recorded events or over the logical solve, as two
  stacked step charts sharing one step axis. Erasing, undoing and mistakes can
  raise U, so the line is not forced to fall.
- **Units**: U per row, column and box on a fixed 0 to 9 · log<sub>2</sub> 9
  scale. Each family covers every cell once, so each family's totals equal the
  board's.
- **Constraint graph**: 81 cells; two cells are joined when they share a row,
  column or box. That gives 810 unique edges (324 row, 324 column and 324 box
  relations; 162 pairs share two relations) and 20 neighbours per cell.

## Colour scales

Fixed scales, so the same colour means the same value on every board:

- h: seven steps over 0 to log<sub>2</sub> 9, step = ⌊7 · h / log<sub>2</sub> 9⌋.
- k: seven steps over 1 to 9, step = round(6 · (k − 1) / 8).
- Reductions: seven steps over 0 to 8, step = round(6 · r / 8).

Resolved cells are unfilled and contradictions use the hatched error pattern,
so neither depends on colour alone. Candidate digits switch between light and
dark ink at fixed steps per theme to keep their contrast.

## Exports

- **JSON** (`sudoku-lab-information`): the source, the selected step, the
  basis, versions, the validity, the totals, every cell and every timeline
  point.
- **Cells CSV**: one row per cell with status, value, candidate masks in each
  basis, k and h.
- **Timeline CSV**: one row per step with unresolved cells, Σk, U and validity.

For a state without a valid interpretation, U and mean h are `null` in JSON
and empty in CSV; counts, k and per-cell h are still exported.

## What these numbers do not mean

- U does not measure how hard a puzzle is to solve or how long it will take.
- A drop in U shows that candidates were removed from the basis, not that the
  player knew those removals.
- Logical candidates come from the supported technique set. A puzzle that
  stalls under `deduce-1` may still be solvable by other methods.
