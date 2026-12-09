import type { Metadata } from 'next';
import { NeuralPlaceholder } from '@/features/neural/NeuralPlaceholder';

export const metadata: Metadata = { title: 'Neural Lab' };

export default function NeuralLabPage() {
  return <NeuralPlaceholder />;
}
