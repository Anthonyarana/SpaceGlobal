import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Nada incrustado como data: la política de seguridad del gateway solo admite fuentes del propio sitio.
    assetsInlineLimit: 0,
  },
  server: {
    // En desarrollo la API se sirve por el gateway (https://localhost), igual que en producción.
    proxy: { '/api': { target: 'https://localhost', secure: false } },
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.spec.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
    testTimeout: 20_000,
  },
});
