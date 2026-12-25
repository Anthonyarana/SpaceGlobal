// R2 T179: verificación básica (historia 5, escenarios 1 a 6). Todos los datos son inventados.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, companyBody, fakeRuc, startCompaniesApp } from './companies-app.js';

describe('verificación de un negocio', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const admin = async (name = 'Ana Pérez') => {
    const person = ctx.person();
    ctx.stub.users.set(person.userId, { userId: person.userId, name });
    const res = await person.register(companyBody());
    expect(res.status).toBe(201);
    return { person, company: res.body as { id: string; version: number } };
  };

  it('un RUC que no pasa las comprobaciones no crea el negocio', async () => {
    const person = ctx.person();
    expect((await person.register(companyBody({ taxId: '1790000000002' }))).status).toBe(400);
    expect((await person.list()).body).toEqual([]);
  });

  it('el negocio nuevo está pendiente, con una entrada del sistema', async () => {
    const { person, company } = await admin();
    const res = await person.verification(company.id);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      status: 'PENDING',
      explanation: 'VERIFICATION_PENDING',
      history: [
        {
          status: 'PENDING',
          responsible: 'SYSTEM',
          reason: 'COMPROBACIONES_AUTOMATICAS_SUPERADAS',
          occurredAt: expect.any(String) as string,
        },
      ],
    });
  });

  it('corregir el RUC agrega una entrada de la administradora sin cambiar las anteriores', async () => {
    const { person, company } = await admin();
    const before = (await person.verification(company.id)).body as { history: unknown[] };
    expect((await person.update(company.id, { version: company.version, taxId: fakeRuc() })).status).toBe(200);
    const calls = ctx.stub.calls.length;
    const after = (await person.verification(company.id)).body as { status: string; history: unknown[] };
    expect(after.status).toBe('PENDING');
    expect(after.history).toEqual([
      {
        status: 'PENDING',
        responsible: 'USER',
        responsibleName: 'Ana Pérez',
        reason: 'RUC_CORREGIDO',
        occurredAt: expect.any(String) as string,
      },
      ...before.history,
    ]);
    const display = ctx.stub.calls.slice(calls).find((c) => c.path === '/internal/users/display');
    expect(display?.body).toEqual({
      requesterUserId: person.userId,
      purpose: 'VERIFICATION_HISTORY',
      fields: ['name'],
      userIds: [person.userId],
    });
  });

  it('un miembro ve el estado sin el historial', async () => {
    const { company } = await admin();
    const member = ctx.person();
    const db = await appClient();
    await db.query('INSERT INTO organizacion.miembro (empresa_id, usuario_id, papel) VALUES ($1, $2, $3)', [
      company.id,
      member.userId,
      'MIEMBRO',
    ]);
    await db.end();
    const res = await member.verification(company.id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'PENDING', explanation: 'VERIFICATION_PENDING' });
  });

  it('quien no pertenece recibe 404', async () => {
    const { company } = await admin();
    expect((await ctx.person().verification(company.id)).status).toBe(404);
    expect((await ctx.person().verification(randomUUID())).status).toBe(404);
  });
});
