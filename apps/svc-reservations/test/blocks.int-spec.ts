// R3 T431 y T432: bloqueos (FR-006, FR-010 a FR-012). Se escriben en hora del lugar y se guardan en UTC.
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, startReservationsApp } from './reservations-app.js';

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

const YEAR = new Date().getUTCFullYear() + 1;
/** Lo que se lee de las respuestas. */
interface Answer {
  code?: string;
  version?: number;
  ranges?: unknown[];
  unitCount?: number;
  items?: unknown[];
}
const answer = (res: { body: unknown }) => res.body as Answer;
const block = (extra: object = {}) => ({
  id: randomUUID(),
  from: `${YEAR}-03-06T18:00`,
  to: `${YEAR}-03-07T02:00`,
  type: 'MAINTENANCE',
  ...extra,
});
const stored = async (id: string) =>
  (await db.query('SELECT inicio, fin, anulado_en, anulado_por, creado_por FROM reservas.bloqueo WHERE id = $1', [id]))
    .rows[0] as { inicio: Date; fin: Date; anulado_en: Date | null; anulado_por: string | null; creado_por: string };

describe('bloquear un periodo', () => {
  it.each([
    ['America/Guayaquil', `${YEAR}-03-06T23:00:00.000Z`],
    ['Pacific/Galapagos', `${YEAR}-03-07T00:00:00.000Z`],
  ])('en %s se guarda el instante correcto y se lee en hora del lugar', async (timeZone, instant) => {
    const r = t.resource({ timeZone });
    const input = block();
    const res = await r.admin.block(r.id, input).expect(201);
    expect(res.body).toEqual({ ...input, unitCount: 0 });
    const row = await stored(input.id);
    expect(row.inicio.toISOString()).toBe(instant);
    expect(row.creado_por).toBe(r.admin.userId);
    expect((await r.member.blocks(r.id).expect(200)).body).toEqual({
      timeZone,
      items: [{ ...input, unitCount: 0 }],
    });
  });

  it('para algunas unidades; una ajena al recurso se rechaza', async () => {
    const units = [randomUUID(), randomUUID()];
    const r = t.resource({ unitIds: units });
    const input = block({ unitIds: [units[1]] });
    expect(answer(await r.admin.block(r.id, input).expect(201)).unitCount).toBe(1);
    const saved = await db.query('SELECT unidad_id FROM reservas.bloqueo_unidad WHERE bloqueo_id = $1', [input.id]);
    expect(saved.rows).toEqual([{ unidad_id: units[1] }]);
    const res = await r.admin.block(r.id, block({ unitIds: [units[0], randomUUID()] })).expect(422);
    expect(answer(res).code).toBe('UNIT_NOT_IN_RESOURCE');
    // La lista dice cuántas, sin sus ids: con 200 bloqueos de 1000 unidades agotaba la memoria del servicio.
    const { id, from, to, type } = input;
    expect(answer(await r.admin.blocks(r.id).expect(200)).items).toEqual([{ id, from, to, type, unitCount: 1 }]);
  });

  it('termina antes de empezar, o a la vez: se rechaza', async () => {
    const r = t.resource();
    for (const to of [`${YEAR}-03-06T17:30`, `${YEAR}-03-06T18:00`]) {
      const res = await r.admin.block(r.id, block({ to })).expect(422);
      expect(answer(res).code).toBe('END_BEFORE_START');
    }
  });

  it('uno que ya terminó se rechaza; uno en curso se admite y se ve', async () => {
    const r = t.resource();
    const past = await r.admin.block(r.id, block({ from: '2020-01-01T10:00', to: '2020-01-01T12:00' })).expect(422);
    expect(answer(past).code).toBe('BLOCK_IN_THE_PAST');
    await r.admin.block(r.id, block({ from: '2020-01-01T10:00' })).expect(201);
    expect(answer(await r.admin.blocks(r.id).expect(200)).items).toHaveLength(1);
  });

  it('rechaza fuera de media hora, tipos y campos desconocidos', async () => {
    const r = t.resource();
    for (const extra of [{ from: `${YEAR}-03-06T18:15` }, { type: 'PARTY' }, { note: 'x' }, { id: 'abc' }]) {
      await r.admin.block(r.id, block(extra)).expect(400);
    }
  });

  it('repetir el envío no crea otro, y confirma aunque ya no cumpla', async () => {
    const units = [randomUUID()];
    const r = t.resource({ unitIds: units });
    const input = block({ unitIds: units });
    const results = await Promise.all([r.admin.block(r.id, input), r.admin.block(r.id, input)]);
    expect(results.map((res) => res.status)).toEqual([201, 201]);
    r.change({ unitIds: [] });
    await r.admin.block(r.id, input).expect(201);
    expect(answer(await r.admin.blocks(r.id).expect(200)).items).toHaveLength(1);
  });

  it('el mismo id con otros datos, o de un bloqueo anulado, no se confirma', async () => {
    const r = t.resource();
    const input = block();
    await r.admin.block(r.id, input).expect(201);
    const other = await r.admin.block(r.id, { ...input, type: 'OTHER' }).expect(409);
    expect(answer(other).code).toBe('BLOCK_MISMATCH');
    await r.admin.cancelBlock(r.id, input.id).expect(204);
    await r.admin.block(r.id, input).expect(409);
  });

  it('el id de un bloqueo de otro recurso: 404', async () => {
    const mine = t.resource();
    const theirs = t.resource();
    const input = block();
    await theirs.admin.block(theirs.id, input).expect(201);
    await mine.admin.block(mine.id, input).expect(404);
  });

  it('no más de 200 sin terminar', async () => {
    const r = t.resource();
    await db.query(
      `INSERT INTO reservas.bloqueo (id, recurso_id, inicio, fin, tipo, creado_por)
       SELECT gen_random_uuid(), $1, now(), now() + interval '1 day', 'OTHER', $2 FROM generate_series(1, 199)`,
      [r.id, r.admin.userId],
    );
    const results = await Promise.all([1, 2, 3].map(() => r.admin.block(r.id, block())));
    expect(results.map((res) => res.status).sort()).toEqual([201, 422, 422]);
    expect((results.find((res) => res.status === 422)?.body as Answer | undefined)?.code).toBe('BLOCK_LIMIT');
  });
});

