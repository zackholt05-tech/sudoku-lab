import type { Metadata } from 'next';
import { LaboratoryScreen } from '@/features/laboratory/LaboratoryScreen';

export const metadata: Metadata = { title: 'Laboratory' };

export default function LaboratoryPage() {
  return <LaboratoryScreen />;
}
