/**
 * The Neural Lab's interactive half: a puzzle source and a model, both in
 * the URL (`?source=…&model=…`), shared by the workbench (one forward pass,
 * inspected cell by cell) and the search comparison (the same board solved
 * with and without the model). Session sources can start from the player's
 * board, which is flagged as outside the training distribution.
 */
'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ErrorState, LoadingState, Panel, SegmentedControl } from '@/components/ui/primitives';
import type { ModelEntry } from '@/ml/manifest';
import type { PuzzleSource } from '../sources/load';
import { SourceLoader } from '../sources/SourceLoader';
import { SourcePicker } from '../sources/SourcePicker';
import { type SourceSpec, parseSource, sourceKey, sourceParams } from '../sources/spec';
import { MODEL_IDS, POLICY_ID } from './data';
import { useManifest } from './models';
import { SectionHead } from './NeuralScreen';
import { SearchSection } from './SearchSection';
import { Workbench } from './Workbench';

const DEFAULT_SOURCE: SourceSpec = { kind: 'golden', id: 'rated-expert' };
const DEFAULT_MODEL = 'rrn-small';
const MODEL_ORDER: readonly string[] = [...MODEL_IDS, POLICY_ID];

export function Workspace() {
  const params = useSearchParams();
  const router = useRouter();
  const parsed = useMemo(() => parseSource(new URLSearchParams(params.toString()), DEFAULT_SOURCE), [params]);
  const spec = parsed.spec;
  const manifest = useManifest();
  const requested = params.get('model') ?? DEFAULT_MODEL;
  const modelId = MODEL_ORDER.includes(requested) ? requested : DEFAULT_MODEL;
  const href = (s: SourceSpec, model: string) => {
    const q = sourceParams(s);
    if (model !== DEFAULT_MODEL) q.set('model', model);
    return `/neural-lab/?${q.toString()}`;
  };
  const setModel = (id: string) => window.history.replaceState(null, '', href(spec, id));
  const replayHref = spec.kind === 'session' ? `/review/?session=${encodeURIComponent(spec.session)}${spec.event !== null ? `&event=${spec.event}` : ''}` : null;
  const models = manifest.status === 'ready' ? MODEL_ORDER.map((id) => manifest.manifest.models.find((m) => m.id === id)).filter((m): m is ModelEntry => !!m) : [];

  return (
    <>
      <section aria-labelledby="workbench" className="space-y-6">
        <SectionHead id="workbench" kicker="01 · Workbench" title="Any model, any board.">
          Pick a board and a model. One forward pass gives a probability for every digit in every empty cell; select a cell to see its distribution.
          Nothing is compared with the solution until you ask.
        </SectionHead>
        <Panel title="Board">
          <SourcePicker key={sourceKey(spec)} spec={spec} onOpen={(s) => router.push(`${href(s, modelId)}#workbench`, { scroll: false })} replayHref={replayHref} suite />
          {parsed.error ? (
            <p role="alert" className="mt-2 text-[12px] text-err">
              {parsed.error} Showing a suite puzzle instead.
            </p>
          ) : null}
        </Panel>
        {manifest.status === 'failed' ? (
          <ErrorState title="Models unavailable">{manifest.message}</ErrorState>
        ) : (
          <SourceLoader key={sourceKey(spec)} spec={spec}>
            {(load) =>
              load.status === 'loading' || manifest.status === 'loading' ? (
                <LoadingState label="Opening the board…" />
              ) : load.status === 'failed' ? (
                <ErrorState title={load.title}>{load.message}</ErrorState>
              ) : (
                <Loaded source={load.source} models={models} modelId={modelId} onModel={setModel} />
              )
            }
          </SourceLoader>
        )}
      </section>
    </>
  );
}

function Loaded({ source, models, modelId, onModel }: { source: PuzzleSource; models: ModelEntry[]; modelId: string; onModel: (id: string) => void }) {
  const [model, setModelState] = useState(modelId);
  const session = source.session;
  const step = session ? session.steps[session.initialStep] : null;
  const entries = useMemo(() => (step ? step.values.flatMap((v, i) => (v && !source.givens[i] ? [i] : [])) : []), [step, source.givens]);
  const [from, setFrom] = useState<'state' | 'givens'>(entries.length ? 'state' : 'givens');
  const input = from === 'state' && step ? step.values : source.givens;
  const playerCells = useMemo(() => new Set(from === 'state' ? entries : []), [from, entries]);
  const entry = models.find((m) => m.id === model) ?? models[0];
  const pick = (id: string) => {
    setModelState(id);
    onModel(id);
  };
  return (
    <div className="space-y-6">
      {session && step ? (
        <Panel title="Start from">
          <SegmentedControl
            size="sm"
            label="Board the model reads"
            value={from}
            options={[
              { value: 'state', label: `Board at ${step.label.split(' ')[0]}`, disabled: !entries.length },
              { value: 'givens', label: 'Givens only' },
            ]}
            onChange={setFrom}
          />
        </Panel>
      ) : null}
      {entry ? (
        <>
          <Workbench key={`${source.title}|${from}`} source={source} input={input} playerCells={playerCells} models={models} entry={entry} onModel={pick} />
          <SearchSection key={`search|${source.title}|${from}`} input={input} solution={source.solution} models={models} entry={entry} />
        </>
      ) : (
        <ErrorState title="Models unavailable">The model registry lists none of the published models.</ErrorState>
      )}
    </div>
  );
}
