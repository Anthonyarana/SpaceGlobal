// Comprobación inicial del entorno: el gateway sirve la web con sus cabeceras y dirige la API.
import { expect, test } from '../support/axe.js';

test('la portada carga en español y es accesible', async ({ page, expectAccessible }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(
    page.getByText('Espacios, equipos, mobiliario, personal y servicios, con descuento en sus horarios ociosos.'),
  ).toBeVisible();
  await expect(page.getByText('espacios para tus eventos')).toHaveCount(0);
  await expectAccessible();
});

test('una ruta desconocida muestra "no encontrado" y es accesible', async ({ page, expectAccessible }) => {
  await page.goto('/no-existe');
  await expect(page.getByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeVisible();
  await expectAccessible();
});

test('/api/identity/health responde ok a través del gateway', async ({ request }) => {
  const res = await request.get('/api/identity/health');
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: 'ok' });
  expect(res.headers()['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
});

test('el gateway envía las cabeceras de seguridad', async ({ request }) => {
  const headers = (await request.get('/')).headers();
  expect(headers['strict-transport-security']).toContain('max-age=');
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['server']).toBe('nginx');
});
