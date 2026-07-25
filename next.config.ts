import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Pin the workspace root to this project so Turbopack ignores unrelated
  // lockfiles higher up the filesystem.
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
