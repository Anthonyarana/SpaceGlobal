// R2 T120 y T125: /health comprueba, con Prisma desde la Fase 5, la conexión real a sg_organizations con el rol del
// servicio. Si la base no es la suya, /health lo detecta.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import type { AppConfig } from '../src/config/config.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { integrationConfig } from './support.js';

async function start(config: AppConfig): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, config);
  await app.init();
  return app;
}

describe('svc-organizations con PostgreSQL real', () => {
  let app: NestExpressApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('/health responde 200 con Prisma, conectado como sg_organizations_app', async () => {
    app = await start(integrationConfig());
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('trabaja en hora UTC aunque el servidor de la base esté en otra', async () => {
    app = await start(integrationConfig());
    const rows = await app.get(PrismaService).$queryRaw<{ setting: string; source: string }[]>`SELECT setting, source FROM pg_settings WHERE name = 'TimeZone'`;
    // "client": lo fija el servicio, no la configuración del servidor.
    expect(rows).toEqual([{ setting: 'UTC', source: 'client' }]);
  });

  it('si se le configura la base de identidad, no puede entrar y /health responde 503', async () => {
    const base = integrationConfig();
    app = await start({ ...base, database: { ...base.database, database: 'sg_identity' } });
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'error' });
  });
});
