// R2 T183: establecimientos (historia 3, escenarios 1, 2 y 5 a 8). Todos los datos son inventados.
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { appClient, companyBody, establishmentBody, startCompaniesApp } from './companies-app.js';
import { connectAs } from './support.js';

type Body = { id: string; version: number; active: boolean; timeZone: string };

describe('establecimientos de un negocio', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const setup = async () => {
    const admin = ctx.person();
    const company = (await admin.register(companyBody())).body as { id: string };
    const member = ctx.person();
    const db = await appClient();
    await db.query('INSERT INTO organizacion.miembro (empresa_id, usuario_id, papel) VALUES ($1, $2, $3)', [
      company.id,
      member.userId,
      'MIEMBRO',
    ]);
    await db.end();
    return { admin, member, companyId: company.id };
  };

  const activity = async (objectId: string) => {
    const db = await appClient();
    const res = await db.query<{ tipo: string; responsable: string }>(
      'SELECT tipo, actor_usuario_id AS responsable FROM organizacion.registro_actividad WHERE objeto_id = $1 ORDER BY ocurrido_en',
      [objectId],
    );
    await db.end();
    return res.rows;
  };

  it('administradora y miembro registran, con su zona horaria', async () => {
    const { admin, member, companyId } = await setup();
    const quito = await admin.addEstablishment(companyId, establishmentBody());
    expect(quito.status).toBe(201);
    expect(quito.headers['cache-control']).toBe('no-store');
    const galapagos = await member.addEstablishment(
      companyId,
      establishmentBody({
        name: 'Sala del Puerto',
        location: { country: 'EC', division: '20', city: '2003' },
        timeZone: 'Pacific/Galapagos',
      }),
    );
    expect(galapagos.status).toBe(201);
    const list = (await member.establishments(companyId)).body as Body[];
    expect(list.map((e) => e.timeZone)).toEqual(['America/Guayaquil', 'Pacific/Galapagos']);
  });

  it('indica lo que falta y rechaza una zona que no es del país', async () => {
    const { admin, companyId } = await setup();
    const empty = await admin.addEstablishment(companyId, {});
    expect(empty.status).toBe(400);
    const fields = (empty.body as { errors: Array<{ field: string }> }).errors.map((e) => e.field);
    expect(fields).toEqual(expect.arrayContaining(['name', 'location', 'address', 'timeZone']));
    const zone = await admin.addEstablishment(companyId, establishmentBody({ timeZone: 'Europe/Madrid' }));
    expect(zone.status).toBe(400);
    expect((zone.body as { errors: unknown[] }).errors).toEqual([
      expect.objectContaining({ field: 'timeZone', code: 'TIME_ZONE_INVALID' }),
    ]);
    expect((await admin.establishments(companyId)).body).toEqual([]);
  });

  it('corregir, desactivar y reactivar conserva los datos y deja constancia de quién', async () => {
    const { admin, member, companyId } = await setup();
    const created = (await admin.addEstablishment(companyId, establishmentBody())).body as Body;
    const fixed = await member.editEstablishment(companyId, created.id, { version: 1, name: 'Salón Corregido' });
    expect(fixed.status).toBe(200);
    const off = await member.editEstablishment(companyId, created.id, { version: 2, active: false });
    expect(off.body).toMatchObject({ active: false, version: 3 });
    expect((await admin.establishments(companyId)).body).toHaveLength(1);
    const on = await admin.editEstablishment(companyId, created.id, { version: 3, active: true });
    expect(on.body).toEqual({ ...created, name: 'Salón Corregido', version: 4 });
    expect(await activity(created.id)).toEqual([
      { tipo: 'ESTABLECIMIENTO_REGISTRADO', responsable: admin.userId },
      { tipo: 'ESTABLECIMIENTO_CORREGIDO', responsable: member.userId },
      { tipo: 'ESTABLECIMIENTO_DESACTIVADO', responsable: member.userId },
      { tipo: 'ESTABLECIMIENTO_REACTIVADO', responsable: admin.userId },
    ]);
  });

  it('uno cuya ciudad ya no está vigente se reactiva con ella (RN-013)', async () => {
    const { admin, companyId } = await setup();
    const created = (await admin.addEstablishment(companyId, establishmentBody())).body as Body;
    // Una ciudad que el catálogo dejó de ofrecer: sigue en la base, sin estar vigente.
    const connected = await connectAs(inject('db').migrator, 'sg_organizations');
    if (!connected.ok) throw new Error(`No se pudo conectar: ${connected.code}`);
    const migrator = connected.client;
    const move = (city: string) =>
      migrator.query('UPDATE organizacion.establecimiento SET ciudad_codigo = $1 WHERE id = $2', [city, created.id]);
    try {
      await migrator.query(
        `INSERT INTO organizacion.ciudad (pais_codigo, codigo, division_codigo, nombre_oficial, nombre,
           cabecera_nombre_oficial, cabecera_nombre, catalogo_version_id, vigente)
         SELECT pais_codigo, '1799', division_codigo, 'CIUDAD RETIRADA', 'Ciudad Retirada',
           'CIUDAD RETIRADA', 'Ciudad Retirada', catalogo_version_id, false
         FROM organizacion.ciudad WHERE pais_codigo = 'EC' AND codigo = '1701'`,
      );
      await move('1799');
      const retired = { country: 'EC', division: '17', city: '1799' };

      const off = await admin.editEstablishment(companyId, created.id, { version: 1, active: false });
      expect(off.status).toBe(200);
      const on = await admin.editEstablishment(companyId, created.id, { version: 2, active: true });
      expect(on.status).toBe(200);
      expect(on.body).toMatchObject({ active: true, location: retired, address: 'Avenida Inventada 45' });
      // Para uno nuevo, esa ciudad ya no se puede elegir.
      const fresh = await admin.addEstablishment(companyId, establishmentBody({ location: retired }));
      expect(fresh.status).toBe(400);
    } finally {
      await move('1701');
      await migrator.query("DELETE FROM organizacion.ciudad WHERE pais_codigo = 'EC' AND codigo = '1799'");
      await migrator.end();
    }
  });

  it('con una versión vieja responde 409 y no cambia nada', async () => {
    const { admin, companyId } = await setup();
    const created = (await admin.addEstablishment(companyId, establishmentBody())).body as Body;
    await admin.editEstablishment(companyId, created.id, { version: 1, name: 'Uno' + ' nuevo' });
    const late = await admin.editEstablishment(companyId, created.id, { version: 1, active: false });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(((await admin.establishments(companyId)).body as Body[])[0]?.active).toBe(true);
  });

  it('quien no pertenece recibe 404, también con el establecimiento de otro negocio', async () => {
    const { admin, companyId } = await setup();
    const other = await setup();
    const created = (await admin.addEstablishment(companyId, establishmentBody())).body as Body;
    expect((await other.admin.establishments(companyId)).status).toBe(404);
    expect((await other.admin.addEstablishment(companyId, establishmentBody())).status).toBe(404);
    expect((await other.admin.editEstablishment(companyId, created.id, { version: 1 })).status).toBe(404);
    expect((await other.admin.editEstablishment(other.companyId, created.id, { version: 1 })).status).toBe(404);
  });
});
