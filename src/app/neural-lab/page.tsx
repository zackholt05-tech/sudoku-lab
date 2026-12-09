import type { Metadata } from 'next';
import { NeuralScreen } from '@/features/neural/NeuralScreen';

export const metadata: Metadata = {
  title: 'Neural Lab',
  description: 'Small neural networks that read a Sudoku board, run in your browser and checked against exact solvers.',
};

export default function NeuralLabPage() {
  return <NeuralScreen />;
}
