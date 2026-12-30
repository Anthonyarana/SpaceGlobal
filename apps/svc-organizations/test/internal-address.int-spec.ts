// R4 T545 y T546 (FR-017): la dirección de un establecimiento para quien reservó. Solo reservas la pide y cada vez queda
// registrado, sin la dirección en el registro.
import { randomUUID } from 'node:crypto';
import { InternalListener } from '@spaceglobal/service-kit';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { companyBody, establishmentBody, startCompaniesApp } from './companies-app.js';
import { connectAs } from './support.js';

const TOKEN = 'token-de-reservas-solo-para-pruebas-987654321';
const CATALOG = 'token-del-catalogo-solo-para-pruebas-987654321';
const STREET = 'Calle Inventada 45 y Pasaje Sin Nombre';

let t: Awaited<ReturnType<typeof startCompaniesApp>>;
let db: pg.Client;
let internalUrl: string;

beforeAll(async () => {
  t = await startCompaniesApp({ reservationsToken: TOKEN, catalogToken: CATALOG });
  const port = await t.app.get(InternalListener).listen(t.app, 0, '127.0.0.1');
  internalUrl = `http://127.0.0.1:${port}`;
  const connected = await connectAs(inject('db').superuser, 'sg_organizations');
  if (!connected.ok) throw new Error(connected.code);
  db = connected.client;
});
afterAll(async () => {
  await db.end();
  await t.close();
});

const ask = (body: object, token: string | null = TOKEN) => {
  const req = request(internalUrl).post('/internal/reservations/address');
  if (token !== null) req.set('Authorization', `Bearer ${token}`);
  return req.send(body);
};

async function place() {
  const owner = t.person();
  const companyId = ((await owner.register(companyBody()).expect(201)).body as { id: string }).id;
  const created = await owner.addEstablishment(companyId, establishmentBody({ address: STREET })).expect(201);
  const establishmentId = (created.body as { id: string }).id;
  return { companyId, establishmentId };
}

const logged = async (establishmentId: string) =>
  (
    await db.query<{ actor_usuario_id: string; empresa_id: string; detalle: object; todo: string }>(
      `SELECT actor_usuario_id, empresa_id, detalle, to_jsonb(r)::text AS todo FROM organizacion.registro_actividad r
        WHERE tipo = 'DIRECCION_CONSULTADA' AND objeto_id = $1 ORDER BY ocurrido_en`,
      [establishmentId],
    )
  ).rows;

describe('POST /internal/reservations/address', () => {
  it('da la dirección con su ciudad y provincia, y queda registrado quién la vio y por cuál reserva', async () => {
    const { companyId, establishmentId } = await place();
    const userId = randomUUID();
    const bookingId = randomUUID();
    const body = { userId, companyId, establishmentId, bookingId };
    const res = await ask(body).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { address } = res.body as { address: string };
    expect(address.startsWith(`${STREET}, `)).toBe(true);
    expect(address.split(', ')).toHaveLength(3);
    await ask(body).expect(200);
    const rows = await logged(establishmentId);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ actor_usuario_id: userId, empresa_id: companyId, detalle: { reservaId: bookingId } });
    expect(rows[0]!.todo).not.toContain('Calle Inventada');
  });

  it('un establecimiento de otro negocio no existe y no registra nada', async () => {
    const a = await place();
    const b = await place();
    const body = { userId: randomUUID(), bookingId: randomUUID(), companyId: a.companyId };
    await ask({ ...body, establishmentId: b.establishmentId }).expect(404);
    await ask({ ...body, establishmentId: randomUUID() }).expect(404);
    expect(await logged(b.establishmentId)).toEqual([]);
  });

  it('solo con el token de reservas y con los datos exactos', async () => {
    const { companyId, establishmentId } = await place();
    const body = { userId: randomUUID(), companyId, establishmentId, bookingId: randomUUID() };
    await ask(body, null).expect(403);
    await ask(body, CATALOG).expect(403);
    await ask({ ...body, extra: 1 }).expect(400);
    expect(await logged(establishmentId)).toEqual([]);
  });
});
