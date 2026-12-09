import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { AppShell } from '@/components/shell/AppShell';
import { PREFS_KEY } from '@/storage/prefs';
import './globals.css';

const geom = localFont({
  src: './fonts/Geom-Variable.woff2',
  weight: '300 900',
  variable: '--font-geom',
  display: 'swap',
  adjustFontFallback: 'Arial',
});

const grotesk = localFont({
  src: './fonts/SpaceGrotesk-Variable.woff2',
  weight: '300 700',
  variable: '--font-grotesk',
  display: 'swap',
  adjustFontFallback: 'Arial',
});

const mono = localFont({
  src: [
    { path: './fonts/SpaceMono-Regular.woff2', weight: '400', style: 'normal' },
    { path: './fonts/SpaceMono-Bold.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-spacemono',
  display: 'swap',
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: { default: 'Sudoku Lab', template: '%s · Sudoku Lab' },
  description:
    'A local-first Sudoku research workstation: explained play, solve analytics, information measures, traced classical solvers and in-browser neural models.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#101112' },
    { media: '(prefers-color-scheme: light)', color: '#f3f3f1' },
  ],
};

// Applies the saved theme before first paint (dark on first launch).
const themeScript = `(function(){try{var p=JSON.parse(localStorage.getItem(${JSON.stringify(PREFS_KEY)})||'{}');var t=p.theme;if(t==='system'){t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}document.documentElement.dataset.theme=t==='light'?'light':'dark'}catch(e){document.documentElement.dataset.theme='dark'}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning className={`${geom.variable} ${grotesk.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
