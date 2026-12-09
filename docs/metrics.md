# Metrics methodology (`metrics-1`)

Sudoku Lab derives every number in Analytics and Review from the event stream
recorded while you play. Nothing is sampled, estimated from other players, or
filled in when data is missing. This document defines each measure, states
which results are compared with which, and lists what the numbers do not mean.

The definitions are implemented in `src/domain/metrics/` and the replay model
in `src/domain/sessions/replay.ts`. A change to any definition gets a new
metrics version. Cached per-session metrics are stored with their version, the
last event they cover and the stall threshold, and are recomputed whenever any
of the three differs.

## Inputs

- **Session**: one attempt at one puzzle, with an append-only list of events
  numbered from 0 (`seq`). Each event carries the active time at which it
  happened (`elapsedActiveMs`) and, where available, the local wall-clock time.
- **Active time**: time the board was visible and unpaused. Manual pauses and
  hidden-tab periods do not count.
- **Meaningful actions**: `place`, `erase`, `note_toggle`, `hint_applied`,
  `reveal_applied`, `undo` and `redo`. Hint requests that were not applied,
  pauses, resumes, setting changes and checkpoints are recorded but are not
  actions.
- **Verified solution**: the unique solution stored with the puzzle. Checks
  "against the solution" are made after the fact; the player never saw them
  unless they asked for a check, hint or reveal.

Every session is replayed through the same reducer the game uses. A session
whose stream cannot be replayed is listed as unreadable with the reason, and is
excluded from every aggregate rather than approximated.

## Per-session measures

**Intervals.** The active timeline from 0 to the active time of the last event
is cut at every meaningful action. The opening interval (start to first action)
and the closing interval (last action to the end) are included, so the
intervals add up to the active time.

| Measure | Definition |
| --- | --- |
| Latency of an action | The interval that ends at it. Placement latency uses player `place` actions only; note and erase latencies are reported separately. |
| Stall count | Intervals longer than the threshold *T*. |
| Stall excess | Σ max(0, interval − *T*). It can never exceed the active time. |
| Interaction-time proxy | Active time − stall excess. A proxy for time spent interacting, not a measure of effort or thinking. |
| Mistake | A player placement whose digit differs from the verified solution. Undoing it later does not remove the mistake. |
| Conflict placement | A player placement that duplicates a digit already in its row, column or box at that moment. Reported apart from mistakes. |
| Accuracy | Correct player placements ÷ player placements. Hints, reveals, givens and automatic effects are excluded. Empty when there were no placements. |
| Manual note removals | `note_toggle` events that removed a note. |
| Automatic note cleanup | Notes removed from other cells as a side effect of a placement. Notes cleared from the filled cell itself are counted separately. Undo and redo are not removals. |
| Removal consistency | Manual removals whose digit is not the cell's solution digit. A retrospective indicator only; it does not show which method was used. |
| Legal candidate reduction | For each correct placement of *d*: empty peers whose legal candidates contained *d* (peer reduction), and the other legal candidates of the filled cell (filled-cell reduction). |
| Progression | Open cells holding their solution digit ÷ open cells. Each interval is attributed to the band at its start: opening (< ⅓), middle (< ⅔) or end. Decreases are counted as non-monotone steps. |

*T* defaults to 15 seconds and can be set between 3 and 600 seconds in
Settings. Exports record the value used.

## Which results are compared

Personal records, percentiles and "vs previous" changes use only results that
measure the same thing. A session is **eligible** when it is:

1. completed;
2. unassisted (no applied hints and no reveals; hint requests alone do not
   count as assistance);
3. the first attempt at that puzzle;
4. an engine-produced puzzle (`generated` or the rated `bank` catalogue), not an
   imported or migrated one; and
5. rated, so that it has a difficulty label.

Eligible sessions are grouped into **cohorts** by rating version and label, for
example `rating-1/hard`. Results are compared only within a cohort. Every
session, eligible or not, still appears in history, in the per-session views
and in Review, and the reason it was excluded is shown.

## Cross-session aggregates

- **Descriptive statistics.** Quantiles use linear interpolation between order
  statistics (Hyndman–Fan type 7). The standard deviation is the sample SD
  (n − 1). The coefficient of variation is SD ÷ mean.
- **Small samples.** Any estimate based on fewer than 10 results is labelled
  *exploratory*. Sample sizes are always shown next to the estimate.
- **Personal best.** The fastest active time in a cohort. Ties are all listed.
- **Rolling median.** At each result, the median of the last *N* results
  (*N* = 5, 10 or 20), shorter at the start of the series.
- **Change vs previous.** The median of the last *N* results compared with the
  median of the *N* before them. It needs 2*N* results and is not shown
  otherwise.
- **Personal percentile.** 100 × (slower + ½ × equal) ÷ *N*, against your
  earlier eligible results in the same cohort. Higher means faster. Ties count
  half.
