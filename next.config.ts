import { readFileSync } from 'node:fs';
import type { NextConfig } from 'next';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

const nextConfig: NextConfig = {
  // Fully static export: every feature runs in the browser, so the site can be
  // served from any static host with no server functions or paid services.
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  // Recorded with benchmark results so they say which version produced them.
  env: { APP_VERSION: version },
  // Pin the workspace root to this project so Turbopack ignores unrelated
  // lockfiles higher up the filesystem.
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
