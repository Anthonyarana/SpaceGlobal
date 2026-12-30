// R2 T134: permisos y reglas de sg_organizations probados EN LA BASE, con el rol del servicio (sg_organizations_app),
// no solo en el código (constitución, principio IV: PostgreSQL decide; data-model.md §2).
import { randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { connectAs } from './support.js';

const ALL = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] as const;
type Privilege = (typeof ALL)[number];

/** Permisos esperados de sg_organizations_app en cada tabla (migraciones 20261225100200 a 20261231000100). */
const EXPECTED: Record<string, Privilege[]> = {
  // Catálogo: solo lectura; lo cargan las migraciones.
  'organizacion.catalogo_version': ['SELECT'],
  'organizacion.pais': ['SELECT'],
  'organizacion.pais_zona_horaria': ['SELECT'],
  'organizacion.division': ['SELECT'],
  'organizacion.ciudad': ['SELECT'],
  // Nada se borra (RN-013): se cierra o cambia de estado.
  'organizacion.empresa': ['SELECT', 'INSERT', 'UPDATE'],
  'organizacion.establecimiento': ['SELECT', 'INSERT', 'UPDATE'],
  'organizacion.miembro': ['SELECT', 'INSERT', 'UPDATE'],
  'organizacion.invitacion': ['SELECT', 'INSERT', 'UPDATE'],
  // Contadores: la limpieza diaria borra ventanas e intentos vencidos.
  'organizacion.limite_origen': ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'organizacion.intento_limitado': ['SELECT', 'INSERT', 'DELETE'],
  // Solo inserción: no se modifican ni se borran.
  'organizacion.registro_actividad': ['SELECT', 'INSERT'],
  // R4 fase 9: los avisos; el relevo solo anota cuándo salieron (permiso de una columna, no de la tabla).
  'organizacion.evento_outbox': ['SELECT', 'INSERT'],
  'proveedores.expediente': ['SELECT', 'INSERT', 'UPDATE'],
  'proveedores.verificacion': ['SELECT', 'INSERT'],
  // Un borrador reemplazado se borra; lo enviado no (lo impide un disparador).
  'proveedores.documento_proveedor': ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'proveedores.decision_proveedor': ['SELECT', 'INSERT'],
};

let app: pg.Client;
let su: pg.Client;
const bytes = (n: number) => randomBytes(n);
const cipher = () => bytes(48); // versión + IV + etiqueta + texto: más de 29 bytes

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return 'ok';
  } catch (error) {
    return (error as { code?: string }).code ?? 'desconocido';
  }
}

