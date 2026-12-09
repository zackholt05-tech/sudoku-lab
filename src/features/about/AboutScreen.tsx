/**
 * About: who made Sudoku Lab and why. A centered editorial column in four
 * numbered sections (the creator with a portrait, the hobby, the motivation,
 * contact links).
 * The copy is the creator's own and is reproduced as written; nothing here
 * reads or writes game state, so visiting mid-game leaves the session as it
 * was.
 */
import type { ComponentType, ReactNode } from 'react';
import { IconExternal, IconGitHub, IconGlobe, IconLinkedIn, IconMail } from '@/components/ui/icons';

interface Contact {
  label: string;
  href: string;
  /** Shown under the label: where the link goes. */
  shown: string;
  Icon: ComponentType<{ size?: number }>;
}

const CONTACTS: readonly Contact[] = [
  { label: 'GitHub', href: 'https://github.com/zackholt05-tech', shown: 'github.com/zackholt05-tech', Icon: IconGitHub },
  { label: 'Personal Website', href: 'https://zackaryholt.vercel.app', shown: 'zackaryholt.vercel.app', Icon: IconGlobe },
  { label: 'Email', href: 'mailto:zackholt05@gmail.com', shown: 'zackholt05@gmail.com', Icon: IconMail },
  { label: 'LinkedIn', href: 'https://www.linkedin.com/in/zackary-holt/', shown: 'linkedin.com/in/zackary-holt', Icon: IconLinkedIn },
];

export function AboutScreen() {
  return (
    <article className="mx-auto w-full max-w-[920px] px-5 pt-14 pb-24 md:px-8 md:pt-20 lg:pt-24">
      <header className="pb-14 md:pb-20">
        <p className="lab-rise font-mono text-[12px] text-fg-3" style={{ animationDelay: '0ms' }}>
          About
        </p>
        <h1 className="lab-rise mt-5 font-display text-[clamp(44px,7.2vw,88px)] leading-[0.95] font-medium tracking-[-0.035em]" style={{ animationDelay: '80ms' }}>
          Behind the <span className="metal-text pb-[0.08em]">Lab</span>
        </h1>
        <span className="lab-rule metal-brushed mt-8 block h-[3px] w-24" style={{ animationDelay: '260ms' }} aria-hidden />
        <p className="lab-rise mt-8 max-w-[36rem] text-[clamp(18px,2vw,21px)] leading-relaxed text-fg-2" style={{ animationDelay: '320ms' }}>
          A lifelong pursuit of logic meets an interest in computational intelligence.
        </p>
      </header>

      <Section n="01" title="About the Creator" id="creator">
        <div className="relative border border-line bg-panel px-6 py-7 md:px-8 md:py-9">
          <span aria-hidden className="metal-brushed absolute inset-x-0 -top-px h-[2px]" />
          <div className="grid gap-7 sm:grid-cols-[200px_minmax(0,1fr)] sm:items-center md:gap-9">
            <CreatorPortrait />
            <div className="min-w-0">
              <p className="metal-text font-display text-[clamp(30px,4vw,44px)] leading-none font-medium tracking-[-0.025em]">
                <strong className="font-medium">Zackary Holt</strong>
              </p>
              <p className="mt-6 text-[16px] leading-[1.75] text-fg-2">
                I am a student at the University of Virginia with an academic focus on analytics and artificial intelligence. My interests center on machine
                learning, predictive algorithms, neural architectures, and the development of intelligent computational systems.
              </p>
            </div>
          </div>
        </div>
      </Section>

      <Section n="02" title="A Lifelong Fascination with Sudoku" id="sudoku">
        <Prose>
          <p>
            I started solving Sudoku puzzles when I was four years old. What began as a childhood fascination with numbers and patterns developed into a lifelong
            hobby and a deep appreciation for logical problem-solving. To this day, Sudoku remains part of my daily routine.
          </p>
          <p>
            Sudoku Lab originated from a simple desire to build my own Sudoku platform, one that I could return to every day and continually refine around the way
            I enjoy solving puzzles.
          </p>
        </Prose>
      </Section>

      <Section n="03" title="The Motivation Behind Sudoku Lab" id="motivation">
        <Prose>
          <p>
            As my interests in machine learning, predictive algorithms, and computational reasoning developed, I recognized an opportunity to merge these passions
            with one of my favorite hobbies.
          </p>
          <p>
            I wanted to create something that went beyond the traditional Sudoku experience. Sudoku Lab explores the underlying mechanics of problem-solving through
            quantitative performance analytics, information theory, classical constraint-solving algorithms, and experimental neural architectures.
          </p>
          <p>
            At its core, Sudoku Lab is both a personal passion project and a computational playground: an environment for exploring how humans and machines approach
            the same logical problem through fundamentally different methods.
          </p>
        </Prose>
      </Section>

      <Section n="04" title="Connect" id="connect" last>
        <ul className="grid gap-3 sm:grid-cols-2">
          {CONTACTS.map((c) => (
            <li key={c.label}>
              <ContactLink contact={c} />
            </li>
          ))}
        </ul>
      </Section>
    </article>
  );
}

