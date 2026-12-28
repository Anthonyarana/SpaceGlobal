// R3 T426 y T427: movimientos de inventario (spec 004, FR-005, FR-006 y FR-042) sobre PostgreSQL real. Datos
// inventados; los servidores de identidad y de organizaciones son falsos.
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { appClient, startCatalogApp } from './catalog-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());

interface Stock {
  total: number;
  offered: number;
  elsewhere: number;
}
interface Movement {
  id: string;
  type: string;
  direction: string | null;
  reason: string;
  quantity: number;
  createdAt: string;
  by: string | null;
  note: string | null;
  from: string[];
  to: string | null;
  codes: string[];
}
const result = (res: { body: unknown }) => res.body as { offerPaused: boolean; stock: Stock };
const history = (res: { body: unknown }) => res.body as { items: Movement[]; total: number; page: number };
const codeOf = (res: { body: unknown }) => (res.body as { code: string }).code;

function business({ verified = true } = {}) {
  const base = t.business({ verified });
  const home = base.place({ name: 'Sede Centro' });
  const other = base.place({ name: 'Bodega Norte' });
  const root = `/companies/${base.companyId}/resources`;
  const register = async (quantity: number, extra: object = {}) => {
    const id = randomUUID();
    await base.admin
      .send('post', root, {
        id,
        kind: 'FURNITURE',
        categoryCode: 'CHAIR',
        establishmentId: home.establishmentId,
        name: 'Silla de oficina',
        description: 'Con ruedas y apoyo para los brazos.',
        quantity,
        ...extra,
      })
      .expect(201);
    return { id, url: `${root}/${id}` };
  };
  const move = (url: string, body: object) =>
    base.admin.send('post', `${url}/movements`, { id: randomUUID(), ...body });
  const entry = (url: string, quantity: number) => move(url, { type: 'ENTRY', reason: 'PURCHASE', quantity });
  const writeOff = (url: string, what: object) => move(url, { type: 'WRITE_OFF', reason: 'DAMAGE', ...what });
  const transfer = (url: string, what: object, toEstablishmentId = other.establishmentId) =>
    move(url, { type: 'TRANSFER', reason: 'RELOCATION', toEstablishmentId, ...what });
  const stock = async (url: string) =>
    ((await base.admin.get(url).expect(200)).body as { stock: Stock; quantity: number }).stock;
  const units = async (url: string, page = 1) =>
    (await base.admin.get(`${url}/units?page=${page}`).expect(200)).body as {
      items: Array<{ id: string; code: string; establishmentId: string; establishmentName: string }>;
      total: number;
    };
  const movements = async (url: string, page = 1) =>
    history(await base.admin.get(`${url}/movements?page=${page}`).expect(200));
  return { ...base, home, other, root, register, move, entry, writeOff, transfer, stock, units, movements };
}

async function query<T extends object>(sql: string, values: unknown[] = []) {
  const db = await appClient();
  try {
    return (await db.query<T>(sql, values)).rows;
  } finally {
    await db.end();
  }
}
async function asMigrator() {
  const { host, port, migrator } = inject('db');
  const db = new Client({ host, port, database: 'sg_catalog', user: migrator.user, password: migrator.password });
  await db.connect();
  return db;
}
const counts = async (resourceId: string) =>
  (
    await query<{ active: number; units: number; movements: number }>(
      `SELECT (SELECT count(*)::int FROM catalogo.unidad_inventario WHERE recurso_id = $1 AND retirado_en IS NULL) AS active,
              (SELECT count(*)::int FROM catalogo.unidad_inventario WHERE recurso_id = $1) AS units,
              (SELECT count(*)::int FROM catalogo.movimiento_inventario WHERE recurso_id = $1) AS movements`,
      [resourceId],
    )
  )[0]!;

