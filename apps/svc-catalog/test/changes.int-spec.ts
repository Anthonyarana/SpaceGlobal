// R4 T535 (FR-024): antes de un cambio que puede estorbar a lo reservado, el catálogo pide permiso a reservas. PostgreSQL
// real; reservas es falso (sus reglas se prueban en su servicio).
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { appClient, startCatalogApp } from './catalog-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());
afterEach(() => {
  t.reservations.down = false;
  delete t.reservations.changes.refuse;
  delete t.reservations.changes.meanwhile;
  t.reservations.changes.asked.length = 0;
  t.reservations.changes.finished.length = 0;
  t.reservations.changes.open.clear();
  vi.restoreAllMocks();
});

const asked = () => t.reservations.changes.asked;
const finished = () => t.reservations.changes.finished.map((f) => f.applied);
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

interface Body {
  version: number;
  quantity?: number;
  space?: { capacity: number; features: unknown[] };
  stock?: { total: number; offered: number };
  establishment: { id: string };
}

async function setup(kind: 'SPACE' | 'FURNITURE' | 'TECHNICAL_STAFF') {
  const business = t.business();
  const home = business.place({ name: 'Sede Centro' });
  const other = business.place({ name: 'Sede Norte' });
  const root = `/companies/${business.companyId}/resources`;
  const id = randomUUID();
  const extra =
    kind === 'SPACE'
      ? { categoryCode: 'ROOM', space: { capacity: 10, features: [] } }
      : kind === 'FURNITURE'
        ? { categoryCode: 'CHAIR', quantity: 3 }
        : { categoryCode: 'SOUND_TECHNICIAN', quantity: 3 };
  await business.admin
    .send('post', root, {
      id,
      kind,
      establishmentId: home.establishmentId,
      name: 'Recurso inventado',
      description: 'Para las pruebas.',
      ...extra,
    })
    .expect(201);
  const url = `${root}/${id}`;
  const get = async () => (await business.admin.get(url).expect(200)).body as Body;
  const patch = async (body: object) => business.admin.send('patch', url, { version: (await get()).version, ...body });
  const move = (body: object, movementId = randomUUID()) =>
    business.admin.send('post', `${url}/movements`, { id: movementId, ...body });
  const units = async () =>
    ((await business.admin.get(`${url}/units`).expect(200)).body as { items: Array<{ id: string }> }).items.map(
      (u) => u.id,
    );
  return {
    ...business,
    home,
    other,
    id,
    url,
    get,
    patch,
    move,
    units,
    archive: () => business.admin.send('delete', url),
  };
}

describe('qué pregunta y qué no', () => {
  it('bajar el aforo pregunta; subirlo y corregir el nombre no', async () => {
    const r = await setup('SPACE');
    await r.patch({ space: { capacity: 12, features: [] } }).then((res) => expect(res.status).toBe(200));
    await r.patch({ name: 'Otro nombre' }).then((res) => expect(res.status).toBe(200));
    expect(asked()).toEqual([]);
    expect((await r.patch({ space: { capacity: 4, features: [] } })).status).toBe(200);
    expect(asked()).toEqual([{ scope: { resourceId: r.id }, kind: 'CAPACITY', value: 4 }]);
    expect(finished()).toEqual([true]);
  });

  it('pasarlo a otro establecimiento pregunta una vez, aunque cambien más cosas', async () => {
    const r = await setup('SPACE');
    const res = await r.patch({ establishmentId: r.other.establishmentId, space: { capacity: 4, features: [] } });
    expect(res.status).toBe(200);
    expect(asked()).toEqual([{ scope: { resourceId: r.id }, kind: 'MOVE' }]);
    expect(finished()).toEqual([true]);
  });

  it('bajar la cantidad de un servicio pregunta, con lo que había visto; subirla no', async () => {
    const r = await setup('TECHNICAL_STAFF');
    expect((await r.patch({ quantity: 4 })).status).toBe(200);
    expect(asked()).toEqual([]);
    expect((await r.patch({ quantity: 2 })).status).toBe(200);
    expect(asked()).toEqual([
      { scope: { resourceId: r.id }, kind: 'QUANTITY', value: 2, seenVersion: expect.any(Number) as number },
    ]);
  });

  it('archivar pregunta, y archivar lo archivado ya no', async () => {
    const r = await setup('SPACE');
    expect((await r.archive()).status).toBe(204);
    expect((await r.archive()).status).toBe(204);
    expect(asked()).toEqual([{ scope: { resourceId: r.id }, kind: 'ARCHIVE' }]);
  });

  it.each([
    ['una baja', { type: 'WRITE_OFF', reason: 'DAMAGE', quantity: 1 }],
    ['una salida', { type: 'EXIT', reason: 'RETURN', quantity: 1 }],
    ['un ajuste a menos', { type: 'ADJUSTMENT', direction: 'REMOVE', reason: 'COUNT_CORRECTION', quantity: 1 }],
    ['un traslado', { type: 'TRANSFER', reason: 'RELOCATION', quantity: 1 }],
  ])('%s dice cuál se va y cuáles quedan', async (_name, movement) => {
    const r = await setup('FURNITURE');
    const [a, b, c] = await r.units();
    const body = movement.type === 'TRANSFER' ? { ...movement, toEstablishmentId: r.other.establishmentId } : movement;
    expect((await r.move(body)).status).toBe(201);
    expect(asked()).toEqual([
      {
        scope: { resourceId: r.id },
        kind: 'UNITS_REMOVED',
        unitIds: [c],
        remainingUnitIds: [a, b],
        seenVersion: expect.any(Number) as number,
      },
    ]);
    expect(finished()).toEqual([true]);
  });

  it('una entrada, traer unidades de vuelta y dar de baja una que ya no se ofrecía no preguntan', async () => {
    const r = await setup('FURNITURE');
    expect((await r.move({ type: 'ENTRY', reason: 'PURCHASE', quantity: 1 })).status).toBe(201);
    const [first] = await r.units();
    const away = { type: 'TRANSFER', reason: 'RELOCATION', unitIds: [first] };
    await r.move({ ...away, toEstablishmentId: r.other.establishmentId });
    t.reservations.changes.asked.length = 0;
    expect((await r.move({ ...away, toEstablishmentId: r.home.establishmentId })).status).toBe(201);
    await r.move({ ...away, toEstablishmentId: r.other.establishmentId });
    t.reservations.changes.asked.length = 0;
    expect((await r.move({ type: 'WRITE_OFF', reason: 'DAMAGE', unitIds: [first] })).status).toBe(201);
    expect(asked()).toEqual([]);
  });

  it('repetir un movimiento ya hecho no vuelve a preguntar', async () => {
    const r = await setup('FURNITURE');
    const id = randomUUID();
    const body = { type: 'WRITE_OFF', reason: 'DAMAGE', quantity: 1 };
    await r.move(body, id);
    expect((await r.move(body, id)).status).toBe(201);
    expect(asked()).toHaveLength(1);
  });
});

