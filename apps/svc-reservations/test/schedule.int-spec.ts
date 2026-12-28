// R3 T431 y T432: horario semanal (FR-006, FR-010 a FR-012). El recurso y sus permisos los dice el catálogo (falso
// aquí); PostgreSQL es real.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, CATALOG_TOKEN, startReservationsApp } from './reservations-app.js';

let t: Awaited<ReturnType<typeof startReservationsApp>>;
let db: pg.Client;
beforeAll(async () => {
  t = await startReservationsApp();
  db = await appClient();
});
afterAll(async () => {
  await db.end();
  await t.close();
});

const range = (day: number, start: string, hours: number) => ({ day, start, durationMinutes: hours * 60 });
const WEEK = [1, 2, 3, 4, 5, 6, 7];
/** Lo que se lee de las respuestas. */
interface Answer {
  code?: string;
  version?: number;
  ranges?: unknown[];
  unitIds?: string[];
  items?: unknown[];
}
const answer = (res: { body: unknown }) => res.body as Answer;

describe('horario semanal', () => {
  it('sin guardar nada está vacío, con la zona del lugar y versión 0', async () => {
    const r = t.resource({ timeZone: 'Pacific/Galapagos' });
    const res = await r.admin.schedule(r.id).expect(200);
    expect(res.body).toEqual({ timeZone: 'Pacific/Galapagos', ranges: [], version: 0 });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('sábado de 18:00 a 02:00 del domingo, en hora del reloj del lugar', async () => {
    const r = t.resource({ timeZone: 'Pacific/Galapagos' });
    const res = await r.admin.putSchedule(r.id, { ranges: [range(6, '18:00', 8)], version: 0 }).expect(200);
    expect(res.body).toEqual({ timeZone: 'Pacific/Galapagos', ranges: [range(6, '18:00', 8)], version: 1 });
    expect((await r.member.schedule(r.id).expect(200)).body).toEqual(res.body);
    const rows = await db.query('SELECT dia, inicio, duracion FROM reservas.horario_semanal WHERE recurso_id = $1', [r.id]);
    expect(rows.rows).toEqual([{ dia: 6, inicio: 1080, duracion: 480 }]);
  });

  it('une los que se cruzan, también de domingo a lunes, y reemplaza lo anterior', async () => {
    const r = t.resource();
    await r.admin.putSchedule(r.id, { ranges: [range(3, '08:00', 2)], version: 0 }).expect(200);
    const res = await r.admin
      .putSchedule(r.id, { ranges: [range(1, '00:00', 3), range(7, '22:00', 4)], version: 1 })
      .expect(200);
    expect(answer(res).ranges).toEqual([range(7, '22:00', 5)]);
    expect(answer(res).version).toBe(2);
  });

  it('abierto siempre y vacío', async () => {
    const r = t.resource();
    const always = WEEK.map((day) => range(day, '00:00', 24));
    expect(answer(await r.admin.putSchedule(r.id, { ranges: always, version: 0 }).expect(200)).ranges).toEqual(always);
    expect(answer(await r.admin.putSchedule(r.id, { ranges: [], version: 1 }).expect(200)).ranges).toEqual([]);
  });

  it('rechaza tramos de más de 24 horas, fuera de media hora, de más y campos ajenos', async () => {
    const r = t.resource();
    for (const body of [
      { ranges: [range(1, '09:00', 25)], version: 0 },
      { ranges: [{ day: 1, start: '09:15', durationMinutes: 60 }], version: 0 },
      { ranges: Array.from({ length: 51 }, () => range(1, '09:00', 1)), version: 0 },
      { ranges: [], version: 0, timeZone: 'UTC' },
    ]) {
      await r.admin.putSchedule(r.id, body).expect(400);
    }
  });

  it('con una versión vieja responde 409 con lo actual y no lo pisa', async () => {
    const r = t.resource();
    await r.admin.putSchedule(r.id, { ranges: [range(1, '09:00', 2)], version: 0 }).expect(200);
    const res = await r.admin.putSchedule(r.id, { ranges: [range(2, '09:00', 2)], version: 0 }).expect(409);
    expect(res.body).toMatchObject({
      code: 'VERSION_CONFLICT',
      current: { ranges: [range(1, '09:00', 2)], version: 1 },
    });
  });

  it('repetir lo que ya quedó guardado no es un choque', async () => {
    const r = t.resource();
    const body = { ranges: [range(1, '09:00', 2)], version: 0 };
    await r.admin.putSchedule(r.id, body).expect(200);
    expect(answer(await r.admin.putSchedule(r.id, body).expect(200)).version).toBe(1);
  });

  it('dos guardados a la vez sobre la misma versión: entra uno', async () => {
    const r = t.resource();
    const results = await Promise.all(
      [1, 2, 3, 4].map((day) => r.admin.putSchedule(r.id, { ranges: [range(day, '09:00', 1)], version: 0 })),
    );
    expect(results.map((res) => res.status).sort()).toEqual([200, 409, 409, 409]);
    const rows = await db.query('SELECT 1 FROM reservas.horario_semanal WHERE recurso_id = $1', [r.id]);
    expect(rows.rowCount).toBe(1);
  });
});

describe('oferta publicada', () => {
  it('no guarda un horario donde no cabe el mínimo de horas', async () => {
    const r = t.resource({ published: true, minimumHours: 4 });
    await r.admin.putSchedule(r.id, { ranges: [range(7, '22:00', 2), range(1, '00:00', 2)], version: 0 }).expect(200);
    for (const ranges of [[range(1, '09:00', 3)], []]) {
      const res = await r.admin.putSchedule(r.id, { ranges, version: 1 }).expect(422);
      expect(answer(res).code).toBe('MINIMUM_DOES_NOT_FIT');
    }
    expect(answer(await r.admin.schedule(r.id).expect(200)).version).toBe(1);
  });

  it('en borrador o pausada sí lo guarda', async () => {
    const r = t.resource({ published: false, minimumHours: 4 });
    await r.admin.putSchedule(r.id, { ranges: [range(1, '09:00', 1)], version: 0 }).expect(200);
  });
});

describe('quién puede (FR-001, RNF-020)', () => {
  const body = { ranges: [range(1, '09:00', 2)], version: 0 };

  it('sin sesión, cuenta sin país o con textos pendientes: como en el catálogo', async () => {
    const r = t.resource();
    await t.anonymous().get(`/resources/${r.id}/schedule`).expect(401);
    const noCountry = await r.adminWith({ countryRequired: true }).schedule(r.id).expect(403);
    expect(answer(noCountry).code).toBe('COUNTRY_REQUIRED');
    const pending = await r.adminWith({ legalPending: true }).putSchedule(r.id, body).expect(403);
    expect(answer(pending).code).toBe('LEGAL_ACCEPTANCE_REQUIRED');
  });

  it('desde otro origen no se cambia', async () => {
    const r = t.resource();
    await r.admin.putSchedule(r.id, body, 'https://otro.example').expect(403);
  });

  it('un miembro solo mira: 403', async () => {
    const r = t.resource();
    const res = await r.member.putSchedule(r.id, body).expect(403);
    expect(answer(res).code).toBe('FORBIDDEN_ROLE');
  });

  it('un negocio sin verificar no cambia: 403', async () => {
    const r = t.resource({ canEdit: false });
    const res = await r.admin.putSchedule(r.id, body).expect(403);
    expect(answer(res).code).toBe('COMPANY_NOT_VERIFIED');
  });

  it('el recurso de otro negocio, uno que no existe o un id mal escrito: 404', async () => {
    const r = t.resource();
    const other = t.resource();
    await other.admin.schedule(r.id).expect(404);
    await other.admin.putSchedule(r.id, body).expect(404);
    await r.admin.schedule(randomUUID()).expect(404);
    await r.admin.schedule('abc').expect(404);
  });

  it('si el catálogo no responde: 503 y no se guarda', async () => {
    const r = t.resource();
    t.catalog.down = true;
    await r.admin.putSchedule(r.id, body).expect(503);
    t.catalog.down = false;
    expect(answer(await r.admin.schedule(r.id).expect(200)).version).toBe(0);
  });
});

describe('resumen para el catálogo (puerto interno)', () => {
  const summary = (resourceId: string, token = CATALOG_TOKEN) =>
    t.internal().post('/internal/schedules/summary').set('Authorization', `Bearer ${token}`).send({ resourceId });

  it('tramos y el mayor tiempo seguido', async () => {
    const r = t.resource();
    await r.admin.putSchedule(r.id, { ranges: [range(7, '22:00', 4), range(1, '02:00', 1)], version: 0 }).expect(200);
    expect((await summary(r.id).expect(200)).body).toEqual({
      ranges: [range(1, '02:00', 1), range(7, '22:00', 4)],
      longestMinutes: 300,
    });
    expect((await summary(randomUUID()).expect(200)).body).toEqual({ ranges: [], longestMinutes: 0 });
  });

  it('solo con el token del catálogo y solo por el puerto interno', async () => {
    const id = randomUUID();
    await summary(id, t.identity.token).expect(403);
    await t.internal().post('/internal/schedules/summary').send({ resourceId: id }).expect(403);
    await t
      .public()
      .post('/internal/schedules/summary')
      .set('Authorization', `Bearer ${CATALOG_TOKEN}`)
      .set('Origin', 'https://localhost')
      .send({ resourceId: id })
      .expect(404);
    await t.internal().get('/health').expect(404);
  });
});
