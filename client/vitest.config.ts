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
  // client/.env (VITE_API_TRANSPORT=http, VITE_AUTH_MODE=backend, …) into
  // import.meta.env and the file wins over `test.env` below — which flips the
  // demo-mode suite into backend mode. Pointing envDir at a directory without
  // env files makes `test.env` the single source of test-time configuration,
  // so demo and HTTP environments never bleed into each other.
  envDir: path.resolve(import.meta.dirname, 'test-env'),
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    testTimeout: 15000,
    // The unit suite is written against the demo/mock transport; pin it so no
    // machine-local env file can decide which transport the tests run on.
    env: {
      VITE_API_TRANSPORT: 'mock',
    },
  },
});
