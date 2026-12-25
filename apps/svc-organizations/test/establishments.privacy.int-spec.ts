// R2 T184: la dirección de un establecimiento puede ser un domicilio: no se lee en la base ni en los registros
// (FR-033, SC-019). Datos inventados.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, companyBody, establishmentBody, startCompaniesApp } from './companies-app.js';

describe('privacidad de los establecimientos', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('guarda la dirección cifrada y no la escribe en los registros', async () => {
    const person = ctx.person();
    const company = (await person.register(companyBody())).body as { id: string };
    const address = 'Pasaje Secreto Inventado 987';
    const created = await person.addEstablishment(company.id, establishmentBody({ address }));
    expect(created.status).toBe(201);
    const db = await appClient();
    const res = await db.query('SELECT * FROM organizacion.establecimiento WHERE empresa_id = $1', [company.id]);
    const log = await db.query('SELECT * FROM organizacion.registro_actividad WHERE empresa_id = $1', [company.id]);
    await db.end();
    const stored = JSON.stringify(res.rows.map((r: Record<string, unknown>) =>
      Object.values(r).map((v) => (Buffer.isBuffer(v) ? v.toString('latin1') : v)),
    ));
    expect(stored).not.toContain('Secreto');
    expect(JSON.stringify(log.rows)).not.toContain('Secreto');
    expect(ctx.logs()).not.toContain('Secreto');
  });
});