async function company(client: pg.Client, values: Partial<Record<string, unknown>> = {}): Promise<string> {
  const v = {
    pais: 'EC',
    division: '17',
    ciudad: '1701',
    indice: bytes(32),
    tipo: 'SOCIEDAD_PRIVADA',
    ...values,
  };
  const res = await client.query<{ id: string }>(
    `insert into organizacion.empresa
       (razon_social_cifrada, pais_codigo, tipo_contribuyente, identificacion_cifrada, identificacion_indice,
        division_codigo, ciudad_codigo, direccion_cifrada, creada_por)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [cipher(), v.pais, v.tipo, cipher(), v.indice, v.division, v.ciudad, cipher(), randomUUID()],
  );
  return res.rows[0]?.id as string;
}

beforeAll(async () => {
  const db = inject('db');
  const a = await connectAs(db.app, 'sg_organizations');
  const s = await connectAs(db.superuser, 'sg_organizations');
  if (!a.ok || !s.ok) throw new Error('no se pudo conectar a sg_organizations');
  app = a.client;
  su = s.client;
  // Un segundo país ficticio, cargado como lo haría una migración (la aplicación no puede escribir el catálogo).
  await su.query(`
    insert into organizacion.pais (codigo, clave_nombre, clave_division, clave_identificacion, habilitado)
      values ('XX', 'country.XX', 'departamento', 'nif-prueba', false) on conflict do nothing;
    insert into organizacion.pais_zona_horaria (pais_codigo, zona) values ('XX', 'Etc/GMT+5') on conflict do nothing;
    insert into organizacion.catalogo_version (id, pais_codigo, fuente, titulo, fecha_corte, url, archivo_sha256)
      values ('00000000-0000-0000-0000-0000000000aa', 'XX', 'Prueba', 'Catálogo ficticio', date '2026-12-24',
              'about:blank', repeat('0', 64)) on conflict do nothing;
    insert into organizacion.division (pais_codigo, codigo, nombre_oficial, nombre, zona_horaria_propuesta, catalogo_version_id)
      values ('XX', '17', 'DEPARTAMENTO DE PRUEBA', 'Departamento de Prueba', 'Etc/GMT+5', '00000000-0000-0000-0000-0000000000aa')
      on conflict do nothing;
    insert into organizacion.ciudad (pais_codigo, codigo, division_codigo, nombre_oficial, nombre, cabecera_nombre_oficial,
                                     cabecera_nombre, catalogo_version_id)
      values ('XX', '1701', '17', 'CIUDAD DE PRUEBA', 'Ciudad de Prueba', 'CIUDAD DE PRUEBA', 'Ciudad de Prueba',
              '00000000-0000-0000-0000-0000000000aa') on conflict do nothing;
  `);
});

afterAll(async () => {
  await app?.end();
  await su?.end();
});

describe('permisos de sg_organizations_app (T134)', () => {
  it('todas las tablas de los dos esquemas tienen sus permisos definidos aquí', async () => {
    const tables = (
      await su.query<{ t: string }>(
        "select table_schema || '.' || table_name as t from information_schema.tables where table_schema in ('organizacion', 'proveedores') order by 1",
      )
    ).rows.map((r) => r.t);
    expect(tables.sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it.each(Object.entries(EXPECTED))('%s: exactamente %j', async (table, expected) => {
    const granted: Privilege[] = [];
    for (const privilege of ALL) {
      const r = await su.query<{ ok: boolean }>("select has_table_privilege('sg_organizations_app', $1, $2) as ok", [
        table,
        privilege,
      ]);
      if (r.rows[0]?.ok) granted.push(privilege);
    }
    expect(granted).toEqual(expected);
  });

  describe('catálogo: solo lectura, tabla por tabla', () => {
    const write: Record<string, string[]> = {
      'organizacion.pais': [
        "insert into organizacion.pais (codigo, clave_nombre, clave_division, clave_identificacion) values ('ZZ', 'x', 'provincia', 'x')",
        "update organizacion.pais set habilitado = habilitado where codigo = 'EC'",
        "delete from organizacion.pais where codigo = 'ZZ'",
      ],
      'organizacion.pais_zona_horaria': [
        "insert into organizacion.pais_zona_horaria (pais_codigo, zona) values ('EC', 'America/Bogota')",
        "update organizacion.pais_zona_horaria set zona = zona where pais_codigo = 'EC'",
        "delete from organizacion.pais_zona_horaria where pais_codigo = 'EC'",
      ],
      'organizacion.catalogo_version': [
        "insert into organizacion.catalogo_version (pais_codigo, fuente, titulo, fecha_corte, url, archivo_sha256) values ('EC', 'x', 'x', current_date, 'x', repeat('a', 64))",
        "update organizacion.catalogo_version set url = url where pais_codigo = 'EC'",
        "delete from organizacion.catalogo_version where pais_codigo = 'EC'",
      ],
      'organizacion.division': [
        "insert into organizacion.division (pais_codigo, codigo, nombre_oficial, nombre, zona_horaria_propuesta, catalogo_version_id) select 'EC', '99', 'X', 'X', 'America/Guayaquil', id from organizacion.catalogo_version where pais_codigo = 'EC'",
        "update organizacion.division set nombre = nombre where pais_codigo = 'EC'",
        "delete from organizacion.division where codigo = '99'",
      ],
      'organizacion.ciudad': [
        "insert into organizacion.ciudad (pais_codigo, codigo, division_codigo, nombre_oficial, nombre, cabecera_nombre_oficial, cabecera_nombre, catalogo_version_id) select 'EC', '1799', '17', 'X', 'X', 'X', 'X', id from organizacion.catalogo_version where pais_codigo = 'EC'",
        "update organizacion.ciudad set cabecera_nombre = 'Otra' where codigo = '1601'",
        "delete from organizacion.ciudad where codigo = '1601'",
      ],
    };

    it.each(Object.entries(write))('%s: lee, pero no inserta, ni actualiza, ni borra', async (table, statements) => {
      expect(await codeOf(app.query(`select count(*) from ${table}`))).toBe('ok');
      for (const sql of statements) expect(await codeOf(app.query(sql)), sql).toBe('42501');
    });
  });

  it('registro_actividad: inserta y lee, pero no actualiza ni borra', async () => {
    const id = (
      await app.query<{ id: string }>("insert into organizacion.registro_actividad (tipo) values ('LIMITE_ALCANZADO') returning id")
    ).rows[0]?.id;
    expect(await codeOf(app.query('select * from organizacion.registro_actividad where id = $1', [id]))).toBe('ok');
    expect(await codeOf(app.query("update organizacion.registro_actividad set motivo = 'X' where id = $1", [id]))).toBe('42501');
    expect(await codeOf(app.query('delete from organizacion.registro_actividad where id = $1', [id]))).toBe('42501');
  });

  it('verificacion: inserta y lee, pero no actualiza ni borra', async () => {
    const file = (
      await app.query<{ id: string }>('insert into proveedores.expediente (empresa_id) values ($1) returning id', [randomUUID()])
    ).rows[0]?.id;
    const id = (
      await app.query<{ id: string }>(
        "insert into proveedores.verificacion (expediente_id, estado, responsable_tipo, motivo) values ($1, 'PENDIENTE', 'SISTEMA', 'COMPROBACIONES_AUTOMATICAS_SUPERADAS') returning id",
        [file],
      )
    ).rows[0]?.id;
    expect(await codeOf(app.query('select * from proveedores.verificacion where id = $1', [id]))).toBe('ok');
    expect(await codeOf(app.query("update proveedores.verificacion set motivo = 'OTRO' where id = $1", [id]))).toBe('42501');
    expect(await codeOf(app.query('delete from proveedores.verificacion where id = $1', [id]))).toBe('42501');
    // El expediente sí cambia de estado (FR-043), pero no se borra.
    expect(await codeOf(app.query("update proveedores.expediente set estado = 'PENDIENTE' where id = $1", [file]))).toBe('ok');
    expect(await codeOf(app.query('delete from proveedores.expediente where id = $1', [file]))).toBe('42501');
  });

  it('intento_limitado: inserta, lee y borra (limpieza), pero no actualiza', async () => {
    const id = (
      await app.query<{ id: string }>(
        "insert into organizacion.intento_limitado (usuario_id, accion) values ($1, 'REGISTRO_EMPRESA') returning id",
        [randomUUID()],
      )
    ).rows[0]?.id;
    expect(await codeOf(app.query("update organizacion.intento_limitado set accion = 'CORRECCION_RUC' where id = $1", [id]))).toBe(
      '42501',
    );
    expect(await codeOf(app.query('delete from organizacion.intento_limitado where id = $1', [id]))).toBe('ok');
  });

  it('empresa, miembro e invitación no se borran', async () => {
    const id = await company(app);
    for (const table of ['empresa', 'miembro', 'invitacion', 'establecimiento']) {
      expect(await codeOf(app.query(`delete from organizacion.${table} where false`)), table).toBe('42501');
    }
    expect(await codeOf(app.query('update organizacion.empresa set version = version + 1 where id = $1', [id]))).toBe('ok');
  });
});

describe('reglas en la base (T134)', () => {
  it('el RUC es único dentro de cada país (FR-013), y el mismo puede existir en otro país', async () => {
    const indice = bytes(32);
    expect(await codeOf(company(app, { indice }))).toBe('ok');
    expect(await codeOf(company(app, { indice }))).toBe('23505');
    expect(await codeOf(company(app, { indice, pais: 'XX' }))).toBe('ok');
  });

  it('una persona tiene una sola pertenencia activa por empresa; después de salir puede volver', async () => {
    const empresa = await company(app);
    const usuario = randomUUID();
    const add = () =>
      app.query<{ id: string }>(
        "insert into organizacion.miembro (empresa_id, usuario_id, papel) values ($1, $2, 'MIEMBRO') returning id",
        [empresa, usuario],
      );
    const first = (await add()).rows[0]?.id as string;
    expect(await codeOf(add())).toBe('23505');
    // Cerrar la pertenencia exige cuándo, por qué y quién.
    expect(await codeOf(app.query('update organizacion.miembro set hasta = now() where id = $1', [first]))).toBe('23514');
    await app.query("update organizacion.miembro set hasta = now(), motivo_fin = 'SALIO', finalizado_por = $2 where id = $1", [
      first,
      usuario,
    ]);
    expect(await codeOf(add())).toBe('ok');
    // Y la misma persona puede pertenecer a otra empresa a la vez.
    const other = await company(app);
    expect(
      await codeOf(
        app.query("insert into organizacion.miembro (empresa_id, usuario_id, papel) values ($1, $2, 'ADMINISTRADORA')", [
          other,
          usuario,
        ]),
      ),
    ).toBe('ok');
  });

  it('la ciudad de una empresa debe ser de su provincia y de su país (FR-005)', async () => {
    expect(await codeOf(company(app, { division: '17', ciudad: '1701' }))).toBe('ok');
    // 0101 es Cuenca, de Azuay (01): no es de Pichincha (17).
    expect(await codeOf(company(app, { division: '17', ciudad: '0101' }))).toBe('23503');
    // 1701 existe en EC y en el país de prueba, pero no la provincia 01 en XX.
    expect(await codeOf(company(app, { pais: 'XX', division: '01', ciudad: '0101' }))).toBe('23503');
    // Una ciudad que no existe.
    expect(await codeOf(company(app, { division: '17', ciudad: '1799' }))).toBe('23503');
  });

  it('el establecimiento: ciudad de su provincia y país, y zona horaria del país (FR-026)', async () => {
    const empresa = await company(app);
    const add = (division: string, ciudad: string, zona: string) =>
      app.query(
        `insert into organizacion.establecimiento
           (empresa_id, nombre, pais_codigo, division_codigo, ciudad_codigo, direccion_cifrada, zona_horaria, actualizado_por)
         values ($1, 'Sede de prueba', 'EC', $2, $3, $4, $5, $6)`,
        [empresa, division, ciudad, cipher(), zona, randomUUID()],
      );
    expect(await codeOf(add('20', '2003', 'Pacific/Galapagos'))).toBe('ok');
    expect(await codeOf(add('17', '2003', 'America/Guayaquil'))).toBe('23503');
    expect(await codeOf(add('17', '1701', 'Etc/GMT+5'))).toBe('23503');
  });

  it('rechaza valores fuera de los permitidos y datos incompletos', async () => {
    const empresa = await company(app);
    const user = randomUUID();
    expect(await codeOf(company(app, { tipo: 'COOPERATIVA' }))).toBe('23514');
    expect(await codeOf(company(app, { indice: bytes(16) }))).toBe('23514');
    // Invitación: 7 días exactos y estado coherente con su resolución.
    const invitation = (vence: string, estado = 'PENDIENTE') =>
      app.query(
        `insert into organizacion.invitacion (empresa_id, token_hash, papel, creada_por, creada_en, vence_en, estado)
         values ($1, $2, 'MIEMBRO', $3, timestamptz '2026-12-24 10:00:00+00', $4::timestamptz, $5)`,
        [empresa, bytes(32), user, vence, estado],
      );
    expect(await codeOf(invitation('2026-12-31 10:00:00+00'))).toBe('ok');
    expect(await codeOf(invitation('2026-12-30 10:00:00+00'))).toBe('23514');
    expect(await codeOf(invitation('2026-12-31 10:00:00+00', 'ACEPTADA'))).toBe('23514');
    // Actividad: solo tipos conocidos y detalle como objeto.
    expect(await codeOf(app.query("insert into organizacion.registro_actividad (tipo) values ('EMPRESA_BORRADA')"))).toBe('23514');
    expect(
      await codeOf(app.query("insert into organizacion.registro_actividad (tipo, detalle) values ('LIMITE_ALCANZADO', '[]')")),
    ).toBe('23514');
    // Verificación: el sistema no tiene cuenta; una persona sí.
    const file = (await app.query<{ id: string }>('insert into proveedores.expediente (empresa_id) values ($1) returning id', [empresa]))
      .rows[0]?.id;
    expect(
      await codeOf(
        app.query(
          "insert into proveedores.verificacion (expediente_id, estado, responsable_tipo, responsable_usuario_id, motivo) values ($1, 'PENDIENTE', 'SISTEMA', $2, 'X')",
          [file, user],
        ),
      ),
    ).toBe('23514');
    // Un expediente por empresa.
    expect(await codeOf(app.query('insert into proveedores.expediente (empresa_id) values ($1)', [empresa]))).toBe('23505');
  });
});
