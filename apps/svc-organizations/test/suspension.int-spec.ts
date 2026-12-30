// R4 T557 (FR-025): al suspender, la veda en reservas, el aviso guardado en la misma transacción, su entrega por un
// Redis real y la ruta del repaso. Todo inventado.
import { randomUUID } from 'node:crypto';
import { companySuspendedSchema, ORGANIZATIONS_STREAM, suspensionsSchema } from '@spaceglobal/contracts';
import { InternalListener } from '@spaceglobal/service-kit';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { OutboxRelay } from '../src/events/outbox-relay.js';
import { companyBody, ORIGIN, startCompaniesApp } from './companies-app.js';
import { startRedis } from './redis.js';
import { connectAs } from './support.js';

const NOTE = 'Dejó de cumplir las condiciones de la plataforma';
const RESERVATIONS_TOKEN = 'token-de-reservas-ante-organizaciones-012345';

let redis: Awaited<ReturnType<typeof startRedis>>;
let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
let internal: string;
beforeAll(async () => {
  redis = await startRedis();
  ctx = await startCompaniesApp({
    events: { url: redis.url, password: redis.password },
    reservationsToken: RESERVATIONS_TOKEN,
  });
  const port = await ctx.app.get(InternalListener).listen(ctx.app, 0, '127.0.0.1');
  internal = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  await ctx?.close();
  await redis.close();
});
afterEach(() => {
  redis.up();
  ctx.reservations.down = false;
  ctx.reservations.asked.length = 0;
  ctx.reservations.finished.length = 0;
});

const base = () => `http://127.0.0.1:${(ctx.app.getHttpServer().address() as { port: number }).port}`;

async function db(query: string, values: unknown[] = []) {
  const connection = await connectAs(inject('db').superuser, 'sg_organizations');
  if (!connection.ok) throw new Error(connection.message);
  try {
    return (await connection.client.query(query, values)).rows as Array<Record<string, unknown>>;
  } finally {
    await connection.client.end();
  }
}

/** Quien revisa negocios, y un negocio ya verificado (la revisión de documentos se prueba aparte). */
async function verified() {
  const staffId = randomUUID();
  const token = randomUUID();
  ctx.stub.sessions.set(token, { userId: staffId, accountType: 'INTERNAL', permissions: ['NEGOCIOS_DECIDIR'] });
  const id = ((await ctx.person().register(companyBody()).expect(201)).body as { id: string }).id;
  for (const estado of ['EN_REVISION', 'POR_DECIDIR', 'VERIFICADA']) {
    await db('UPDATE proveedores.expediente SET estado = $2 WHERE empresa_id = $1', [id, estado]);
  }
  const decide = async (decision: string, stale = false) => {
    const [versions] = await db(
      `SELECT e.version, c.version AS company FROM proveedores.expediente e
         JOIN organizacion.empresa c ON c.id = e.empresa_id WHERE c.id = $1`,
      [id],
    );
    return request(base())
      .post(`/reviews/${id}/decisions`)
      .set('Cookie', `__Host-sg_session=${token}`)
      .set('Origin', ORIGIN)
      .send({
        decision,
        version: Number(versions!['version']) + (stale ? 1 : 0),
        companyVersion: versions!['company'],
        ...(decision === 'APPROVE' ? {} : { note: NOTE }),
      });
  };
  return { id, decide };
}

const notices = (companyId: string) =>
  db(
    `SELECT id, tipo, version, datos, enviado_en FROM organizacion.evento_outbox WHERE empresa_id = $1 ORDER BY ocurrido_en`,
    [companyId],
  );
const published = async (companyId: string) =>
  (await redis.direct.xrange(ORGANIZATIONS_STREAM, '-', '+'))
    .map(([, fields]) => companySuspendedSchema.parse(JSON.parse(fields[1]!)))
    .filter((e) => e.data.companyId === companyId);
const sent = async (companyId: string) =>
  vi.waitFor(async () => expect((await notices(companyId))[0]!['enviado_en']).not.toBeNull(), {
    timeout: 15_000,
    interval: 100,
  });
const asked = () => ctx.reservations.asked.filter((a) => a['kind'] === 'SUSPEND');

describe('suspender', () => {
  it('pide la veda, guarda el aviso con la suspensión y lo publica una vez', async () => {
    const b = await verified();
    expect((await b.decide('SUSPEND')).status).toBe(200);
    expect(asked()).toEqual([{ kind: 'SUSPEND', scope: { companyId: b.id } }]);
    expect(ctx.reservations.finished.map((f) => f.applied)).toEqual([true]);

    const [notice] = await notices(b.id);
    expect(notice).toMatchObject({ tipo: 'company.suspended', version: 1, datos: { companyId: b.id } });
    await sent(b.id);
    await ctx.app.get(OutboxRelay).publish();
    const events = await published(b.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ eventId: notice!['id'], version: 1 });
  });

  it('con reservas apagada se suspende igual', async () => {
    const b = await verified();
    ctx.reservations.down = true;
    expect((await b.decide('SUSPEND')).status).toBe(200);
    expect(await notices(b.id)).toHaveLength(1);
  });

  it('si la decisión no se guarda, no queda aviso y la veda se quita', async () => {
    const b = await verified();
    expect((await b.decide('SUSPEND', true)).status).toBe(409);
    expect(await notices(b.id)).toEqual([]);
    expect(ctx.reservations.finished.map((f) => f.applied)).toEqual([false]);
  });

  it('reactivar no avisa ni pide veda', async () => {
    const b = await verified();
    expect((await b.decide('SUSPEND')).status).toBe(200);
    ctx.reservations.asked.length = 0;
    expect((await b.decide('REACTIVATE')).status).toBe(200);
    expect(asked()).toEqual([]);
    expect(await notices(b.id)).toHaveLength(1);
  });

  it('con Redis caído el aviso espera y sale al volver', async () => {
    const b = await verified();
    redis.down();
    expect((await b.decide('SUSPEND')).status).toBe(200);
    await ctx.app.get(OutboxRelay).publish();
    expect((await notices(b.id))[0]!['enviado_en']).toBeNull();
    redis.up();
    await sent(b.id);
    expect(await published(b.id)).toHaveLength(1);
  });
});

describe('el repaso de reservas', () => {
  const ask = (body: object, token = RESERVATIONS_TOKEN) =>
    request(internal).post('/internal/reservations/suspended').set('Authorization', `Bearer ${token}`).send(body);

  it('entrega los avisos posteriores al último visto', async () => {
    const before = await verified();
    await before.decide('SUSPEND');
    const all = suspensionsSchema.parse((await ask({}).expect(200)).body);
    const last = all.events.at(-1)!;
    expect(last.companyId).toBe(before.id);

    const after = await verified();
    await after.decide('SUSPEND');
    const news = suspensionsSchema.parse((await ask({ afterEventId: last.eventId }).expect(200)).body);
    expect(news.events.map((e) => e.companyId)).toEqual([after.id]);
    // Uno que no existe: desde el principio, que reservas ya sabe descartar repetidos.
    const again = suspensionsSchema.parse((await ask({ afterEventId: randomUUID() }).expect(200)).body);
    expect(again.events.length).toBe(all.events.length + 1);
  });

  it('solo para reservas', async () => {
    await ask({}, 'otro-token-que-no-es-de-reservas-0123456789').expect(403);
  });
});