describe('dos movimientos a la vez (T426)', () => {
  it('dos bajas que juntas pasan de lo que hay: solo una entra', async () => {
    const b = business();
    // Varias veces: sin el bloqueo del recurso, alguna vuelta deja pasar las dos.
    for (let round = 0; round < 6; round++) {
      const { id, url } = await b.register(5);
      const answers = await Promise.all([b.writeOff(url, { quantity: 3 }), b.writeOff(url, { quantity: 3 })]);
      expect(answers.map((a) => a.status).sort()).toEqual([201, 409]);
      expect(codeOf(answers.find((a) => a.status === 409)!)).toBe('NOT_ENOUGH_STOCK');
      expect(await counts(id)).toEqual({ active: 2, units: 5, movements: 1 });
    }
  });

  it('una salida y un traslado no usan la misma unidad', async () => {
    const b = business();
    const { id, url } = await b.register(2);
    const [unit] = (await b.units(url)).items;
    const answers = await Promise.all([
      b.move(url, { type: 'EXIT', reason: 'RETURN', unitIds: [unit!.id] }),
      b.writeOff(url, { unitIds: [unit!.id] }),
      b.transfer(url, { unitIds: [unit!.id] }),
    ]);
    const won = answers.filter((a) => a.status === 201);
    // El traslado puede ir antes de la salida o de la baja, nunca después; de salida y baja, solo una.
    expect(won.length).toBeGreaterThanOrEqual(1);
    expect(answers.slice(0, 2).filter((a) => a.status === 201).length).toBeLessThanOrEqual(1);
    expect((await counts(id)).active).toBeGreaterThanOrEqual(1);
  });

  it('muchas salidas a la vez dejan exactamente cero, nunca menos', async () => {
    const b = business();
    const { id, url } = await b.register(10);
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => b.move(url, { type: 'EXIT', reason: 'RETURN', quantity: 2 })),
    );
    expect(answers.filter((a) => a.status === 201)).toHaveLength(5);
    expect(answers.filter((a) => a.status === 409)).toHaveLength(3);
    expect(await counts(id)).toEqual({ active: 0, units: 10, movements: 5 });
  });

  it('el mismo id enviado dos veces a la vez se registra una vez', async () => {
    const b = business();
    const { id, url } = await b.register(5);
    const body = { id: randomUUID(), type: 'ENTRY', reason: 'PURCHASE', quantity: 3 };
    const answers = await Promise.all([
      b.admin.send('post', `${url}/movements`, body),
      b.admin.send('post', `${url}/movements`, body),
    ]);
    expect(answers.map((a) => a.status)).toEqual([201, 201]);
    expect(await counts(id)).toEqual({ active: 8, units: 8, movements: 1 });
  });
});

