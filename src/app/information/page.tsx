import type { Metadata } from 'next';
import { InformationScreen } from '@/features/information/InformationScreen';

export const metadata: Metadata = { title: 'Information' };

export default function InformationPage() {
  return <InformationScreen />;
}
