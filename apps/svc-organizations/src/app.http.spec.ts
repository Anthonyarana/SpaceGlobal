// R2 T120: /health y el formato de error RFC 9457 del servicio nuevo, sin base de datos real (la integración está en
// test/). La base se reemplaza por un doble que responde sano o caído.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { DatabaseService } from './infrastructure/persistence/database.service.js';
import { testConfig } from './test-support/test-config.js';

async function appWith(healthy: boolean): Promise<NestExpressApplication> {
  const config = testConfig();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
    .overrideProvider(DatabaseService)
    .useValue({ isHealthy: () => Promise.resolve(healthy), onModuleDestroy: () => Promise.resolve() })
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, config);
  await app.init();
  return app;
}

describe('svc-organizations HTTP', () => {
  let app: NestExpressApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('GET /health responde 200 {status:"ok"} sin caché cuando la base responde', async () => {
    app = await appWith(true);
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('GET /health responde 503 {status:"error"} cuando la base no responde', async () => {
    app = await appWith(false);
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'error' });
  });

  it('una ruta inexistente responde 404 como problem+json con su identificador de correlación', async () => {
    app = await appWith(true);
    const res = await request(app.getHttpServer()).get('/no-existe');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(JSON.parse(res.text)).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(res.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('no anuncia la tecnología del servidor', async () => {
    app = await appWith(true);
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
