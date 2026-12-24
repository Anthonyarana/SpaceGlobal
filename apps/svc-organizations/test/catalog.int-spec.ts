// R2 T127: el catálogo cargado por la migración 20261225100300 coincide fila por fila con packages/geo
// (research.md §2), incluidas las cabeceras cantonales, y no tiene el código 90. Se lee como sg_organizations_app.
import { geo } from '@spaceglobal/geo';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { connectAs } from './support.js';

let client: pg.Client;

beforeAll(async () => {
  const r = await connectAs(inject('db').app, 'sg_organizations');
  if (!r.ok) throw new Error(r.message);
  client = r.client;
});
afterAll(async () => {
  await client.end();
});

const rows = async <T extends pg.QueryResultRow>(sql: string) => (await client.query<T>(sql)).rows;

describe('catálogo de Ecuador en sg_organizations', () => {
  const ec = geo.country('EC');

  it('el país coincide con el paquete y es el único habilitado', async () => {
    expect(await rows("select * from organizacion.pais where codigo = 'EC'")).toEqual([
      {
        codigo: 'EC',
        clave_nombre: ec?.nameKey,
        clave_division: ec?.divisionKey,
        clave_identificacion: ec?.taxIdKey,
        habilitado: true,
      },
    ]);
    const enabled = await rows<{ codigo: string }>('select codigo from organizacion.pais where habilitado order by codigo');
    expect(enabled.map((r) => r.codigo)).toEqual(['EC']);
  });

  it('las zonas horarias son las del paquete', async () => {
    const zones = await rows<{ zona: string }>("select zona from organizacion.pais_zona_horaria where pais_codigo = 'EC' order by zona");
    expect(zones.map((r) => r.zona)).toEqual([...geo.timeZones('EC')].sort());
  });

  it('la versión del catálogo guarda la fuente, la URL, la fecha de corte y la huella del archivo del INEC', async () => {
    const [version] = await rows<{ fuente: string; titulo: string; url: string; archivo_sha256: string; fecha_corte: string }>(
      "select fuente, titulo, url, archivo_sha256, to_char(fecha_corte, 'YYYY-MM-DD') as fecha_corte from organizacion.catalogo_version where pais_codigo = 'EC'",
    );
    expect(version).toEqual({
      fuente: ec?.source.institution,
      titulo: ec?.source.title,
      url: ec?.source.url,
      archivo_sha256: ec?.source.fileSha256,
      fecha_corte: ec?.source.cutoffDate,
    });
  });

  it('las 24 provincias coinciden con el paquete, con su zona propuesta', async () => {
    const divisions = await rows(
      "select codigo, nombre_oficial, nombre, zona_horaria_propuesta, vigente from organizacion.division where pais_codigo = 'EC' order by codigo",
    );
    expect(divisions).toEqual(
      geo.divisions('EC').map((d) => ({
        codigo: d.code,
        nombre_oficial: d.officialName,
        nombre: d.name,
        zona_horaria_propuesta: d.proposedTimeZone,
        vigente: true,
      })),
    );
    expect(divisions).toHaveLength(24);
  });

  it('los 222 cantones coinciden con el paquete, cada uno en su provincia y con su cabecera', async () => {
    const cities = await rows(
      "select codigo, division_codigo, nombre_oficial, nombre, cabecera_nombre_oficial, cabecera_nombre, vigente from organizacion.ciudad where pais_codigo = 'EC' order by codigo",
    );
    const expected = geo
      .divisions('EC')
      .flatMap((d) =>
        geo.cities('EC', d.code).map((c) => ({
          codigo: c.code,
          division_codigo: d.code,
          nombre_oficial: c.officialName,
          nombre: c.name,
          cabecera_nombre_oficial: c.seatOfficialName,
          cabecera_nombre: c.seatName,
          vigente: true,
        })),
      )
      .sort((a, b) => a.codigo.localeCompare(b.codigo));
    expect(cities).toEqual(expected);
    expect(cities).toHaveLength(222);
  });

  it('no tiene el código 90 ("Zona en estudio") ni sus cantones', async () => {
    expect(await rows("select codigo from organizacion.division where pais_codigo = 'EC' and codigo = '90'")).toEqual([]);
    expect(await rows("select codigo from organizacion.ciudad where pais_codigo = 'EC' and codigo like '90%'")).toEqual([]);
  });

  it('Pastaza (1601) tiene la cabecera Puyo y Santa Cruz (2003) la cabecera Puerto Ayora', async () => {
    expect(
      await rows("select codigo, nombre, cabecera_nombre from organizacion.ciudad where codigo in ('1601', '2003') order by codigo"),
    ).toEqual([
      { codigo: '1601', nombre: 'Pastaza', cabecera_nombre: 'Puyo' },
      { codigo: '2003', nombre: 'Santa Cruz', cabecera_nombre: 'Puerto Ayora' },
    ]);
  });
});
