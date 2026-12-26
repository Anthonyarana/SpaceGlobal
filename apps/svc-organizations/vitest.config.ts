import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Pruebas unitarias. SWC emite los metadatos de decoradores que necesita la inyección de NestJS.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    passWithNoTests: false,
    // Igual que en svc-identity: el primer arranque de Nest es lento con todas las tareas en paralelo.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