describe('los cinco movimientos (T427)', () => {
  it('entrada: crea unidades y sigue la numeración de códigos', async () => {
    const b = business();
    const { url } = await b.register(50);
    const res = await b.entry(url, 10).expect(201);
    expect(result(res)).toEqual({ offerPaused: false, stock: { total: 60, offered: 60, elsewhere: 0 } });
    const second = await b.units(url, 2);
    expect(second.total).toBe(60);
    expect(second.items.at(-1)!.code).toBe('SIL-0060');
  });

  it('salida, baja y ajuste restan; las retiradas conservan su código y no se ofrecen', async () => {
    const b = business();
    const { id, url } = await b.register(10);
    const first = (await b.units(url)).items;
    await b.writeOff(url, { unitIds: [first[0]!.id] }).expect(201);
    await b.move(url, { type: 'EXIT', reason: 'RETURN', quantity: 2 }).expect(201);
    await b.move(url, { type: 'ADJUSTMENT', direction: 'REMOVE', reason: 'COUNT_CORRECTION', quantity: 1 }).expect(201);
    expect(await b.stock(url)).toEqual({ total: 6, offered: 6, elsewhere: 0 });
    // Por cantidad salen las de número más alto.
    expect((await b.units(url)).items.map((u) => u.code)).toEqual(
      ['0002', '0003', '0004', '0005', '0006', '0007'].map((n) => `SIL-${n}`),
    );
    expect(await counts(id)).toMatchObject({ active: 6, units: 10 });
    // El código de la retirada sigue siendo suyo.
    await b.entry(url, 1).expect(201);
    expect((await b.units(url)).items.map((u) => u.code)).toContain('SIL-0011');
    const res = await b.admin.send('patch', `/companies/${b.companyId}/units/${first[1]!.id}`, {
      code: 'SIL-0001',
      previousCode: 'SIL-0002',
    });
    expect(res.status).toBe(409);
    expect(codeOf(res)).toBe('CODE_TAKEN');
    const gone = await b.admin.send('patch', `/companies/${b.companyId}/units/${first[0]!.id}`, {
      code: 'OTRO-1',
      previousCode: 'SIL-0001',
    });
    expect(codeOf(gone)).toBe('UNIT_NOT_AVAILABLE');
    expect(codeOf(await b.writeOff(url, { unitIds: [first[0]!.id] }).expect(409))).toBe('UNIT_NOT_AVAILABLE');
  });

  it('un ajuste también suma', async () => {
    const b = business();
    const { url } = await b.register(2);
    await b.move(url, { type: 'ADJUSTMENT', direction: 'ADD', reason: 'COUNT_CORRECTION', quantity: 3 }).expect(201);
    expect(await b.stock(url)).toEqual({ total: 5, offered: 5, elsewhere: 0 });
  });

  it('se pueden elegir las 1000 a la vez', async () => {
    const b = business();
    const { id, url } = await b.register(1000);
    const all = await query<{ id: string }>('SELECT id FROM catalogo.unidad_inventario WHERE recurso_id = $1', [id]);
    const res = await b.transfer(url, { unitIds: all.map((u) => u.id) }).expect(201);
    expect(result(res).stock).toEqual({ total: 1000, offered: 0, elsewhere: 1000 });
  });

  it('un traslado resta de lo que se ofrece, y se puede traer de vuelta', async () => {
    const b = business();
    const { url } = await b.register(20);
    const res = await b.transfer(url, { quantity: 10 }).expect(201);
    expect(result(res).stock).toEqual({ total: 20, offered: 10, elsewhere: 10 });
    const away = (await b.units(url)).items.filter((u) => u.establishmentName === 'Bodega Norte');
    expect(away).toHaveLength(10);
    expect(away.every((u) => u.establishmentId === b.other.establishmentId)).toBe(true);
    // Nunca a donde ya está.
    expect(codeOf(await b.transfer(url, { unitIds: [away[0]!.id] }).expect(422))).toBe('SAME_ESTABLISHMENT');
    expect(codeOf(await b.transfer(url, { quantity: 1 }, b.home.establishmentId).expect(422))).toBe(
      'SAME_ESTABLISHMENT',
    );
    await b.transfer(url, { unitIds: [away[0]!.id] }, b.home.establishmentId).expect(201);
    expect(await b.stock(url)).toEqual({ total: 20, offered: 11, elsewhere: 9 });
    // Por cantidad solo cuentan las que están en el establecimiento del recurso.
    expect(codeOf(await b.writeOff(url, { quantity: 12 }).expect(409))).toBe('NOT_ENOUGH_STOCK');
    await b.writeOff(url, { unitIds: [away[1]!.id] }).expect(201);
    expect(await b.stock(url)).toEqual({ total: 19, offered: 11, elsewhere: 8 });
  });

  it('el destino es otro establecimiento activo del mismo negocio', async () => {
    const b = business();
    const foreign = business();
    const closed = b.place({ name: 'Cerrada', active: false });
    const { id, url } = await b.register(3);
    await b.transfer(url, { quantity: 1 }, foreign.home.establishmentId).expect(404);
    await b.transfer(url, { quantity: 1 }, randomUUID()).expect(404);
    expect(codeOf(await b.transfer(url, { quantity: 1 }, closed.establishmentId).expect(422))).toBe(
      'ESTABLISHMENT_INACTIVE',
    );
    expect((await counts(id)).movements).toBe(0);
  });

  it('una entrada no llega a un establecimiento desactivado', async () => {
    const b = business();
    const { url } = await b.register(3);
    b.home.active = false;
    expect(codeOf(await b.entry(url, 1).expect(422))).toBe('ESTABLISHMENT_INACTIVE');
    await b.writeOff(url, { quantity: 1 }).expect(201);
  });

  it('una entrada que pase de 1000 se rechaza entera; las retiradas no ocupan lugar', async () => {
    const b = business();
    const { id, url } = await b.register(998);
    expect(codeOf(await b.entry(url, 3).expect(422))).toBe('UNIT_LIMIT');
    expect(await counts(id)).toEqual({ active: 998, units: 998, movements: 0 });
    await b.entry(url, 2).expect(201);
    await b.writeOff(url, { quantity: 1 }).expect(201);
    await b.entry(url, 1).expect(201);
    expect(await counts(id)).toEqual({ active: 1000, units: 1001, movements: 3 });
  });

  it.each([
    ['WRITE_OFF', 'PURCHASE', { quantity: 1 }],
    ['WRITE_OFF', 'RETURN', { quantity: 1 }],
    ['ENTRY', 'DAMAGE', { quantity: 1 }],
    ['ENTRY', 'LOSS', { quantity: 1 }],
    ['EXIT', 'PURCHASE', { quantity: 1 }],
    ['TRANSFER', 'DAMAGE', { quantity: 1 }],
    ['ADJUSTMENT', 'PURCHASE', { quantity: 1, direction: 'ADD' }],
    ['ENTRY', 'BECAUSE', { quantity: 1 }],
  ])('%s con motivo %s no tiene sentido', async (type, reason, extra) => {
    const b = business();
    const { id, url } = await b.register(2);
    await b
      .move(url, {
        type,
        reason,
        toEstablishmentId: type === 'TRANSFER' ? b.other.establishmentId : undefined,
        ...extra,
      })
      .expect(400);
    expect((await counts(id)).movements).toBe(0);
  });

  it.each([
    { type: 'ENTRY', reason: 'PURCHASE' },
    { type: 'ENTRY', reason: 'PURCHASE', quantity: 0 },
    { type: 'ENTRY', reason: 'PURCHASE', quantity: 1.5 },
    { type: 'ENTRY', reason: 'PURCHASE', quantity: '2' },
    { type: 'ENTRY', reason: 'PURCHASE', unitIds: [randomUUID()] },
    { type: 'EXIT', reason: 'RETURN' },
    { type: 'EXIT', reason: 'RETURN', quantity: 1, unitIds: [randomUUID()] },
    { type: 'EXIT', reason: 'RETURN', unitIds: [] },
    { type: 'ADJUSTMENT', reason: 'OTHER', quantity: 1 },
    { type: 'TRANSFER', reason: 'RELOCATION', quantity: 1 },
    { type: 'EXIT', reason: 'RETURN', quantity: 1, direction: 'ADD' },
    { type: 'EXIT', reason: 'RETURN', quantity: 1, note: 'x' },
    { type: 'EXIT', reason: 'RETURN', quantity: 1, userId: randomUUID() },
  ])('no acepta %o', async (body) => {
    const b = business();
    const { id, url } = await b.register(2);
    await b.move(url, body).expect(400);
    expect((await counts(id)).movements).toBe(0);
  });

  it('un espacio y un servicio no tienen inventario', async () => {
    const b = business();
    const service = await b.register(3, { kind: 'TECHNICAL_STAFF', categoryCode: 'SOUND_TECHNICIAN' });
    expect(codeOf(await b.entry(service.url, 1).expect(422))).toBe('NO_INVENTORY');
    expect((await b.admin.get(service.url).expect(200)).body).not.toHaveProperty('stock');
  });
});

