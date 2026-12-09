import type { ComponentType } from 'react';
import { IconAbout, IconAnalytics, IconInformation, IconLaboratory, IconNeural, IconPlay, IconReview } from '@/components/ui/icons';

export interface ModuleDef {
  id: 'play' | 'analytics' | 'information' | 'laboratory' | 'neural' | 'review';
  href: string;
  label: string;
  title: string;
  Icon: ComponentType<{ size?: number }>;
}

export const MODULES: readonly ModuleDef[] = [
  { id: 'play', href: '/play/', label: 'Play', title: 'Play', Icon: IconPlay },
  { id: 'analytics', href: '/analytics/', label: 'Analytics', title: 'Analytics', Icon: IconAnalytics },
  { id: 'information', href: '/information/', label: 'Information', title: 'Information', Icon: IconInformation },
  { id: 'laboratory', href: '/laboratory/', label: 'Laboratory', title: 'Laboratory', Icon: IconLaboratory },
  { id: 'neural', href: '/neural-lab/', label: 'Neural', title: 'Neural Lab', Icon: IconNeural },
  { id: 'review', href: '/review/', label: 'Review', title: 'Review', Icon: IconReview },
];

/** The module a path belongs to; null for the landing page and unknown paths. */
export function moduleForPath(pathname: string): ModuleDef | null {
  const p = pathname.endsWith('/') ? pathname : `${pathname}/`;
  return MODULES.find((m) => p.startsWith(m.href)) ?? null;
}

/** The landing page renders its own chrome instead of the workstation shell. */
export const isLandingPath = (pathname: string): boolean => pathname === '/' || pathname === '';

/** The About page: listed after the modules in every navigation, but not a module itself. */
export const ABOUT = { href: '/about/', label: 'About', title: 'About', Icon: IconAbout } as const;

export const isAboutPath = (pathname: string): boolean => (pathname.endsWith('/') ? pathname : `${pathname}/`) === ABOUT.href;
