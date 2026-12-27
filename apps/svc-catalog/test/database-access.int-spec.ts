// R3 T403 y T404: cada servicio entra solo a su base (constitución, principio III), el guion se puede repetir y /health
// comprueba la conexión real a sg_catalog.
import { execFileSync } from 'node:child_process';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import type { AppConfig } from '../src/config/config.js';
import { assertNoDrift, INIT_CATALOG, type IntegrationDb, prisma } from './setup.js';
import { connectAs, integrationConfig } from './support.js';

type Role = { [K in keyof IntegrationDb]: IntegrationDb[K] extends { user: string } ? K : never }[keyof IntegrationDb];

async function enters(role: Role, database: string): Promise<true | string> {
  const result = await connectAs(inject('db')[role], database);
  if (!result.ok) return result.code;
  await result.client.end();
  return true;
}
const DENIED = '42501'; // "permission denied for database"

describe('cada servicio entra solo a su base', () => {
  it.each(['app', 'migrator'] as const)('%s de catálogo entra a sg_catalog y a ninguna otra', async (role) => {
    expect(await enters(role, 'sg_catalog')).toBe(true);
    for (const database of ['sg_identity', 'sg_organizations', 'postgres', 'template1']) {
      expect(await enters(role, database), database).toBe(DENIED);
    }
  });

  it.each(['identityApp', 'organizationsApp'] as const)('%s no entra a sg_catalog', async (role) => {
    expect(await enters(role, 'sg_catalog')).toBe(DENIED);
  });

  it('el rol del servicio no crea tablas', async () => {
    const connected = await connectAs(inject('db').app, 'sg_catalog');
    if (!connected.ok) throw new Error(connected.code);
    for (const schema of ['public', 'catalogo']) {
      await expect(connected.client.query(`CREATE TABLE ${schema}.prueba (id int)`)).rejects.toMatchObject({ code: DENIED });
    }
    await connected.client.end();
  });

  it('repetir init-catalog.sh, como `pnpm db:init:catalog`, no cambia los accesos', async () => {
    const out = execFileSync('docker', ['exec', '-u', 'postgres', inject('db').containerId, 'bash', INIT_CATALOG], {
      encoding: 'utf8',
    });
    expect(out).toContain('init-catalog: base sg_catalog y roles listos');
    expect(await enters('app', 'sg_catalog')).toBe(true);
    expect(await enters('identityApp', 'sg_catalog')).toBe(DENIED);
  });

  it('aplicar otra vez las migraciones no cambia nada', () => {
    const { migratorUrl } = inject('db');
    expect(prisma(['migrate', 'deploy'], migratorUrl)).toContain('No pending migrations');
    assertNoDrift(migratorUrl);
  });
});

describe('/health', () => {
  let app: NestExpressApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });
  const health = async (config: AppConfig) => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = configureApp(moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false }), config);
    await app.init();
    return request(app.getHttpServer()).get('/health');
  };

  it('200 con su base', async () => {
    expect((await health(integrationConfig())).body).toEqual({ status: 'ok' });
  });

  it('503 si se le configura la base de otro servicio', async () => {
    const base = integrationConfig();
    const res = await health({ ...base, database: { ...base.database, database: 'sg_identity' } });
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'error' });
  });
});
