import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  transpilePackages: ['@nimbus/shared'],
  images: {
    unoptimized: true,
  },
  async rewrites() {
    const apiOrigin = process.env.NEXT_PUBLIC_API_URL;
    if (!apiOrigin || apiOrigin.startsWith('http://localhost')) {
      return [];
    }
    return [
      {
        source: '/api/:path*',
        destination: `${apiOrigin}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