describe('repetir un movimiento', () => {
  it('con el mismo id no lo duplica, y con otros datos avisa sin cambiar nada', async () => {
    const b = business();
    const { id, url } = await b.register(10);
    const body = { id: randomUUID(), type: 'EXIT', reason: 'RETURN', quantity: 2, note: 'Caja devuelta' };
    await b.admin.send('post', `${url}/movements`, body).expect(201);
    await b.admin.send('post', `${url}/movements`, body).expect(201);
    for (const changed of [
      { quantity: 3 },
      { reason: 'OTHER' },
      { type: 'WRITE_OFF', reason: 'OTHER' },
      { note: 'Otra nota' },
      { note: undefined },
      { quantity: undefined, unitIds: (await b.units(url)).items.slice(0, 2).map((u) => u.id) },
    ]) {
      const res = await b.admin.send('post', `${url}/movements`, { ...body, ...changed });
      expect(res.status, JSON.stringify(changed)).toBe(409);
      expect(codeOf(res)).toBe('MOVEMENT_MISMATCH');
    }
    // Tampoco sirve para otro recurso.
    const second = await b.register(5);
    expect(codeOf(await b.admin.send('post', `${second.url}/movements`, body).expect(409))).toBe('MOVEMENT_MISMATCH');
    expect(await counts(id)).toEqual({ active: 8, units: 10, movements: 1 });
  });

  it('con unidades elegidas compara cuáles, sin importar el orden', async () => {
    const b = business();
    const { id, url } = await b.register(4);
    const [a, c, d] = (await b.units(url)).items;
    const body = { id: randomUUID(), type: 'WRITE_OFF', reason: 'DAMAGE', unitIds: [a!.id, c!.id] };
    await b.admin.send('post', `${url}/movements`, body).expect(201);
    await b.admin.send('post', `${url}/movements`, { ...body, unitIds: [c!.id, a!.id] }).expect(201);
    await b.admin.send('post', `${url}/movements`, { ...body, unitIds: [a!.id, d!.id] }).expect(409);
    expect(await counts(id)).toEqual({ active: 2, units: 4, movements: 1 });
  });

  it('la respuesta perdida se repite aunque el destino ya se haya desactivado', async () => {
    const b = business();
    const { url } = await b.register(2);
    const body = {
      id: randomUUID(),
      type: 'TRANSFER',
      reason: 'RELOCATION',
      quantity: 1,
      toEstablishmentId: b.other.establishmentId,
    };
    await b.admin.send('post', `${url}/movements`, body).expect(201);
    b.other.active = false;
    await b.admin.send('post', `${url}/movements`, body).expect(201);
  });
});

