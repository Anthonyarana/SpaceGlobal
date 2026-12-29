// R3 T444 (FR-031): las consultas sin cuenta tienen límite por dirección en Nginx. Corre sola y al final (proyecto
// «limite»), para no frenar a los demás recorridos, que salen de la misma dirección.
import { expect, test } from '@playwright/test';

// Una después de la otra: las dos a la vez se quitan el cupo y abren demasiadas conexiones para Docker en Windows.
test.describe.configure({ mode: 'serial' });

// El servicio acepta la ruta con mayúsculas: no puede ser una forma de saltarse el límite.
for (const path of ['public', 'PUBLIC']) {
  test(`muchas consultas seguidas a /${path}/ reciben 429 y luego se puede volver a consultar`, async ({ request }) => {
    const url = `/api/catalog/${path}/offers`;
    const status = async () => (await request.get(url)).status();
    await expect.poll(status).toBe(200);
    // De 40 en 40 hasta que Nginx frene. El cupo es de 100 más 30 por segundo: sin límite, las 2000 pasarían.
    const seen = new Set<number>();
    for (let sent = 0; sent < 2000 && !seen.has(429); sent += 40) {
      for (const one of await Promise.all(Array.from({ length: 40 }, status))) seen.add(one);
    }
    expect([...seen].sort()).toEqual([200, 429]);
    await expect.poll(status).toBe(200);
  });
}
