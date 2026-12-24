// R2 T117 y T124: cada servicio entra solo a su base (constitución, principio III; "Cada servicio usa su propia base
// de datos y credenciales con los permisos mínimos"). Con PostgreSQL real y los dos scripts de inicio.
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, inject, it } from 'vitest';
import { connectAs } from './support.js';
import { INIT_ORGANIZATIONS } from './setup.js';

const DATABASES = ['sg_organizations', 'sg_identity', 'postgres', 'template1'] as const;
const opened: Array<{ end(): Promise<void> }> = [];

afterAll(async () => {
  await Promise.all(opened.map((c) => c.end()));
});

async function canEnter(role: 'app' | 'migrator' | 'identityApp' | 'identityMigrator', database: string) {
  const result = await connectAs(inject('db')[role], database);
  if (result.ok) {
    opened.push(result.client);
    return { ok: true as const, client: result.client };
  }
  return result;
}

describe('sg_organizations_app (rol de svc-organizations)', () => {
  it('entra a sg_organizations', async () => {
    const r = await canEnter('app', 'sg_organizations');
    expect(r.ok).toBe(true);
    if (r.ok) expect((await r.client.query('select current_database() as db')).rows[0]).toEqual({ db: 'sg_organizations' });
  });

  it.each(DATABASES.filter((d) => d !== 'sg_organizations'))('no puede entrar a %s', async (database) => {
    const r = await canEnter('app', database);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('42501'); // insufficient_privilege: "permission denied for database"
  });

  it('no es superusuario ni puede crear bases ni roles', async () => {
    const r = await canEnter('app', 'sg_organizations');
    if (!r.ok) throw new Error(r.message);
    const role = (
      await r.client.query<{ rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean }>(
        'select rolsuper, rolcreatedb, rolcreaterole from pg_roles where rolname = current_user',
      )
    ).rows[0];
    expect(role).toEqual({ rolsuper: false, rolcreatedb: false, rolcreaterole: false });
  });

  it('no puede crear tablas: el esquema public no le da permisos', async () => {
    const r = await canEnter('app', 'sg_organizations');
    if (!r.ok) throw new Error(r.message);
    await expect(r.client.query('create table public.prueba (id int)')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('sg_organizations_migrator', () => {
  it('entra a sg_organizations, que le pertenece, y a ninguna otra base', async () => {
    const own = await canEnter('migrator', 'sg_organizations');
    expect(own.ok).toBe(true);
    if (own.ok) {
      const owner = (
        await own.client.query<{ owner: string }>(
          "select pg_get_userbyid(datdba) as owner from pg_database where datname = 'sg_organizations'",
        )
      ).rows[0];
      expect(owner).toEqual({ owner: 'sg_organizations_migrator' });
    }
    for (const database of ['sg_identity', 'postgres', 'template1']) {
      expect((await canEnter('migrator', database)).ok, database).toBe(false);
    }
  });
});

describe('roles de svc-identity', () => {
  it.each(['identityApp', 'identityMigrator'] as const)('%s no puede entrar a sg_organizations', async (role) => {
    const r = await canEnter(role, 'sg_organizations');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('42501');
  });

  it('svc-identity sigue entrando a sg_identity', async () => {
    expect((await canEnter('identityApp', 'sg_identity')).ok).toBe(true);
  });
});

describe('init-organizations.sh se puede repetir sin daño (T117)', () => {
  it('una segunda ejecución termina bien y deja los mismos accesos', async () => {
    const db = inject('db');
    // Se ejecuta dentro del contenedor de la prueba, como `pnpm db:init:organizations` en el entorno local.
    const out = execFileSync('docker', ['exec', '-u', 'postgres', db.containerId, 'bash', INIT_ORGANIZATIONS], {
      encoding: 'utf8',
    });
    expect(out).toContain('init-organizations: base sg_organizations y roles listos');

    expect((await canEnter('app', 'sg_organizations')).ok).toBe(true);
    expect((await canEnter('app', 'sg_identity')).ok).toBe(false);
    expect((await canEnter('identityApp', 'sg_identity')).ok).toBe(true);
    expect((await canEnter('identityApp', 'sg_organizations')).ok).toBe(false);
  });
});
