// Ayudas de las pruebas de integración de svc-finance. Datos inventados.
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { InternalListener } from '@spaceglobal/service-kit';
import pg from 'pg';
import request from 'supertest';
import { inject } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import type { AppConfig } from '../src/config/config.js';
import { testConfig } from '../src/test-support/test-config.js';
import type { RoleCredentials } from './setup.js';

export function integrationConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const db = inject('db');
  return testConfig({
    database: {
      host: db.host,
      port: db.port,
      database: 'sg_finance',
      user: db.app.user,
      password: db.app.password,
      ssl: false,
      max: 10,
    },
    ...overrides,
  });
}

/** Intenta conectar con un rol a una base. Devuelve el cliente, o el código de error de PostgreSQL. */
export async function connectAs(
  role: RoleCredentials,
  database: string,
): Promise<{ ok: true; client: pg.Client } | { ok: false; code: string }> {
  const db = inject('db');
  const client = new pg.Client({ host: db.host, port: db.port, database, user: role.user, password: role.password });
  try {
    await client.connect();
    return { ok: true, client };
  } catch (error) {
    await client.end().catch(() => undefined);
    return { ok: false, code: (error as { code?: string }).code ?? 'desconocido' };
  }
}

/** `events`: el Redis de los avisos (R4 fase 9B). Sin él, solo la ruta interna. */
export async function startFinanceApp(options: { events?: { url: string; password: string } } = {}) {
  const config = integrationConfig(options.events ? { events: options.events } : {});
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app);
  await app.init();
  const server = app.getHttpServer();
  await new Promise<void>((resolve) => server.listen({ port: 0, host: '127.0.0.1' }, resolve));
  const publicBase = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const internal = `http://127.0.0.1:${await app.get(InternalListener).listen(app, 0, '127.0.0.1')}`;
  const bearer = `Bearer ${config.reservationsCallerToken}`;

  return {
    app,
    public: () => request(publicBase),
    internal: () => request(internal),
    charge: (body: object) => request(internal).post('/internal/charges').set('Authorization', bearer).send(body),
    close: (bookingId: string) =>
      request(internal).post(`/internal/charges/${bookingId}/close`).set('Authorization', bearer),
    state: (bookingId: string) => request(internal).get(`/internal/charges/${bookingId}`).set('Authorization', bearer),
    refund: (body: object) => request(internal).post('/internal/refunds').set('Authorization', bearer).send(body),
    stop: () => app.close(),
  };
}
