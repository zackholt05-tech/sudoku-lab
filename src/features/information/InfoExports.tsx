/** Download buttons for the selected state (JSON, CSV) and the timeline (CSV). */
'use client';

import { Button } from '@/components/ui/primitives';
import { downloadText } from '@/lib/download';
import type { LoadedSource, Timeline } from './sources';
import { type InfoView, informationJson, stateCsv, timelineCsv } from './view';

export function InfoExports({ source, timeline, index, view }: { source: LoadedSource; timeline: Timeline; index: number; view: InfoView }) {
  const base = `sudoku-lab-information-${source.spec.kind}-${index}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="ghost" onClick={() => downloadText(JSON.stringify(informationJson(source, timeline, index, view), null, 2), `${base}.json`, 'application/json')}>
        State and timeline (JSON)
      </Button>
      <Button size="sm" variant="ghost" onClick={() => downloadText(stateCsv(view), `${base}-cells.csv`, 'text/csv')}>
        Cells (CSV)
      </Button>
      <Button size="sm" variant="ghost" onClick={() => downloadText(timelineCsv(timeline), `${base}-timeline.csv`, 'text/csv')}>
        Timeline (CSV)
      </Button>
      <span className="text-[11px] text-fg-3">Exports include the source, the step, the candidate basis and the version labels.</span>
    </div>
  );
}
