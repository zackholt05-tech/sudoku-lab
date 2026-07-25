import type { Metadata, Viewport } from 'next';
import { Space_Grotesk } from 'next/font/google';
import './globals.css';

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-space',
  weight: ['400', '500', '600', '700'],
});

export const metadata: Metadata = {
  title: 'Sudoku Space — a deep-space sudoku',
  description:
    'A sleek, futuristic Sudoku set in deep space — easy to extreme puzzles, pencil marks, hints, a daily challenge, and an original synth soundtrack.',
};

export const viewport: Viewport = {
  themeColor: '#05060e',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={spaceGrotesk.variable}>
      <body>{children}</body>
    </html>
  );
}
