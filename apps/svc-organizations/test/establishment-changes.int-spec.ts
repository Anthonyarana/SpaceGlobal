// R4 T536 (FR-024): antes de desactivar un establecimiento o cambiarle la zona, organizaciones pide permiso a reservas.
// PostgreSQL real; reservas es falso (sus reglas se prueban en su servicio). Datos inventados.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { appClient, companyBody, establishmentBody, startCompaniesApp } from './companies-app.js';

let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
beforeAll(async () => {
  ctx = await startCompaniesApp();
});
afterAll(() => ctx.close());
afterEach(() => {
  Object.assign(ctx.reservations, { down: false, refuse: undefined, busy: 0, meanwhile: undefined });
  ctx.reservations.asked.length = 0;
  ctx.reservations.finished.length = 0;
  vi.restoreAllMocks();
});

type Body = { id: string; version: number; active: boolean; timeZone: string; address: string; name: string };
const BOOKED = {
  status: 409,
  body: {
    code: 'BOOKED',
    current: {
      total: 1,
      bookings: [{ id: randomUUID(), from: '2027-03-01T10:00', to: '2027-03-01T12:00', quantity: 1 }],
    },
  },
};

async function setup() {
  const admin = ctx.person();
  const company = (await admin.register(companyBody())).body as { id: string };
  const place = (await admin.addEstablishment(company.id, establishmentBody())).body as Body;
  const list = async () => (await admin.establishments(company.id)).body as Body[];
  const edit = (body: object) =>
    list().then(([current]) => admin.editEstablishment(company.id, place.id, { version: current!.version, ...body }));
  return { id: place.id, list, edit };
}

const activity = async (objectId: string) => {
  const db = await appClient();
  const res = await db.query('SELECT 1 FROM organizacion.registro_actividad WHERE objeto_id = $1', [objectId]);
  await db.end();
  return res.rows.length;
};

const applied = () => ctx.reservations.finished.map((f) => f.applied);

describe('permiso antes de cambiar un establecimiento', () => {
  it('desactivarlo y cambiar su zona preguntan; corregir sus datos y reactivarlo no', async () => {
    const p = await setup();
    await p.edit({ name: 'Otro nombre', address: 'Calle Nueva 1' }).then((r) => expect(r.status).toBe(200));
    expect(ctx.reservations.asked).toEqual([]);
    await p.edit({ timeZone: 'Pacific/Galapagos' }).then((r) => expect(r.status).toBe(200));
    await p.edit({ active: false }).then((r) => expect(r.status).toBe(200));
    await p.edit({ active: true }).then((r) => expect(r.status).toBe(200));
    expect(ctx.reservations.asked).toEqual([
      { scope: { establishmentId: p.id }, kind: 'TIME_ZONE' },
      { scope: { establishmentId: p.id }, kind: 'DEACTIVATE' },
    ]);
    expect(applied()).toEqual([true, true]);
  });

  it('las dos cosas a la vez preguntan una sola', async () => {
    const p = await setup();
    await p.edit({ active: false, timeZone: 'Pacific/Galapagos' }).then((r) => expect(r.status).toBe(200));
    expect(ctx.reservations.asked).toEqual([{ scope: { establishmentId: p.id }, kind: 'DEACTIVATE' }]);
  });

  it('con reservas que estorban se muestran y nada cambia ni queda registrado', async () => {
    const p = await setup();
    const before = await p.list();
    const written = await activity(p.id);
    ctx.reservations.refuse = BOOKED;
    for (const change of [{ active: false }, { timeZone: 'Pacific/Galapagos' }]) {
      const response = await p.edit(change);
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'BOOKED', current: BOOKED.body.current });
    }
    expect(await p.list()).toEqual(before);
    expect(await activity(p.id)).toBe(written);
    expect(applied()).toEqual([]);
  });

  it('sin reservas: 503 y nada cambia; corregir la dirección sigue libre', async () => {
    const p = await setup();
    const before = await p.list();
    ctx.reservations.down = true;
    const response = await p.edit({ active: false });
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ code: 'CHANGE_UNCHECKED' });
    expect(response.headers['retry-after']).toBe('5');
    expect(await p.list()).toEqual(before);
    expect((await p.edit({ address: 'Calle Nueva 2' })).status).toBe(200);
  });

  it('con otro cambio en curso espera; a los 15 s abandona sin guardar', async () => {
    const p = await setup();
    ctx.reservations.busy = 2;
    expect((await p.edit({ timeZone: 'Pacific/Galapagos' })).status).toBe(200);

    ctx.reservations.finished.length = 0;
    const before = await p.list();
    const now = Date.now.bind(Date);
    ctx.reservations.meanwhile = () => {
      vi.spyOn(Date, 'now').mockImplementation(() => now() + 15_000);
    };
    const response = await p.edit({ active: false });
    vi.restoreAllMocks();
    expect(response.status).toBe(503);
    expect(await p.list()).toEqual(before);
    expect(applied()).toEqual([false]);
  });

  it('mientras se espera el permiso no hay ninguna transacción abierta', async () => {
    const p = await setup();
    const open: number[] = [];
    ctx.reservations.meanwhile = async () => {
      const db = await appClient();
      const { rows } = await db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE usename = current_user AND pid <> pg_backend_pid() AND xact_start IS NOT NULL`,
      );
      open.push(rows[0]!.n);
      await db.end();
    };
    expect((await p.edit({ active: false })).status).toBe(200);
    expect(open).toEqual([0]);
  });
});
