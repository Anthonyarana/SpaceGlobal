import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Pruebas de integración con PostgreSQL real (Testcontainers). Requiere Docker.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/**/*.int-spec.ts'],
    environment: 'node',
    globalSetup: ['test/setup.ts'],
    testTimeout: 60_000,
    hookTimeout: 180_000,
    // Los archivos comparten la misma base: se ejecutan uno tras otro.
    fileParallelism: false,
  },
});
