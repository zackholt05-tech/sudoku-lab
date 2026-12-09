import type { Metadata } from 'next';
import { LandingScreen } from '@/features/landing/LandingScreen';

export const metadata: Metadata = { title: { absolute: 'Sudoku Lab' } };

export default function LandingPage() {
  return <LandingScreen />;
}
