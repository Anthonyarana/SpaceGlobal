// R3 T444 (FR-031): las consultas sin cuenta tienen límite por dirección en Nginx. Corre sola y al final (proyecto
// «limite»), para no frenar a los demás recorridos, que salen de la misma dirección.
import { expect, test } from '@playwright/test';

// El servicio acepta la ruta con mayúsculas: no puede ser una forma de saltarse el límite.
for (const path of ['public', 'PUBLIC']) {
  test(`muchas consultas seguidas a /${path}/ reciben 429 y luego se puede volver a consultar`, async ({ request }) => {
    const url = `/api/catalog/${path}/offers`;
    const statuses = await Promise.all(Array.from({ length: 250 }, async () => (await request.get(url)).status()));
    expect(statuses).toContain(200);
    expect(statuses).toContain(429);
    await expect.poll(async () => (await request.get(url)).status()).toBe(200);
  });
}
