import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Pruebas unitarias. SWC emite los metadatos de decoradores que necesita la inyección de NestJS.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    passWithNoTests: false,
    // En el PC, con todas las tareas en paralelo, el primer arranque de Nest pasa de los límites por defecto.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
