import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { NextConfig } from 'next';

const isDevelopment = process.env.NODE_ENV === 'development';

/**
 * Security headers are framework-level per Architecture.md §13.
 *
 * `script-src` needs 'unsafe-inline' for Next's bootstrap scripts. It additionally needs
 * 'unsafe-eval' in development, where the dev client and React Refresh evaluate code as
 * strings — without it no client component hydrates and the console silently becomes
 * read-only. Production builds need neither, so the relaxation is scoped to development
 * rather than applied everywhere for convenience.
 */
const scriptSrc = isDevelopment
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self' data:",
      // The dev server pushes hot updates over a websocket.
      isDevelopment ? "connect-src 'self' ws: wss:" : "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
];

const nextConfig: NextConfig = {
  // Pinned so Next does not infer a workspace root from an unrelated lockfile
  // higher up the filesystem.
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
  reactStrictMode: true,
  poweredByHeader: false,
  typedRoutes: true,
  // Hides the floating Next.js dev-tools badge in the corner. It only ever appears under
  // `next dev` — a production build never had it — but this is a demo people watch over
  // someone's shoulder, and a framework logo sitting on the console is a distraction.
  devIndicators: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
