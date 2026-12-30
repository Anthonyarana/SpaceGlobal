// R2 T125 a T134: las migraciones se pueden aplicar otra vez sin daño (organizations-migrate se ejecuta en cada
// despliegue) y siguen coincidiendo con schema.prisma.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { assertNoDrift, prisma } from './setup.js';
import { connectAs } from './support.js';

let su: pg.Client;

beforeAll(async () => {
  const r = await connectAs(inject('db').superuser, 'sg_organizations');
  if (!r.ok) throw new Error(r.message);
  su = r.client;
});
afterAll(async () => {
  await su.end();
});

const snapshot = async () =>
  (
    await su.query<{ t: string; n: string }>(`
      select 'migraciones' as t, count(*)::text as n from public._prisma_migrations where finished_at is not null
      union all select 'pais', count(*)::text from organizacion.pais where codigo = 'EC'
      union all select 'division', count(*)::text from organizacion.division where pais_codigo = 'EC'
      union all select 'ciudad', count(*)::text from organizacion.ciudad where pais_codigo = 'EC'
      order by 1`)
  ).rows;

describe('migraciones de sg_organizations', () => {
  it('se aplicaron todas, sin errores', async () => {
    const applied = (
      await su.query<{ migration_name: string }>(
        'select migration_name from public._prisma_migrations where finished_at is not null and rolled_back_at is null order by 1',
      )
    ).rows.map((r) => r.migration_name);
    expect(applied).toEqual([
      '20261225100100_esquemas',
      '20261225100200_catalogo',
      '20261225100300_catalogo_ecuador_inec_2026',
      '20261225100400_empresas',
      '20261225100500_limites_y_actividad',
      '20261225100600_verificacion',
      '20261231000100_documentos_del_negocio',
      '20270102000100_revision_y_decision',
      '20270102000200_consulta_de_negocios',
      '20270103000100_historial_consultado',
      '20270128000100_direccion_consultada',
      '20270130000100_permiso_reservar',
      '20270201000100_avisos_de_suspension',
    ]);
  });

  it('aplicarlas otra vez no cambia nada y siguen coincidiendo con schema.prisma', async () => {
    const before = await snapshot();
    const out = prisma(['migrate', 'deploy'], inject('db').migratorUrl);
    expect(out).toContain('No pending migrations to apply');
    expect(await snapshot()).toEqual(before);
    assertNoDrift(inject('db').migratorUrl);
  });
});
