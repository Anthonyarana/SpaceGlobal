// R2 T164 y T165: registrar y corregir un negocio, con sus límites (FR-011 a FR-016, FR-028, FR-041 a FR-043;
// historia 2, escenarios 3, 4, 8, 10 a 16; SC-012).
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, companyBody, fakeRuc, startCompaniesApp } from './companies-app.js';

let t: Awaited<ReturnType<typeof startCompaniesApp>>;
let db: pg.Client;

beforeAll(async () => {
  t = await startCompaniesApp();
  db = await appClient();
});
afterAll(async () => {
  await db.end();
  await t.close();
});

const history = async (companyId: string) =>
  (
    await db.query<{ motivo: string; estado: string }>(
      `select v.motivo, v.estado from proveedores.verificacion v
       join proveedores.expediente e on e.id = v.expediente_id where e.empresa_id = $1 order by v.ocurrido_en`,
      [companyId],
    )
  ).rows;
const activity = async (actor: string) =>
  (
    await db.query<{ tipo: string }>(
      'select tipo from organizacion.registro_actividad where actor_usuario_id = $1 order by ocurrido_en',
      [actor],
    )
  ).rows.map((r) => r.tipo);

describe('registrar un negocio', () => {
  it('crea el negocio, su administradora y su verificación pendiente', async () => {
    const ana = t.person();
    const body = companyBody();
    const res = await ana.register(body).expect(201);
    expect(res.body).toMatchObject({ ...body, myRole: 'ADMINISTRATOR', verificationStatus: 'PENDING', version: 1 });
    const id = (res.body as { id: string }).id;
    expect((await ana.list().expect(200)).body).toEqual([
      { id, legalName: body.legalName, myRole: 'ADMINISTRATOR', verificationStatus: 'PENDING', canBook: true },
    ]);
    expect(await history(id)).toEqual([{ motivo: 'COMPROBACIONES_AUTOMATICAS_SUPERADAS', estado: 'PENDIENTE' }]);
    expect(await activity(ana.userId)).toEqual(['EMPRESA_REGISTRADA']);
  });

  it('señala cada campo que falta o no vale, y no crea nada', async () => {
    const ana = t.person();
    const empty = await ana.register({ location: { country: 'EC' } }).expect(400);
    const fields = (empty.body as { errors: Array<{ field: string }> }).errors.map((e) => e.field);
    expect(fields).toEqual(
      expect.arrayContaining(['legalName', 'taxpayerType', 'taxId', 'location.division', 'location.city', 'address']),
    );
    const badRuc = await ana.register(companyBody({ taxpayerType: 'NATURAL_PERSON', taxId: '1712345670001' }));
    expect(badRuc.body).toMatchObject({ errors: [{ field: 'taxId', code: 'TAX_ID_CHECK_DIGIT' }] });
    const badCity = companyBody({ location: { country: 'EC', division: '17', city: '1601' } });
    await ana.register(badCity).expect(400);
    expect((await ana.list()).body).toEqual([]);
  });

  it('un RUC repetido da 409 y el negocio ajeno da 404', async () => {
    const body = companyBody();
    const first = await t.person().register(body).expect(201);
    const other = t.person();
    const res = await other.register({ ...body, taxId: `${body.taxId.slice(0, 2)}-${body.taxId.slice(2)}` }).expect(409);
    expect(res.body).toMatchObject({ code: 'TAX_ID_ALREADY_REGISTERED' });
    await other.get((first.body as { id: string }).id).expect(404);
    await other.get(randomUUID()).expect(404);
    await other.get('no-es-un-id').expect(404);
    await other.update((first.body as { id: string }).id, { version: 1 }).expect(404);
  });

  it('el sexto intento en 24 horas da 429; los errores de formato no cuentan', async () => {
    const taken = companyBody();
    await t.person().register(taken).expect(201);
    const ana = t.person();
    await ana.register(companyBody({ address: '' })).expect(400);
    for (let i = 0; i < 4; i += 1) await ana.register(companyBody({ taxId: taken.taxId })).expect(409);
    await ana.register(companyBody()).expect(201);
    const res = await ana.register(companyBody({ taxId: taken.taxId })).expect(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(23 * 3600);
    expect(res.text).not.toContain('TAX_ID');
    expect(await activity(ana.userId)).toContain('LIMITE_ALCANZADO');

    // La ventana es de las últimas 24 horas: al envejecer el primer intento, se libera uno.
    await db.query(
      `delete from organizacion.intento_limitado where id = (
         select id from organizacion.intento_limitado where usuario_id = $1 order by ocurrido_en limit 1)`,
      [ana.userId],
    );
    await ana.register(companyBody()).expect(201);
  });
});

describe('corregir un negocio', () => {
  async function registered() {
    const ana = t.person();
    const body = companyBody();
    const res = await ana.register(body).expect(201);
    return { ana, body, id: (res.body as { id: string }).id };
  }

  it('corrige datos, deja constancia y detecta que cambiaron entre medias', async () => {
    const { ana, id } = await registered();
    const res = await ana.update(id, { version: 1, legalName: 'Nombre Corregido' }).expect(200);
    expect(res.body).toMatchObject({ legalName: 'Nombre Corregido', version: 2 });
    const stale = await ana.update(id, { version: 1, address: 'Otra calle 45' }).expect(409);
    expect(stale.body).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(await history(id)).toHaveLength(1);
    expect(await activity(ana.userId)).toEqual(['EMPRESA_REGISTRADA', 'EMPRESA_CORREGIDA']);
  });

  it('al corregir el RUC vuelve a pendiente y aplica las mismas reglas', async () => {
    const { ana, id } = await registered();
    for (const estado of ['EN_REVISION', 'POR_DECIDIR', 'VERIFICADA']) {
      await db.query('update proveedores.expediente set estado = $2 where empresa_id = $1', [id, estado]);
    }
    await ana.update(id, { version: 1, taxId: '123' }).expect(400);
    await ana.update(id, { version: 1, taxpayerType: 'NATURAL_PERSON' }).expect(400);
    const taken = await registered();
    await ana.update(id, { version: 1, taxId: taken.body.taxId }).expect(409);
    const res = await ana.update(id, { version: 1, taxId: fakeRuc() }).expect(200);
    expect(res.body).toMatchObject({ verificationStatus: 'PENDING', version: 2 });
    expect((await history(id)).map((h) => h.motivo)).toEqual([
      'COMPROBACIONES_AUTOMATICAS_SUPERADAS',
      'RUC_CORREGIDO',
    ]);
  });

  it('la corrección del RUC tiene su propio límite', async () => {
    const { ana, id } = await registered();
    const taken = await registered();
    for (let i = 0; i < 5; i += 1) await ana.update(id, { version: 1, taxId: taken.body.taxId }).expect(409);
    await ana.update(id, { version: 1, taxId: fakeRuc() }).expect(429);
    await ana.update(id, { version: 1, address: 'Sigue pudiendo corregir 1' }).expect(200);
    await ana.register(companyBody()).expect(201);
  });

  it('un miembro lo ve pero no lo corrige', async () => {
    const { id } = await registered();
    const member = t.person();
    await db.query(
      `insert into organizacion.miembro (empresa_id, usuario_id, papel) values ($1, $2, 'MIEMBRO')`,
      [id, member.userId],
    );
    expect((await member.get(id).expect(200)).body).toMatchObject({ myRole: 'MEMBER' });
    const res = await member.update(id, { version: 1, address: 'Intento ajeno 1' }).expect(403);
    expect(res.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
  });
});