describe('anular', () => {
  it('deja de verse y queda guardado con quién lo anuló', async () => {
    const r = t.resource();
    const input = block();
    await r.admin.block(r.id, input).expect(201);
    await r.admin.cancelBlock(r.id, input.id).expect(204);
    await r.admin.cancelBlock(r.id, input.id).expect(204);
    expect(answer(await r.admin.blocks(r.id).expect(200)).items).toEqual([]);
    const row = await stored(input.id);
    expect(row.anulado_en).not.toBeNull();
    expect(row.anulado_por).toBe(r.admin.userId);
  });

  it('miembro 403; de otro negocio, de otro recurso o que no existe 404', async () => {
    const r = t.resource();
    const other = t.resource();
    const input = block();
    await r.admin.block(r.id, input).expect(201);
    await r.member.cancelBlock(r.id, input.id).expect(403);
    await r.member.block(r.id, block()).expect(403);
    await other.admin.cancelBlock(r.id, input.id).expect(404);
    await other.admin.cancelBlock(other.id, input.id).expect(404);
    await r.admin.cancelBlock(r.id, randomUUID()).expect(404);
    await r.admin.cancelBlock(r.id, 'abc').expect(404);
    expect((await stored(input.id)).anulado_en).toBeNull();
  });

  it('el servicio no puede borrar bloqueos ni cambiar sus fechas', async () => {
    for (const sql of [
      'DELETE FROM reservas.bloqueo',
      'UPDATE reservas.bloqueo SET fin = now()',
      'DELETE FROM reservas.bloqueo_unidad',
      'DELETE FROM reservas.horario',
    ]) {
      await expect(db.query(sql), sql).rejects.toMatchObject({ code: '42501' });
    }
  });
});