describe('el historial no se toca', () => {
  it('ni el servicio ni quien migra lo pueden editar o borrar', async () => {
    const b = business();
    const { id, url } = await b.register(2);
    await b.writeOff(url, { quantity: 1, note: 'Pata rota' }).expect(201);
    const attempts = [
      'UPDATE catalogo.movimiento_inventario SET cantidad = 2',
      'DELETE FROM catalogo.movimiento_inventario',
      'TRUNCATE catalogo.movimiento_inventario CASCADE',
      'UPDATE catalogo.movimiento_unidad SET origen_id = gen_random_uuid()',
      'DELETE FROM catalogo.movimiento_unidad',
      'TRUNCATE catalogo.movimiento_unidad',
      "UPDATE catalogo.nota_movimiento SET texto = 'otra'",
    ];
    const app = await appClient();
    const owner = await asMigrator();
    for (const sql of attempts) {
      await expect(app.query(sql), sql).rejects.toMatchObject({ code: '42501' });
      await expect(owner.query(sql), sql).rejects.toThrow(/historial/i);
    }
    await app.end();
    await owner.end();
    expect((await counts(id)).movements).toBe(1);
  });

  it('la nota se quita y no queda guardada en otra parte', async () => {
    const b = business();
    const { id, url } = await b.register(3);
    const body = {
      id: randomUUID(),
      type: 'EXIT',
      reason: 'RETURN',
      quantity: 1,
      note: 'Se la llevó Zutano Inventado',
    };
    await b.admin.send('post', `${url}/movements`, body).expect(201);
    expect((await b.movements(url)).items[0]!.note).toBe('Se la llevó Zutano Inventado');
    const before = (await b.movements(url)).items[0]!;
    await b.admin.send('delete', `${url}/movements/${body.id}/note`).expect(204);
    await b.admin.send('delete', `${url}/movements/${body.id}/note`).expect(204);
    expect((await b.movements(url)).items[0]).toEqual({ ...before, note: null });
    const owner = await asMigrator();
    const tables = await owner.query<{ name: string }>(
      `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'catalogo'`,
    );
    for (const { name } of tables.rows) {
      const found = await owner.query(`SELECT 1 FROM catalogo."${name}" x WHERE to_jsonb(x)::text LIKE '%Zutano%'`);
      expect(found.rowCount, name).toBe(0);
    }
    await owner.end();
    // Reintentar después de quitarla no la devuelve.
    await b.admin.send('post', `${url}/movements`, body).expect(201);
    expect((await b.movements(url)).items[0]!.note).toBeNull();
    expect((await counts(id)).movements).toBe(1);
  });
});

