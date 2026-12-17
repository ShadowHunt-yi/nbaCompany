import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      setupFiles: ['./src/test/setupEras.ts'],
      testTimeout: 30000,
      poolOptions: {
        forks: {
          maxForks: process.env.CI ? 2 : undefined,
        },
      },
    },
  })
);
