import type { NextConfig } from 'next';

/** Where the backend API server runs. Browser calls to /api/* are forwarded there. */
const API_URL = process.env.API_URL || 'http://localhost:4000';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // @dabaran/shared is published as TypeScript source inside this repo.
  transpilePackages: ['@dabaran/shared'],
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
