// R4 T509 (FR-022, FR-023): anticipación y tiempo libre, uno por negocio. El papel lo dice organizaciones (falso aquí);
// PostgreSQL es real.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startReservationsApp } from './reservations-app.js';

let t: Awaited<ReturnType<typeof startReservationsApp>>;
beforeAll(async () => {
  t = await startReservationsApp();
});
afterAll(() => t.close());

const DEFAULTS = { noticeHours: 24, gapMinutes: 0, version: 0 };
const codeOf = (res: { body: unknown }) => (res.body as { code: string }).code;

describe('ajustes de reserva del negocio', () => {
  it('sin guardar nada: 24 horas de anticipación y sin tiempo libre; los ve cualquiera del negocio', async () => {
    const b = t.business();
    for (const who of [b.admin, b.member]) {
      const res = await who.settings(b.companyId).expect(200);
      expect(res.body).toEqual(DEFAULTS);
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });

  it('quien no es del negocio recibe 404, y sin sesión 401', async () => {
    const b = t.business();
    const other = t.business();
    await other.admin.settings(b.companyId).expect(404);
    await other.admin.putSettings(b.companyId, DEFAULTS).expect(404);
    await t.business().admin.settings('no-es-un-id').expect(404);
    await t.anonymous().get(`/companies/${b.companyId}/booking-settings`).expect(401);
  });

  it('la administradora guarda: de 2 h a 7 días, y de 0 a 2 h de 30 en 30', async () => {
    const b = t.business();
    let version = 0;
    for (const [noticeHours, gapMinutes] of [[2, 0], [168, 120], [48, 30]] as const) {
      const res = await b.admin.putSettings(b.companyId, { noticeHours, gapMinutes, version }).expect(200);
      version += 1;
      expect(res.body).toEqual({ noticeHours, gapMinutes, version });
    }
    expect((await b.member.settings(b.companyId).expect(200)).body).toEqual({ noticeHours: 48, gapMinutes: 30, version: 3 });
    for (const bad of [{ noticeHours: 1 }, { noticeHours: 169 }, { noticeHours: 2.5 }, { gapMinutes: 15 }, { gapMinutes: 150 }, { gapMinutes: -30 }, { extra: 1 }]) {
      await b.admin.putSettings(b.companyId, { noticeHours: 24, gapMinutes: 0, version: 3, ...bad }).expect(400);
    }
  });

  it('un miembro no cambia nada, ni una administradora de un negocio sin verificar', async () => {
    const b = t.business();
    const res = await b.member.putSettings(b.companyId, DEFAULTS).expect(403);
    expect(codeOf(res)).toBe('FORBIDDEN_ROLE');
    const unverified = t.business({ verified: false });
    const refused = await unverified.admin.putSettings(unverified.companyId, DEFAULTS).expect(403);
    expect(codeOf(refused)).toBe('COMPANY_NOT_VERIFIED');
    expect((await unverified.admin.settings(unverified.companyId).expect(200)).body).toEqual(DEFAULTS);
  });

  it('con una versión vieja responde 409 y no cambia; repetir lo mismo no es un error', async () => {
    const b = t.business();
    const body = { noticeHours: 4, gapMinutes: 60, version: 0 };
    await b.admin.putSettings(b.companyId, body).expect(200);
    expect((await b.admin.putSettings(b.companyId, body).expect(200)).body).toEqual({ ...body, version: 1 });
    const res = await b.admin.putSettings(b.companyId, { ...body, noticeHours: 8 }).expect(409);
    expect(codeOf(res)).toBe('VERSION_CONFLICT');
    expect((await b.admin.settings(b.companyId).expect(200)).body).toEqual({ ...body, version: 1 });
    await b.admin.putSettings(b.companyId, { ...body, noticeHours: 8, version: 7 }).expect(409);
  });

  it('dos guardados a la vez con la misma versión: uno entra y el otro 409', async () => {
    const b = t.business();
    const results = await Promise.all(
      [3, 5].map((noticeHours) => b.admin.putSettings(b.companyId, { noticeHours, gapMinutes: 0, version: 0 })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('con otro origen se rechaza, y sin organizaciones responde 503', async () => {
    const b = t.business();
    await b.admin.putSettings(b.companyId, DEFAULTS, 'https://otro.example').expect(403);
    t.organizations.down = true;
    await b.admin.settings(b.companyId).expect(503);
    t.organizations.down = false;
    await t.business().member.settings(randomUUID()).expect(404);
  });
});
