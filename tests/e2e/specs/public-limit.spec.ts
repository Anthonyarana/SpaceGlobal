// R3 T444 (FR-031): las consultas sin cuenta tienen límite por dirección en Nginx. Corre sola y al final (proyecto
// «limite»), para no frenar a los demás recorridos, que salen de la misma dirección.
import { expect, test } from '@playwright/test';

// Una después de la otra: las dos a la vez se quitan el cupo y abren demasiadas conexiones para Docker en Windows.
test.describe.configure({ mode: 'serial' });

// El servicio acepta la ruta con mayúsculas: no puede ser una forma de saltarse el límite. R4: la cuadrícula y el total
// entran en el mismo límite; de una oferta que no existe responden 404.
const NOBODY = '00000000-0000-4000-8000-000000000000';
const CASES: Array<[string, string, number]> = [
  ['/public/', '/api/catalog/public/offers', 200],
  ['/PUBLIC/', '/api/catalog/PUBLIC/offers', 200],
  ['la cuadrícula', `/api/catalog/public/offers/${NOBODY}/availability?date=2027-03-01`, 404],
  ['el total', `/api/catalog/public/offers/${NOBODY}/quote?from=2027-03-01T10:00&to=2027-03-01T11:00`, 404],
];
for (const [name, url, ok] of CASES) {
  test(`muchas consultas seguidas a ${name} reciben 429 y luego se puede volver a consultar`, async ({ request }) => {
    const status = async () => (await request.get(url)).status();
    await expect.poll(status).toBe(ok);
    // De 40 en 40 hasta que Nginx frene. El cupo es de 100 más 30 por segundo: sin límite, las 2000 pasarían.
    const seen = new Set<number>();
    for (let sent = 0; sent < 2000 && !seen.has(429); sent += 40) {
      for (const one of await Promise.all(Array.from({ length: 40 }, status))) seen.add(one);
    }
    expect([...seen].sort()).toEqual([ok, 429]);
    await expect.poll(status).toBe(ok);
  });
}
