/** Plain-language names of recorded event kinds (Review, Information). */

import type { SolveEvent } from './events';

export const EVENT_TEXT: Record<SolveEvent['kind'], string> = {
  session_started: 'Session started',
  place: 'Placed a digit',
  erase: 'Erased a cell',
  note_toggle: 'Toggled a note',
  hint_requested: 'Requested a hint',
  hint_applied: 'Applied a hint',
  reveal_applied: 'Revealed a cell',
  undo: 'Undo',
  redo: 'Redo',
  pause: 'Paused',
  resume: 'Resumed',
  visibility_pause: 'Paused (tab hidden)',
  visibility_resume: 'Resumed (tab visible)',
  setting_changed: 'Changed a setting',
  checkpoint: 'Checkpoint saved',
  session_completed: 'Completed',
  session_abandoned: 'Abandoned',
};
