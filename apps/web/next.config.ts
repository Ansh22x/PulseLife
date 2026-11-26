import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@pulselife/domain', '@pulselife/supabase', '@pulselife/ui-tokens'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
