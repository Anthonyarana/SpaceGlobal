// R3 T422: equipos, mobiliario, servicios y personal (spec 004, FR-004, FR-024 y SC-002). Datos inventados; los
// servidores de identidad y de organizaciones son falsos.
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { appClient, startCatalogApp } from './catalog-app.js';

let t: Awaited<ReturnType<typeof startCatalogApp>>;
beforeAll(async () => {
  t = await startCatalogApp();
});
afterAll(() => t.close());

interface Resource {
  id: string;
  kind: string;
  name: string;
  version: number;
  quantity?: number;
  space?: object;
}
interface Unit {
  id: string;
  code: string;
  establishmentName: string | null;
}
interface Units {
  items: Unit[];
  total: number;
  page: number;
  pageSize: number;
}
interface Problem {
  code: string;
  current?: Resource & Unit;
}
const resource = (res: { body: unknown }) => res.body as Resource;
const units = (res: { body: unknown }) => res.body as Units;
const problem = (res: { body: unknown }) => res.body as Problem;

function business() {
  const base = t.business();
  const place = base.place();
  const root = `/companies/${base.companyId}/resources`;
  const thing = (kind: string, categoryCode: string, quantity: number, extra: object = {}) => ({
    id: randomUUID(),
    kind,
    categoryCode,
    establishmentId: place.establishmentId,
    name: 'Silla de oficina',
    description: 'Con ruedas y apoyo para los brazos.',
    quantity,
    ...extra,
  });
  const chairs = (quantity = 50, extra: object = {}) => thing('FURNITURE', 'CHAIR', quantity, extra);
  const register = async (input: { id: string }) => {
    await base.admin.send('post', root, input).expect(201);
    return `${root}/${input.id}`;
  };
  const list = async (url: string, page = 1) => units(await base.admin.get(`${url}/units?page=${page}`).expect(200));
  const allCodes = async (url: string) => {
    const first = await list(url);
    const codes = first.items.map((u) => u.code);
    for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
      codes.push(...(await list(url, page)).items.map((u) => u.code));
    }
    return codes;
  };
  const unitUrl = (unitId: string) => `/companies/${base.companyId}/units/${unitId}`;
  return { ...base, place, addPlace: base.place, root, thing, chairs, register, list, allCodes, unitUrl };
}

async function stored(resourceId: string) {
  const db = await appClient();
  const row = await db.query(
    `SELECT (SELECT count(*)::int FROM catalogo.recurso WHERE id = $1) AS resources,
            (SELECT count(*)::int FROM catalogo.unidad_inventario WHERE recurso_id = $1) AS units`,
    [resourceId],
  );
  await db.end();
  return row.rows[0] as { resources: number; units: number };
}

