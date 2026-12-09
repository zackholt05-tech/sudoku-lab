/**
 * Neural Lab, before it ships: a holding page so the module's menu entry
 * leads somewhere real while the models train. It states what the module
 * will do and shows no results, since none exist yet. Replace it with the
 * module itself once training is done.
 */
import Link from 'next/link';
import { MetallicLink } from '@/components/fx/MetallicButton';
import { IconNeural } from '@/components/ui/icons';

export function NeuralPlaceholder() {
  return (
    <section aria-labelledby="neural-h" className="mx-auto w-full max-w-[920px] px-5 pt-14 pb-24 md:px-8 md:pt-20 lg:pt-24">
      <div className="lab-rise flex items-center gap-4" style={{ animationDelay: '0ms' }}>
        <span className="text-accent">
          <IconNeural size={28} />
        </span>
        <span className="border border-line-strong px-2 py-0.5 font-display text-[12px] font-medium text-fg-2">In training</span>
      </div>
      <h1 id="neural-h" className="lab-rise mt-7 font-display text-[clamp(44px,7.2vw,88px)] leading-[0.95] font-medium tracking-[-0.035em]" style={{ animationDelay: '80ms' }}>
        Neural <span className="metal-text pb-[0.08em]">Lab</span>
      </h1>
      <span className="lab-rule metal-brushed mt-8 block h-[3px] w-24" style={{ animationDelay: '260ms' }} aria-hidden />
      <div className="lab-rise mt-8 max-w-[40rem] space-y-5 text-[17px] leading-relaxed text-fg-2" style={{ animationDelay: '320ms' }}>
        <p>
          Graph, recurrent and transformer models, trained on a fixed corpus of puzzles, will run here in your browser and be compared with the classical
          solvers on the same boards.
        </p>
        <p>The models are still in training. This module opens when training is finished.</p>
      </div>
      <div className="lab-rise mt-10 flex flex-wrap items-center gap-3" style={{ animationDelay: '420ms' }}>
        <MetallicLink href="/laboratory/">Open the laboratory</MetallicLink>
        <Link
          href="/play/"
          className="inline-flex h-11 items-center border border-line-strong px-5 text-[15px] font-medium text-fg transition-colors hover:border-fg-3 hover:bg-elevated"
        >
          Start playing
        </Link>
      </div>
    </section>
  );
}
