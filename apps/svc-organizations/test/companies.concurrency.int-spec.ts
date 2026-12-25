// R2 T166: el mismo RUC a la vez crea un solo negocio (FR-013, SC-003).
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

const companiesOf = async (ids: string[]) =>
  (await db.query('select 1 from organizacion.miembro where usuario_id = any($1::uuid[])', [ids])).rowCount;

describe('registros simultáneos', () => {
  it('50 personas con el mismo RUC: exactamente un negocio', async () => {
    const body = companyBody();
    const people = Array.from({ length: 50 }, () => t.person());
    const statuses = await Promise.all(people.map(async (p) => (await p.register(body)).status));
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(49);
    expect(await companiesOf(people.map((p) => p.userId))).toBe(1);
  });

  it('dos envíos seguidos de la misma persona no lo duplican', async () => {
    const ana = t.person();
    const body = companyBody();
    const statuses = await Promise.all([1, 2].map(async () => (await ana.register(body)).status));
    expect(statuses.sort()).toEqual([201, 409]);
    expect(await companiesOf([ana.userId])).toBe(1);
  });
});