const changesOf = (r: Awaited<ReturnType<typeof setup>>) => [
  ['aforo', () => r.patch({ space: { capacity: 1, features: [] } })],
  ['establecimiento', () => r.patch({ establishmentId: r.other.establishmentId })],
  ['archivar', () => r.archive()],
];

describe('si no se puede', () => {
  it.each([0, 1, 2])('con reservas que estorban se muestran y nada cambia (%i)', async (which) => {
    const r = await setup('SPACE');
    const before = await r.get();
    t.reservations.changes.refuse = BOOKED;
    const res = await (changesOf(r)[which]![1] as () => PromiseLike<{ status: number; body: unknown }>)();
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'BOOKED', current: BOOKED.body.current });
    expect(await r.get()).toEqual(before);
    expect(finished()).toEqual([]);
  });

  it('una baja que estorba no toca el inventario', async () => {
    const r = await setup('FURNITURE');
    t.reservations.changes.refuse = BOOKED;
    const res = await r.move({ type: 'WRITE_OFF', reason: 'DAMAGE', quantity: 1 });
    expect(res.status).toBe(409);
    expect((res.body as { code: string }).code).toBe('BOOKED');
    expect((await r.get()).stock).toMatchObject({ total: 3, offered: 3 });
  });

  it('con otro cambio en curso sobre lo mismo, espera y vuelve a pedir', async () => {
    const r = await setup('FURNITURE');
    t.reservations.changes.open.set(r.id, 'otro');
    setTimeout(() => t.reservations.changes.open.delete(r.id), 150);
    expect((await r.move({ type: 'WRITE_OFF', reason: 'DAMAGE', quantity: 1 })).status).toBe(201);
  });

  it('sin reservas: 503 y nada cambia', async () => {
    const space = await setup('SPACE');
    const chairs = await setup('FURNITURE');
    const before = await space.get();
    t.reservations.down = true;
    for (const res of [
      await space.patch({ space: { capacity: 1, features: [] } }),
      await space.archive(),
      await chairs.move({ type: 'WRITE_OFF', reason: 'DAMAGE', quantity: 1 }),
    ]) {
      expect(res.status).toBe(503);
      expect((res.body as { code: string }).code).toBe('CHANGE_UNCHECKED');
      expect(res.headers['retry-after']).toBe('5');
    }
    expect(await space.get()).toEqual(before);
    expect((await chairs.get()).stock).toMatchObject({ total: 3 });
    // Lo que no estorba sigue pudiéndose.
    expect((await space.patch({ name: 'Se puede igual' })).status).toBe(200);
  });

  it('si guardar tarda 15 s o más desde que se pidió, abandona y avisa que no se aplicó', async () => {
    const r = await setup('SPACE');
    const before = await r.get();
    const now = Date.now.bind(Date);
    t.reservations.changes.meanwhile = () => {
      vi.spyOn(Date, 'now').mockImplementation(() => now() + 15_000);
    };
    const res = await r.patch({ space: { capacity: 1, features: [] } });
    vi.restoreAllMocks();
    expect(res.status).toBe(503);
    expect(await r.get()).toEqual(before);
    expect(finished()).toEqual([false]);
  });

  it('mientras se espera el permiso no hay ninguna transacción abierta', async () => {
    const r = await setup('FURNITURE');
    const open: number[] = [];
    t.reservations.changes.meanwhile = async () => {
      const db = await appClient();
      try {
        const { rows } = await db.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE usename = current_user AND pid <> pg_backend_pid() AND xact_start IS NOT NULL`,
        );
        open.push(rows[0]!.n);
      } finally {
        await db.end();
      }
    };
    expect((await r.move({ type: 'WRITE_OFF', reason: 'DAMAGE', quantity: 1 })).status).toBe(201);
    expect(open).toEqual([0]);
  });
});