- **Cells.** For each cell, an *opportunity* is a session in which the cell was
  open. Latency is the median placement latency at the cell, across all
  placements. Fill order is the median first-fill position, scaled to 0–1 within
  each session. Actions (placements and erasures) and mistakes are given per
  opportunity. Cells without opportunities are shown hatched, not as zero.
- **Rows, columns and boxes.** Placements per opportunity, median placement
  latency, and mistakes per placement across the unit's open cells.
- **Puzzle characteristics.** Active time against clue count, rating score,
  rating steps or initial candidate count, for eligible completions only. The
  Spearman rank correlation (average ranks for ties) is shown with *n*, and only
  when there are at least 3 results with variation. It describes association in
  your own history, not cause.

## Review

Review rebuilds the board at every event from the puzzle and the event stream
alone, independent of any game in progress. A unit test checks that the
reconstructed state after every event matches a fresh replay of that prefix.

- **Observed** facts are what the event recorded: kind, cell, digit, note
  changes, the hint or reveal applied, the target of an undo or redo, automatic
  note cleanup, and the active-time gap before the action.
- **Retrospective checks** compare the board with the verified solution after
  the fact: whether a placement matches, whether it conflicts with a peer, how
  much of the gap exceeded *T*, and how many open cells hold their solution
  digit. They do not show how a move was found.
- **Notable events** are incorrect placements, hints, reveals, undos, pauses,
  gaps longer than *T*, and the end of the session.
- **Playback** waits for each event's active-time gap divided by the speed, with
  a 60 ms floor and a 1.5 s ceiling. Long gaps are therefore shortened, and the
  player says so.

## Review analysis (`review-1`)

For the board immediately before each recorded action, the deduction engine
(`deduce-1`) lists every supported deduction available from the local legal
candidates, and runs the canonical logical solve to a fixpoint. The player's
own notes are not used. The analysis is implemented in
`src/domain/analysis/retrospective.ts` and runs in a worker; it can be stopped
and resumed, and its results are cached by puzzle and board.

- **Validity first.** A board with a duplicate digit, a cell with no candidate,
  or no completion gets no deductions at all, and actions on it are reported as
  made on an invalid board.
- **Placements** are classified as: different from the verified solution;
  placed by a single deduction available on that board; proven within *n*
  steps of the canonical solve from that board (with the techniques used); or
  correct but not proven by the supported techniques at that state.
- **Note removals** are classified as: excluded by a placed peer; proven by a
  single deduction; proven within *n* steps; consistent with the solution but
  not proven at that state; or the removal of the cell's solution digit.
- **Note additions, erases, undos and redos** are observed only. **Hints and
  reveals** are marked as assisted.
- **Opportunities** are the deductions open before the action, ranked by
  technique tier, then the engine's canonical technique order, then candidate
  reduction (largest first), then the lowest affected cell. Candidate
  reduction counts the candidates a deduction would remove, including, for a
  placement, the cell's other candidates and the empty peers that still had
  the digit. A larger reduction is not necessarily a better move for a person,
  and an opportunity that was not taken is not a mistake.
- **Long gaps** are intervals of active time longer than *T* before an action,
  reported with the opportunities that were open at their start.
- **Evidence** for a deduction highlights its pattern cells, the candidates it
  removes and the digits it places, on the board before the action with local
  legal candidates shown.

The analysis shows what was provable on the board, not how the player found a
move.

## Exports

- **Analytics CSV**: one row per session in the current filter, with
  `metrics_version` and `stall_threshold_ms` on every row. Text that a
  spreadsheet would read as a formula is prefixed with an apostrophe.
- **Analytics JSON** (`sudoku-lab-analytics`): the filter, the cohort summaries
  and the per-session rows, with the metrics version and threshold.
- **Session trace** (from Review): an importable `sudoku-lab-export` bundle for
  that session with an added `summary` (metrics version, threshold and the
  computed metrics) and, once computed, an `analysis` block (engine and
  analysis versions, whether it is complete, the summary and every action's
  classification). On import, both are ignored and the session is verified by
  replaying its events.

## Charts

- Duration axes use clock-friendly steps (1 s up to 2 h) so that ticks land on
  round times.
- Magnitude (heatmaps) uses a single blue hue: darker for larger values on the
  light theme and lighter on the dark theme, with a stepped legend.
- Difficulty uses an ordered teal ramp, always paired with a marker shape
  (circle, square, triangle, diamond) so it never depends on colour alone.
- The error colour is reserved for mistakes.
- Every chart has a table view, keyboard navigation and tooltips that lead with
  the value.

## What these numbers do not mean

- Event timing measures when the board changed, not what you were thinking. A
  long gap may be careful reasoning, a distraction or a phone call.
- "Correct" means agreement with the verified solution, not that the move was
  logically forced at that moment. A guess that happens to be right counts as
  correct.
- Comparisons are with your own earlier results on this device, never with
  other players.
- Cohorts can be small. Treat exploratory estimates as descriptions, not trends.
