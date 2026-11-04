import type { NextConfig } from 'next';

/**
 * Where the backend API server runs. Browser calls to /api/* are forwarded there.
 * Tolerates values pasted into hosting dashboards: adds a missing https://, and strips a
 * trailing slash or a pasted /api or /api/health path.
 */
function resolveApiUrl(raw: string | undefined): string {
  let url = (raw || 'http://localhost:4000').trim().replace(/^["']|["']$/g, '');
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replace(/\/+$/, '').replace(/\/api(\/health)?$/i, '');
  new URL(url); // throws a clear error at build time if it is still not a valid URL
  return url;
}

const API_URL = resolveApiUrl(process.env.API_URL);
console.log(`[next.config] /api/* → ${API_URL}/api/*`);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // @dabaran/shared is published as TypeScript source inside this repo.
  transpilePackages: ['@dabaran/shared'],
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
