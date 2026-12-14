import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  transpilePackages: ['@nimbus/shared'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