describe('el historial', () => {
  it('dice qué, cuántas, dónde, cuándo y quién, con los nombres que da identidad', async () => {
    const b = business();
    const { url } = await b.register(5);
    t.identity.names.set(b.admin.userId, 'Ana Inventada');
    await b.transfer(url, { quantity: 2 }).expect(201);
    t.identity.asked.length = 0;
    const page = await b.movements(url);
    expect(page).toMatchObject({ total: 1, page: 1 });
    expect(page.items[0]).toMatchObject({
      type: 'TRANSFER',
      direction: null,
      reason: 'RELOCATION',
      quantity: 2,
      by: 'Ana Inventada',
      note: null,
      from: ['Sede Centro'],
      to: 'Bodega Norte',
      codes: ['SIL-0004', 'SIL-0005'],
    });
    expect(Date.parse(page.items[0]!.createdAt)).toBeGreaterThan(Date.now() - 60_000);
    expect(t.identity.asked).toEqual([
      { purpose: 'INVENTORY_HISTORY', fields: ['name'], userIds: [b.admin.userId], requesterUserId: b.admin.userId },
    ]);
    // El catálogo no guarda nombres.
    const rows = await query(`SELECT * FROM catalogo.movimiento_inventario WHERE empresa_id = $1`, [b.companyId]);
    expect(JSON.stringify(rows)).not.toContain('Ana Inventada');
  });

  it('si identidad no responde los nombres, se muestra igual', async () => {
    const b = business();
    const { url } = await b.register(2);
    await b.writeOff(url, { quantity: 1 }).expect(201);
    t.identity.namesDown = true;
    try {
      expect((await b.movements(url)).items[0]).toMatchObject({ by: null, quantity: 1 });
    } finally {
      t.identity.namesDown = false;
    }
  });

  it('lo más nuevo primero, de 20 en 20', async () => {
    const b = business();
    const { url } = await b.register(1);
    for (let i = 0; i < 21; i++) await b.entry(url, 1).expect(201);
    await b.writeOff(url, { quantity: 1 }).expect(201);
    const first = await b.movements(url);
    expect(first.total).toBe(22);
    expect(first.items).toHaveLength(20);
    expect(first.items[0]!.type).toBe('WRITE_OFF');
    expect((await b.movements(url, 2)).items).toHaveLength(2);
  });

  it('mover el recurso entero queda en el historial con sus unidades', async () => {
    const b = business();
    const { url } = await b.register(4);
    await b.transfer(url, { quantity: 1 }).expect(201);
    await b.writeOff(url, { quantity: 1 }).expect(201);
    const third = b.place({ name: 'Sede Sur' });
    await b.admin.send('patch', url, { version: 1, establishmentId: third.establishmentId }).expect(200);
    // Repetirlo no anota otro.
    await b.admin.send('patch', url, { version: 1, establishmentId: third.establishmentId }).expect(200);
    const page = await b.movements(url);
    expect(page.total).toBe(3);
    expect(page.items[0]).toMatchObject({ type: 'TRANSFER', reason: 'RELOCATION', quantity: 3, to: 'Sede Sur' });
    expect(page.items[0]!.from.sort()).toEqual(['Bodega Norte', 'Sede Centro']);
    expect(await b.stock(url)).toEqual({ total: 3, offered: 3, elsewhere: 0 });
  });

  it('un recurso de antes, sin historial, funciona igual', async () => {
    const b = business();
    const { url } = await b.register(2);
    expect(await b.movements(url)).toMatchObject({ items: [], total: 0 });
    expect(await b.stock(url)).toEqual({ total: 2, offered: 2, elsewhere: 0 });
  });
});

