// R3 T444 (FR-030): las consultas sin cuenta tienen límite por dirección en Nginx. Corre sola y al final (proyecto
// «limite»), para no frenar a los demás recorridos, que salen de la misma dirección.
import { expect, test } from '@playwright/test';

test('muchas consultas seguidas reciben 429 y luego se puede volver a consultar', async ({ request }) => {
  const statuses = await Promise.all(
    Array.from({ length: 250 }, async () => (await request.get('/api/catalog/public/offers')).status()),
  );
  expect(statuses).toContain(200);
  expect(statuses).toContain(429);
  await expect.poll(async () => (await request.get('/api/catalog/public/offers')).status()).toBe(200);
});
