import type { ComponentType } from 'react';
import { IconAnalytics, IconInformation, IconLaboratory, IconNeural, IconPlay, IconReview } from '@/components/ui/icons';

export interface ModuleDef {
  id: 'play' | 'analytics' | 'information' | 'laboratory' | 'neural' | 'review';
  href: string;
  label: string;
  title: string;
  Icon: ComponentType<{ size?: number }>;
}

export const MODULES: readonly ModuleDef[] = [
  { id: 'play', href: '/', label: 'Play', title: 'Play', Icon: IconPlay },
  { id: 'analytics', href: '/analytics/', label: 'Analytics', title: 'Analytics', Icon: IconAnalytics },
  { id: 'information', href: '/information/', label: 'Information', title: 'Information', Icon: IconInformation },
  { id: 'laboratory', href: '/laboratory/', label: 'Laboratory', title: 'Laboratory', Icon: IconLaboratory },
  { id: 'neural', href: '/neural-lab/', label: 'Neural', title: 'Neural Lab', Icon: IconNeural },
  { id: 'review', href: '/review/', label: 'Review', title: 'Review', Icon: IconReview },
];

export function moduleForPath(pathname: string): ModuleDef | null {
  const p = pathname.endsWith('/') ? pathname : `${pathname}/`;
  if (p === '/') return MODULES[0];
  return MODULES.find((m) => m.href !== '/' && p.startsWith(m.href)) ?? null;
}