describe('registrar equipos y mobiliario', () => {
  it('50 sillas crean 50 unidades con código propio, por páginas', async () => {
    const b = business();
    const input = b.chairs(50);
    const saved = resource(await b.admin.send('post', b.root, input).expect(201));
    expect(saved).toMatchObject({ kind: 'FURNITURE', quantity: 50, version: 1 });
    expect(saved.space).toBeUndefined();
    const page = await b.list(`${b.root}/${input.id}`);
    expect(page).toMatchObject({ total: 50, page: 1, pageSize: 50 });
    expect(page.items[0]).toMatchObject({ code: 'SIL-0001', establishmentName: 'Sede Centro' });
    expect(new Set(page.items.map((u) => u.code)).size).toBe(50);
    expect((await b.list(`${b.root}/${input.id}`, 2)).items).toEqual([]);
    await b.admin.get(`${b.root}/${input.id}/units?page=0`).expect(400);
  });

  it('dos tipos de silla son dos recursos y no repiten códigos, tampoco a la vez', async () => {
    const b = business();
    const [first, second] = [b.chairs(60), b.chairs(60, { name: 'Silla decorada' })];
    await Promise.all([b.register(first), b.register(second)]);
    const codes = [...(await b.allCodes(`${b.root}/${first.id}`)), ...(await b.allCodes(`${b.root}/${second.id}`))];
    expect(new Set(codes).size).toBe(120);
    const items = (await b.admin.get(b.root).expect(200)).body as { items: Array<{ quantity?: number }> };
    expect(items.items.map((r) => r.quantity)).toEqual([60, 60]);
    // Otro negocio empieza desde el principio.
    const other = business();
    const theirs = other.chairs(1);
    await other.register(theirs);
    expect(await other.allCodes(`${other.root}/${theirs.id}`)).toEqual(['SIL-0001']);
  });

  it('admite 1000 unidades, en menos de 2 minutos, y rechaza 1001', async () => {
    const b = business();
    await b.admin.send('post', b.root, b.chairs(1001)).expect(400);
    for (const quantity of [0, -1, 2.5, '10', undefined]) {
      await b.admin.send('post', b.root, { ...b.chairs(1), quantity }).expect(400);
    }
    const input = b.chairs(1000);
    const started = Date.now();
    await b.register(input);
    expect(Date.now() - started).toBeLessThan(120_000);
    expect(await stored(input.id)).toEqual({ resources: 1, units: 1000 });
    const last = await b.list(`${b.root}/${input.id}`, 20);
    expect(last.items.at(-1)?.code).toBe('SIL-1000');
  });

  it('las unidades se crean todas o ninguna', async () => {
    const b = business();
    const db = inject('db');
    const owner = new Client({ host: db.host, port: db.port, database: 'sg_catalog', ...db.migrator });
    await owner.connect();
    await owner.query(`CREATE FUNCTION catalogo.fallar() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN IF NEW.codigo = 'SIL-0700' THEN RAISE EXCEPTION 'fallo de prueba'; END IF; RETURN NEW; END $$`);
    await owner.query(`CREATE TRIGGER fallar BEFORE INSERT ON catalogo.unidad_inventario
      FOR EACH ROW EXECUTE FUNCTION catalogo.fallar()`);
    const input = b.chairs(1000);
    try {
      await b.admin.send('post', b.root, input).expect(500);
      expect(await stored(input.id)).toEqual({ resources: 0, units: 0 });
    } finally {
      await owner.query('DROP TRIGGER fallar ON catalogo.unidad_inventario; DROP FUNCTION catalogo.fallar()');
      await owner.end();
    }
    await b.register(input);
    expect(await stored(input.id)).toEqual({ resources: 1, units: 1000 });
  });

  it('repetir el registro no crea más unidades, y una cantidad corregida no pasa sin aviso', async () => {
    const b = business();
    const input = b.chairs(50);
    const both = await Promise.all([b.admin.send('post', b.root, input), b.admin.send('post', b.root, input)]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    const again = await b.admin.send('post', b.root, { ...input, name: 'Silla negra' }).expect(201);
    expect(again.body).toMatchObject({ name: 'Silla negra', quantity: 50, version: 2 });
    for (const change of [{ quantity: 60 }, { quantity: 40 }, { kind: 'EQUIPMENT', categoryCode: 'PROJECTOR' }]) {
      const res = await b.admin.send('post', b.root, { ...input, ...change, name: 'Otra' }).expect(409);
      expect(problem(res)).toMatchObject({
        code: 'ALREADY_REGISTERED',
        current: { id: input.id, name: 'Silla negra', quantity: 50, kind: 'FURNITURE', version: 2 },
      });
    }
    expect(await stored(input.id)).toEqual({ resources: 1, units: 50 });
    const other = business();
    await other.admin.send('post', other.root, other.chairs(50, { id: input.id })).expect(404);
  });

  it('la cantidad no se cambia al editar, ni la clase', async () => {
    const b = business();
    const url = await b.register(b.chairs(5));
    for (const quantity of [5, 6]) {
      const res = await b.admin.send('patch', url, { version: 1, quantity }).expect(422);
      expect(problem(res).code).toBe('QUANTITY_NOT_EDITABLE');
    }
    await b.admin.send('patch', url, { version: 1, space: { capacity: 2 } }).expect(422);
    await b.admin.send('patch', url, { version: 1, kind: 'EQUIPMENT' }).expect(400);
    expect(problem(await b.admin.send('patch', url, { version: 1, categoryCode: 'PROJECTOR' }).expect(422)).code).toBe(
      'CATEGORY_INVALID',
    );
    expect(resource(await b.admin.send('patch', url, { version: 1, categoryCode: 'TABLE' }).expect(200)).version).toBe(
      2,
    );
    expect((await b.list(url)).total).toBe(5);
  });

  it('mover el recurso mueve sus unidades', async () => {
    const b = business();
    const url = await b.register(b.chairs(3));
    const other = b.addPlace({ name: 'Sede Norte' });
    await b.admin.send('patch', url, { version: 1, establishmentId: other.establishmentId }).expect(200);
    expect((await b.list(url)).items.map((u) => u.establishmentName)).toEqual([
      'Sede Norte',
      'Sede Norte',
      'Sede Norte',
    ]);
  });
});

describe('cambiar un código', () => {
  async function two() {
    const b = business();
    const url = await b.register(b.chairs(2));
    const [first, second] = (await b.list(url)).items as [Unit, Unit];
    const rename = (unit: Unit, code: unknown, previousCode = unit.code) =>
      b.admin.send('patch', b.unitUrl(unit.id), { code, previousCode });
    return { ...b, url, first, second, rename };
  }

  it('es único en el negocio, sin distinguir mayúsculas, y sin caracteres que no se ven', async () => {
    const { rename, first, second, url, list } = await two();
    expect((await rename(first, '  Roja   1 ').expect(200)).body).toMatchObject({ id: first.id, code: 'Roja 1' });
    for (const code of ['roja 1', 'ROJA 1']) {
      expect(problem(await rename(second, code).expect(409)).code).toBe('CODE_TAKEN');
    }
    for (const code of ['', '   ', '---', 'R\u200boja', 'Roja\u00a0\u2800', 'x'.repeat(41), 7]) {
      await rename(second, code).expect(400);
    }
    // Cambiar solo las mayúsculas del suyo, y repetirlo, está bien.
    await rename(first, 'ROJA 1', 'Roja 1').expect(200);
    await rename(first, 'ROJA 1', 'Roja 1').expect(200);
    expect((await list(url)).items.map((u) => u.code)).toEqual(['ROJA 1', 'SIL-0002']);
  });

  it('dos a la vez con el mismo código: entra uno', async () => {
    const { rename, first, second } = await two();
    const results = await Promise.all([rename(first, 'Única'), rename(second, 'única')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('no pisa el cambio que hizo otra persona', async () => {
    const { rename, first } = await two();
    await rename(first, 'A-1').expect(200);
    const res = await rename(first, 'B-2', first.code).expect(409);
    expect(problem(res)).toMatchObject({ code: 'VERSION_CONFLICT', current: { id: first.id, code: 'A-1' } });
  });

  it('al generar, salta los códigos que ya están en uso', async () => {
    const b = await two();
    await b.rename(b.first, 'sil-0003').expect(200);
    const url = await b.register(b.chairs(2));
    expect(await b.allCodes(url)).toEqual(['SIL-0001', 'SIL-0004']);
  });

  it('un miembro solo mira, y lo de otro negocio no existe, tampoco mezclando ids', async () => {
    const mine = await two();
    const theirs = await two();
    await mine.member.get(`${mine.url}/units`).expect(200);
    await mine.member
      .send('patch', mine.unitUrl(mine.first.id), { code: 'Z', previousCode: mine.first.code })
      .expect(403);
    const theirResource = theirs.url.split('/').at(-1) as string;
    await mine.admin.get(`${mine.root}/${theirResource}/units`).expect(404);
    await theirs.admin.get(`${mine.url}/units`).expect(404);
    for (const id of [theirs.first.id, randomUUID(), 'no-es-id']) {
      await mine.admin.send('patch', mine.unitUrl(id), { code: 'Z', previousCode: theirs.first.code }).expect(404);
    }
    await theirs.admin.send('patch', mine.unitUrl(mine.first.id), { code: 'Z', previousCode: 'SIL-0001' }).expect(404);
    // Archivado, sus unidades tampoco se ven ni se cambian.
    await mine.admin.send('delete', mine.url).expect(204);
    await mine.admin.get(`${mine.url}/units`).expect(404);
    await mine.admin.send('patch', mine.unitUrl(mine.first.id), { code: 'Z', previousCode: 'SIL-0001' }).expect(404);
  });
});

describe('servicios y personal', () => {
  it('no tienen unidades, no piden foto y la atención simultánea se puede cambiar', async () => {
    const b = business();
    for (const [kind, categoryCode] of [
      ['LOGISTICS', 'TRANSPORT'],
      ['TECHNICAL_STAFF', 'SOUND_TECHNICIAN'],
    ] as const) {
      const input = b.thing(kind, categoryCode, 2, { name: 'Sonido para eventos' });
      const saved = resource(await b.admin.send('post', b.root, input).expect(201));
      expect(saved).toMatchObject({ kind, quantity: 2 });
      expect(await stored(input.id)).toEqual({ resources: 1, units: 0 });
      // Reintentar con otra cantidad: aquí sí se guarda, como los demás datos.
      expect((await b.admin.send('post', b.root, { ...input, quantity: 5 }).expect(201)).body).toMatchObject({
        quantity: 5,
        version: 2,
      });
      const url = `${b.root}/${input.id}`;
      expect((await b.list(url)).total).toBe(0);
      expect(resource(await b.admin.send('patch', url, { version: 2, quantity: 3 }).expect(200))).toMatchObject({
        quantity: 3,
        version: 3,
      });
      await b.admin.send('patch', url, { version: 2, quantity: 4 }).expect(409);
      await b.admin.send('patch', url, { version: 3, quantity: 1001 }).expect(400);
    }
  });

  it('no admiten datos de personas', async () => {
    const b = business();
    const input = b.thing('TECHNICAL_STAFF', 'SOUND_TECHNICIAN', 1);
    for (const extra of [{ personName: 'x' }, { people: [] }, { space: { capacity: 1 } }]) {
      await b.admin.send('post', b.root, { ...input, ...extra }).expect(400);
    }
  });
});
