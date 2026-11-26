import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './'),
      '@pulselife/domain': path.resolve(__dirname, '../../packages/domain/src/index.ts'),
      '@pulselife/supabase': path.resolve(__dirname, '../../packages/supabase/src/index.ts'),
      '@pulselife/ui-tokens': path.resolve(__dirname, '../../packages/ui-tokens/src/index.ts'),
    },
  },
});
