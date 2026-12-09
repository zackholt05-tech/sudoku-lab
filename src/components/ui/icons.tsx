/**
 * Original line icon set (24px grid, 1.5px stroke, square caps). Icons are
 * decorative by default; pass `title` to expose a label to assistive tech.
 */
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { title?: string; size?: number };

function Icon({ title, size = 18, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

/** Play: a 3×3 block with the active cell filled. */
export const IconPlay = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4" y="4" width="16" height="16" />
    <path d="M9.33 4v16M14.67 4v16M4 9.33h16M4 14.67h16" strokeWidth={1} />
    <rect x="10" y="10" width="4" height="4" fill="currentColor" stroke="none" />
  </Icon>
);

/** Analytics: baseline axis with measured bars and a reference tick. */
export const IconAnalytics = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 4v16h16" />
    <path d="M8 16v-4M12 16V8M16 16v-6" />
    <path d="M7 6h2" strokeWidth={1} />
  </Icon>
);

/** Information: a log curve over a bit lattice. */
export const IconInformation = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 19c3-9 7-13 16-14" />
    <path d="M4 19h16" strokeWidth={1} />
    <circle cx="8" cy="15.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="12" cy="10" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="16" cy="7" r="0.9" fill="currentColor" stroke="none" />
  </Icon>
);

/** Laboratory: a directed search trace with a backtrack branch. */
export const IconLaboratory = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 5h4v4H5zM15 5h4v4h-4zM10 15h4v4h-4z" />
    <path d="M9 7h6M7 9l5 6M17 9l-3 6" strokeWidth={1} />
  </Icon>
);

/** Neural Lab: message passing between nodes. */
export const IconNeural = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="6" cy="6" r="2" />
    <circle cx="18" cy="6" r="2" />
    <circle cx="6" cy="18" r="2" />
    <circle cx="18" cy="18" r="2" />
    <circle cx="12" cy="12" r="2.4" />
    <path d="M7.6 7.6l2.6 2.6M16.4 7.6l-2.6 2.6M7.6 16.4l2.6-2.6M16.4 16.4l-2.6-2.6" strokeWidth={1} />
  </Icon>
);

/** Review: a timeline with a playhead. */
export const IconReview = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 15h16" />
    <path d="M6 13v4M10 14v2M14 14v2M18 13v4" strokeWidth={1} />
    <path d="M12 5v14" />
    <path d="M10 5h4" />
  </Icon>
);

export const IconSettings = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <rect x="14" y="5" width="4" height="4" />
    <rect x="8" y="15" width="4" height="4" />
  </Icon>
);

export const IconHelp = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4" y="4" width="16" height="16" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7" />
    <path d="M12 16.5v.5" />
  </Icon>
);

export const IconSun = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" />
  </Icon>
);

export const IconMoon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" />
  </Icon>
);

export const IconUndo = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 6L4 10l4 4" />
    <path d="M4 10h10a5 5 0 0 1 0 10h-3" />
  </Icon>
);

export const IconRedo = (p: IconProps) => (
  <Icon {...p}>
    <path d="M16 6l4 4-4 4" />
    <path d="M20 10H10a5 5 0 0 0 0 10h3" />
  </Icon>
);

export const IconErase = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 5h11v14H9l-5-7z" />
    <path d="M12 9l5 6M17 9l-5 6" />
  </Icon>
);

export const IconNotes = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" strokeWidth={1} />
    <path d="M14 20l1-4 5-5 3 3-5 5z" />
  </Icon>
);

export const IconHint = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="7" />
    <circle cx="12" cy="12" r="2.5" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  </Icon>
);

export const IconPause = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 6v12M15 6v12" />
  </Icon>
);

export const IconResume = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 5l11 7-11 7z" />
  </Icon>
);

export const IconZen = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4" y="4" width="16" height="16" />
    <rect x="9" y="9" width="6" height="6" />
  </Icon>
);

export const IconClose = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

export const IconChevron = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 6l6 6-6 6" />
  </Icon>
);

export const IconRestart = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 12a7 7 0 1 0 2.1-5" />
    <path d="M5 4v4h4" />
  </Icon>
);

export const IconImport = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 4v11M8 11l4 4 4-4" />
    <path d="M4 15v5h16v-5" />
  </Icon>
);

export const IconExport = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 15V4M8 8l4-4 4 4" />
    <path d="M4 15v5h16v-5" />
  </Icon>
);

export const IconMusic = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 18V6l11-2v12" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
  </Icon>
);

/** Step one event back / forward: chevron against a bar. */
export const IconStepBack = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 6v12" />
    <path d="M17 6l-6 6 6 6" />
  </Icon>
);

export const IconStepForward = (p: IconProps) => (
  <Icon {...p}>
    <path d="M17 6v12" />
    <path d="M7 6l6 6-6 6" />
  </Icon>
);

/** Jump to the previous / next notable event: double chevron. */
export const IconJumpBack = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 6l-6 6 6 6M19 6l-6 6 6 6" />
  </Icon>
);

export const IconJumpForward = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 6l6 6-6 6M12 6l6 6-6 6" />
  </Icon>
);

/** About: a person, head over shoulders. */
export const IconAbout = (p: IconProps) => (
  <Icon {...p}>
    <rect x="8.5" y="4" width="7" height="7" />
    <path d="M5 20v-3.5A2.5 2.5 0 0 1 7.5 14h9a2.5 2.5 0 0 1 2.5 2.5V20" />
  </Icon>
);

/** Leaves the site: an arrow out of a box. */
export const IconExternal = (p: IconProps) => (
  <Icon {...p}>
    <path d="M14 4h6v6M20 4l-9 9" />
    <path d="M18 14v6H4V6h6" />
  </Icon>
);

/** Email: an envelope. */
export const IconMail = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="5.5" width="18" height="13" />
    <path d="M3 6.5l9 6.5 9-6.5" />
  </Icon>
);

/** Website: a globe with a meridian and two parallels. */
export const IconGlobe = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 3.5c-2.6 2.4-3.8 5.2-3.8 8.5s1.2 6.1 3.8 8.5c2.6-2.4 3.8-5.2 3.8-8.5s-1.2-6.1-3.8-8.5zM3.5 12h17" />
  </Icon>
);

/** LinkedIn: the "in" mark in a square, drawn in line. */
export const IconLinkedIn = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" />
    <path d="M8.25 10.5v6.5M12 17v-6.5M12 13.25c0-1.6 1.1-2.75 2.5-2.75s2.25 1 2.25 2.6V17" />
    <rect x="7.5" y="6.75" width="1.5" height="1.5" fill="currentColor" stroke="none" />
  </Icon>
);

/** GitHub: the GitHub mark (filled, as the mark is published). */
export const IconGitHub = (p: IconProps) => (
  <Icon {...p}>
    <path
      transform="translate(2 2) scale(1.25)"
      fill="currentColor"
      stroke="none"
      d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z"
    />
  </Icon>
);
