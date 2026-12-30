// T033: Playwright contra el entorno completo (docker compose up). Teléfono y computador (FR-028).
import { defineConfig, devices } from '@playwright/test';

const LIMIT = /public-limit\.spec\.ts/;
const baseURL = process.env['E2E_BASE_URL'] ?? 'https://localhost';

export default defineConfig({
  testDir: './specs',
  // R4 T564: lo que un recorrido cortado haya dejado no queda a la vista ni ocupando horarios.
  globalSetup: './support/clean-journeys.ts',
  globalTeardown: './support/clean-journeys.ts',
  fullyParallel: true,
  // En una PC con Docker encendido, más navegadores a la vez agotan el tiempo de los recorridos largos (30 s).
  workers: 4,
  timeout: 60_000,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    // El certificado local lo genera `pnpm secrets:dev` y no está firmado por una autoridad pública.
    ignoreHTTPSErrors: true,
    locale: 'es-EC',
    timezoneId: 'America/Guayaquil',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'computador', use: { ...devices['Desktop Chrome'] }, testIgnore: LIMIT },
    { name: 'telefono', use: { ...devices['Pixel 7'] }, testIgnore: LIMIT },
    // Agota a propósito el límite de consultas: va sola, después de las demás.
    { name: 'limite', testMatch: LIMIT, dependencies: ['computador', 'telefono'] },
  ],
});