/** Displayed width: 200 px beside the text from the sm breakpoint, up to 320 px stacked above it on phones. */
const PORTRAIT_SIZES = '(min-width: 640px) 200px, 320px';

/**
 * The creator's portrait. AVIF with a WebP fallback, each at 480 and 960 px
 * square, so the browser downloads the smallest file that stays sharp at the
 * displayed size and pixel density. The files were exported from the original
 * photo with all camera metadata, location included, removed.
 */
function CreatorPortrait() {
  return (
    <picture className="block aspect-square w-full max-w-[320px] overflow-hidden border border-line bg-elevated">
      <source type="image/avif" srcSet="/images/creator-480.avif 480w, /images/creator-960.avif 960w" sizes={PORTRAIT_SIZES} />
      <img
        src="/images/creator-480.webp"
        srcSet="/images/creator-480.webp 480w, /images/creator-960.webp 960w"
        sizes={PORTRAIT_SIZES}
        width={480}
        height={480}
        decoding="async"
        alt="Zackary Holt on a backyard deck, holding a small dog"
        className="block size-full object-cover"
      />
    </picture>
  );
}

function Section({ n, title, id, last, children }: { n: string; title: string; id: string; last?: boolean; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-h`} className={last ? 'border-t border-line pt-12 md:pt-16' : 'border-t border-line py-12 md:py-16'}>
      <div className="grid gap-6 md:grid-cols-[96px_minmax(0,1fr)] md:gap-8">
        <span className="font-mono text-[12px] leading-[2.2] text-fg-3 num-tabular">{n}</span>
        <div className="min-w-0">
          <h2 id={`${id}-h`} className="font-display text-[clamp(24px,2.8vw,32px)] leading-[1.15] font-medium tracking-[-0.02em] text-fg">
            {title}
          </h2>
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </section>
  );
}

function Prose({ children }: { children: ReactNode }) {
  return <div className="max-w-[64ch] space-y-5 text-[16px] leading-[1.75] text-fg-2">{children}</div>;
}

function ContactLink({ contact: { label, href, shown, Icon } }: { contact: Contact }) {
  const web = href.startsWith('http');
  return (
    <a
      href={href}
      {...(web ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      className="group flex items-center gap-4 border border-line bg-panel px-4 py-4 transition-colors hover:border-line-strong hover:bg-elevated md:px-5"
    >
      <span aria-hidden className="flex size-11 shrink-0 items-center justify-center border border-line text-fg-2 transition-colors group-hover:border-line-strong group-hover:text-fg">
        <Icon size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-[15px] font-medium text-fg">{label}</span>
        <span className="mt-1 block truncate font-mono text-[12px] text-fg-3">{shown}</span>
      </span>
      <span aria-hidden className="shrink-0 text-fg-3 transition-colors group-hover:text-accent">
        <IconExternal size={16} />
      </span>
      <span className="sr-only">{web ? '(opens in a new tab)' : '(opens your email app)'}</span>
    </a>
  );
}
