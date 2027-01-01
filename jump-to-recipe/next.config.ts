import type { NextConfig } from "next";
import { OPTIMIZED_IMAGE_HOSTS } from "./src/lib/image-hosts";

const nextConfig: NextConfig = {
  output: 'standalone',
  eslint: {
    // Only run ESLint on these directories during production builds
    // Ignore errors during Docker build
    ignoreDuringBuilds: true,
  },
  typescript: {
    // Type errors fail the build (Vercel and Docker) so they can't creep back in.
    ignoreBuildErrors: false,
  },
  images: {
    // Shared with the components that show recipe photos (see image-hosts.ts)
    remotePatterns: OPTIMIZED_IMAGE_HOSTS.map((hostname) => ({
      protocol: 'https' as const,
      hostname,
      pathname: '/**',
    })),
  },
  // Baseline security headers (transport-agnostic, safe over HTTP).
  // Strict-Transport-Security (HSTS) is not set here: Vercel adds it on every
  // deployment (max-age=63072000; includeSubDomains; preload).
  // Deferred to a dedicated effort: Content-Security-Policy (needs nonce
  // handling for Next.js inline scripts to enforce without breaking hydration).
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;