describe('quién puede', () => {
  it('solo quien administra ve el historial, registra y quita notas', async () => {
    const b = business();
    const { id, url } = await b.register(2);
    const movement = randomUUID();
    await b.admin
      .send('post', `${url}/movements`, { id: movement, type: 'ENTRY', reason: 'PURCHASE', quantity: 1 })
      .expect(201);
    expect(codeOf(await b.member.get(`${url}/movements`).expect(403))).toBe('FORBIDDEN_ROLE');
    await b.member
      .send('post', `${url}/movements`, { id: randomUUID(), type: 'ENTRY', reason: 'PURCHASE', quantity: 1 })
      .expect(403);
    await b.member.send('delete', `${url}/movements/${movement}/note`).expect(403);
    await t.anonymous().get(`${url}/movements`).expect(401);
    // El miembro sí ve las existencias.
    expect(((await b.member.get(url).expect(200)).body as { stock: Stock }).stock.total).toBe(3);
    expect((await counts(id)).movements).toBe(1);
  });

  it('un negocio sin verificar no registra movimientos', async () => {
    const b = business({ verified: false });
    await b.admin
      .send('post', `${b.root}/${randomUUID()}/movements`, {
        id: randomUUID(),
        type: 'ENTRY',
        reason: 'PURCHASE',
        quantity: 1,
      })
      .expect(403);
  });

  it('lo de otro negocio responde 404, también mezclando ids', async () => {
    const mine = business();
    const theirs = business();
    const my = await mine.register(3);
    const their = await theirs.register(3);
    const theirMovement = randomUUID();
    const body = { id: theirMovement, type: 'ENTRY', reason: 'PURCHASE', quantity: 1, note: 'Nota ajena' };
    await theirs.admin.send('post', `${their.url}/movements`, body).expect(201);
    const [theirUnit] = (await theirs.units(their.url)).items;
    const crossed = `${mine.root}/${their.id}`;
    await mine.admin.get(`${crossed}/movements`).expect(404);
    await mine.entry(crossed, 1).expect(404);
    await mine.admin.get(`${their.url}/movements`).expect(404);
    await mine.admin.send('delete', `${my.url}/movements/${theirMovement}/note`).expect(404);
    await mine.admin.send('delete', `${crossed}/movements/${theirMovement}/note`).expect(404);
    await mine.admin.send('post', `${my.url}/movements`, body).expect(404);
    await mine.writeOff(my.url, { unitIds: [theirUnit!.id] }).expect(404);
    const second = await mine.register(2);
    const [other] = (await mine.units(second.url)).items;
    await mine.writeOff(my.url, { unitIds: [other!.id] }).expect(404);
    await mine.admin.send('delete', `${second.url}/movements/${randomUUID()}/note`).expect(404);
    expect(await counts(my.id)).toEqual({ active: 3, units: 3, movements: 0 });
    expect((await theirs.movements(their.url)).items[0]!.note).toBe('Nota ajena');
  });

  it('un recurso archivado ya no admite movimientos', async () => {
    const b = business();
    const { url } = await b.register(1);
    await b.admin.send('delete', url).expect(204);
    await b.entry(url, 1).expect(404);
    await b.admin.get(`${url}/movements`).expect(404);
  });
});
