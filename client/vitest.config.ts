import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  // Isolate the unit suite from the local dev environment. Vite loads
  // client/.env into import.meta.env and the file wins over test-time config.
  // Pointing envDir at a directory without env files keeps machine-local dev
  // values (API base URL, Reverb keys, SEO origin) out of the tests; the suite
  // mocks the api facade instead of depending on env values.
  envDir: path.resolve(import.meta.dirname, 'test-env'),
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    testTimeout: 15000,
  },
});
