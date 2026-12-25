// R2 T167: razón social, RUC y dirección no se leen en la base ni aparecen en los registros (FR-033, FR-034, SC-019).
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, companyBody, startCompaniesApp } from './companies-app.js';

let t: Awaited<ReturnType<typeof startCompaniesApp>>;
let db: pg.Client;

beforeAll(async () => {
  t = await startCompaniesApp();
  db = await appClient();
});
afterAll(async () => {
  await db.end();
  await t.close();
});

describe('privacidad de los negocios', () => {
  it('nada legible en la base, en la actividad ni en los registros', async () => {
    const body = companyBody({ legalName: 'Razón Muy Secreta', address: 'Pasaje Reservado 77' });
    const ana = t.person();
    const id = ((await ana.register(body).expect(201)).body as { id: string }).id;
    await ana.register(body).expect(409);
    await ana.update(id, { version: 1, address: 'Pasaje Reservado 88' }).expect(200);
    await t.person().get(id).expect(404);

    const stored = await db.query<Record<string, Buffer>>(
      'select razon_social_cifrada, identificacion_cifrada, direccion_cifrada from organizacion.empresa where id = $1',
      [id],
    );
    const raw = Object.values(stored.rows[0] ?? {})
      .map((b) => b.toString('utf8') + b.toString('latin1'))
      .join('');
    const log = await db.query<{ row: string }>('select a::text as row from organizacion.registro_actividad a');
    const everything = raw + log.rows.map((r) => r.row).join('') + t.logs();
    for (const secret of ['Muy Secreta', 'Pasaje Reservado', body.taxId]) expect(everything).not.toContain(secret);
  });
});
