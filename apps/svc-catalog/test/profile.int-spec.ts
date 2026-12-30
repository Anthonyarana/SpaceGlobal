// R3 T402: nombre público del negocio (FR-001, FR-030, FR-035).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, RESERVATIONS_TOKEN, startCatalogApp } from './catalog-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;

beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());

describe('perfil público del negocio', () => {
  it('quien administra un negocio verificado lo pone y lo cambia, y queda el historial', async () => {
    const { admin, companyId } = t.business();
    const empty = await admin.profile(companyId).expect(200);
    expect(empty.body).toEqual({ publicName: null, logoId: null, version: 0 });

    const first = await admin.rename(companyId, { publicName: '  Salones   del Río ', version: 0 }).expect(200);
    expect(first.body).toEqual({ publicName: 'Salones del Río', logoId: null, version: 1 });
    await admin.rename(companyId, { publicName: 'Salones del Puerto', version: 1 }).expect(200);
    expect((await admin.profile(companyId).expect(200)).body).toMatchObject({ publicName: 'Salones del Puerto', version: 2 });

    const staff = t.staff(['NEGOCIOS_VER']);
    const res = await staff.staffProfile(companyId).expect(200);
    expect(res.body).toEqual({
      publicName: 'Salones del Puerto',
      history: [
        { publicName: 'Salones del Puerto', since: expect.any(String) as string },
        { publicName: 'Salones del Río', since: expect.any(String) as string },
      ],
    });
    expect(JSON.stringify(res.body)).not.toContain(admin.userId);
  });

  it('guardar el mismo nombre no crea otra versión ni otra entrada', async () => {
    const { admin, companyId } = t.business();
    await admin.rename(companyId, { publicName: 'Nombre Repetido', version: 0 }).expect(200);
    const again = await admin.rename(companyId, { publicName: 'Nombre Repetido', version: 1 }).expect(200);
    expect(again.body).toMatchObject({ version: 1 });
    const res = await t.staff(['NEGOCIOS_VER']).staffProfile(companyId).expect(200);
    expect((res.body as { history: unknown[] }).history).toHaveLength(1);
  });

  it('repetir el mismo nombre porque se perdió la respuesta no es un choque', async () => {
    const { admin, companyId } = t.business();
    await admin.rename(companyId, { publicName: 'Respuesta Perdida', version: 0 }).expect(200);
    const again = await admin.rename(companyId, { publicName: 'Respuesta Perdida', version: 0 }).expect(200);
    expect(again.body).toEqual({ publicName: 'Respuesta Perdida', logoId: null, version: 1 });
  });

  it('una versión vieja da 409 y no pisa lo guardado, tampoco dos a la vez', async () => {
    const { admin, companyId } = t.business();
    await admin.rename(companyId, { publicName: 'Primero', version: 0 }).expect(200);
    const stale = await admin.rename(companyId, { publicName: 'Tarde', version: 0 }).expect(409);
    expect(stale.body).toMatchObject({ code: 'VERSION_CONFLICT' });
    const both = await Promise.all([
      admin.rename(companyId, { publicName: 'Uno', version: 1 }),
      admin.rename(companyId, { publicName: 'Dos', version: 1 }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);

    const other = t.business();
    const firsts = await Promise.all([
      other.admin.rename(other.companyId, { publicName: 'A la vez uno', version: 0 }),
      other.admin.rename(other.companyId, { publicName: 'A la vez dos', version: 0 }),
    ]);
    expect(firsts.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('rechaza nombres cortos, largos, con caracteres que no se ven o sin letras ni números', async () => {
    const { admin, companyId } = t.business();
    for (const publicName of ['', ' a ', 'x'.repeat(81), 'Dos\nlíneas', '\u2800\u2800\u2800', '\u3164\u3164', 'Salones\u200B', '\u202Eselonas', '.-']) {
      await admin.rename(companyId, { publicName, version: 0 }).expect(400);
    }
  });

  it('un miembro lee y no cambia; quien no es del negocio recibe 404', async () => {
    const { member, companyId } = t.business();
    await member.profile(companyId).expect(200);
    const res = await member.rename(companyId, { publicName: 'No puedo', version: 0 }).expect(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
    const stranger = t.person();
    await stranger.profile(companyId).expect(404);
    await stranger.rename(companyId, { publicName: 'Ajeno', version: 0 }).expect(404);
    await stranger.profile('no-es-un-id').expect(404);
  });

  // Desde R4 fase 7 (FR-020): un negocio pendiente lo necesita para reservar.
  it('un negocio pendiente pone su nombre público; uno suspendido no', async () => {
    const { admin, member, companyId } = t.business({ verified: false });
    await admin.rename(companyId, { publicName: 'Todavía pendiente', version: 0 }).expect(200);
    await member.rename(companyId, { publicName: 'No me toca', version: 1 }).expect(403);
    t.organizations.suspend(companyId);
    const res = await admin.rename(companyId, { publicName: 'Ya no', version: 1 }).expect(403);
    expect(res.body).toMatchObject({ code: 'COMPANY_NOT_VERIFIED' });
    expect((await admin.profile(companyId).expect(200)).body).toMatchObject({ publicName: 'Todavía pendiente' });
  });

  it('las sesiones sin país, con términos pendientes o de cuentas internas no pasan', async () => {
    const { companyId, adminWith } = t.business();
    const noCountry = adminWith({ countryRequired: true });
    expect((await noCountry.profile(companyId).expect(403)).body).toMatchObject({ code: 'COUNTRY_REQUIRED' });
    const pending = adminWith({ legalPending: true });
    expect((await pending.rename(companyId, { publicName: 'Pendiente', version: 0 }).expect(403)).body).toMatchObject({
      code: 'LEGAL_ACCEPTANCE_REQUIRED',
    });
    const internal = adminWith({ accountType: 'INTERNAL', permissions: ['NEGOCIOS_VER'] });
    await internal.profile(companyId).expect(404);
    await internal.rename(companyId, { publicName: 'Interna', version: 0 }).expect(404);
  });

  it('sin sesión 401, y sin Origin permitido no se cambia', async () => {
    const { admin, companyId } = t.business();
    await t.anonymous().get(`/companies/${companyId}/profile`).expect(401);
    await admin.renameFrom('https://otro.example', companyId, { publicName: 'Otro origen', version: 0 }).expect(403);
  });

  it('el personal sin NEGOCIOS_VER, los clientes y quien no tiene sesión reciben 404', async () => {
    const { admin, companyId } = t.business();
    await t.staff(['CUENTAS_ADMINISTRAR']).staffProfile(companyId).expect(404);
    await admin.staffProfile(companyId).expect(404);
    await t.anonymous().get(`/staff/companies/${companyId}/profile`).expect(404);
    const res = await t.staff(['NEGOCIOS_VER']).staffProfile(randomUUID()).expect(200);
    expect(res.body).toEqual({ publicName: null, history: [] });
  });

  it('si organizaciones o identidad no responden, 503 y no se cambia nada', async () => {
    const { admin, companyId } = t.business();
    t.organizations.down = true;
    await admin.rename(companyId, { publicName: 'Sin respuesta', version: 0 }).expect(503);
    await admin.profile(companyId).expect(503);
    t.organizations.down = false;
    t.identity.down = true;
    await admin.profile(companyId).expect(503);
    t.identity.down = false;
    expect((await admin.profile(companyId).expect(200)).body).toMatchObject({ version: 0 });
  });

  it('el historial solo admite insertar, y el servicio no borra perfiles', async () => {
    const { admin, companyId } = t.business();
    await admin.rename(companyId, { publicName: 'Se queda', version: 0 }).expect(200);
    const db = await appClient();
    for (const sql of [
      'UPDATE catalogo.nombre_publico_historial SET nombre = $$otro$$',
      'DELETE FROM catalogo.nombre_publico_historial',
      'DELETE FROM catalogo.perfil_publico',
    ]) {
      await expect(db.query(sql)).rejects.toMatchObject({ code: '42501' });
    }
    await db.end();
  });
});

// R4 T550: reservas pide los nombres públicos para mostrar a nombre de quién está cada reserva.
describe('POST /internal/companies/names', () => {
  const ask = (companyIds: unknown, token = RESERVATIONS_TOKEN) =>
    t.internal().post('/internal/companies/names').set('Authorization', `Bearer ${token}`).send({ companyIds });

  it('da el nombre de los que lo tienen, solo a reservas', async () => {
    const named = t.business({ verified: false });
    const unnamed = t.business();
    await named.admin.rename(named.companyId, { publicName: 'Con Nombre', version: 0 }).expect(200);
    const res = await ask([named.companyId, unnamed.companyId, randomUUID()]).expect(200);
    expect(res.body).toEqual({ names: [{ companyId: named.companyId, publicName: 'Con Nombre' }] });
    await ask([named.companyId], 'otro-token-que-no-sirve-0123456789012345').expect(403);
    await ask([]).expect(400);
    await ask(Array.from({ length: 101 }, () => randomUUID())).expect(400);
  });
});
