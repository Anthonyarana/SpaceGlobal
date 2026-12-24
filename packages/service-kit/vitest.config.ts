import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Pruebas unitarias del paquete. SWC emite los metadatos de decoradores, igual que en los servicios.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.spec.ts'],
    environment: 'node',
    passWithNoTests: false,
  },
});
