// Levanta svc-identity contra la base de integración, con la misma configuración HTTP que en producción
// (configureApp) y con los registros capturados en memoria para revisarlos (SC-005).
import { randomInt, randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import type { AppConfig } from '../src/config/config.js';
import { type Clock, CLOCK } from '../src/infrastructure/clock.js';
import { createLogger, LOGGER } from '../src/infrastructure/logging/logger.js';
import { SessionsModule } from '../src/sessions/sessions.module.js';
import { integrationConfig } from './support.js';

export const ORIGIN = 'https://localhost';

export interface TestApp {
  app: NestExpressApplication;
  http: () => ReturnType<typeof request>;
  logs: () => string;
  close: () => Promise<void>;
}

/** `clock` reemplaza el reloj del sistema, para probar el vencimiento de las sesiones (SC-006). */
export async function startApp(overrides: Partial<AppConfig> = {}, options: { clock?: Clock; probes?: Type[] } = {}): Promise<TestApp> {
  const config = integrationConfig(overrides);
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString('utf8'));
      cb();
    },
  });
  let builder = Test.createTestingModule({
    // `probes`: rutas solo de prueba para las protecciones que todavía no usa ninguna operación real.
    imports: [AppModule.forRoot(config), ...(options.probes ? [SessionsModule] : [])],
    controllers: options.probes ?? [],
  })
    .overrideProvider(LOGGER)
    .useValue(createLogger('trace', stream));
  if (options.clock) builder = builder.overrideProvider(CLOCK).useValue(options.clock);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, config);
  // Escucha una vez en un puerto real. Sin esto, supertest abre un servidor temporal por cada petición, y cientos
  // de peticiones simultáneas agotan las conexiones del sistema (ECONNREFUSED) antes de llegar al servicio.
  // La cola de conexiones pendientes (backlog) se amplía: en Windows la predeterminada es menor.
  await app.init();
  const httpServer = app.getHttpServer();
  await new Promise<void>((resolve) => httpServer.listen({ port: 0, host: '127.0.0.1', backlog: 4096 }, resolve));
  const address = httpServer.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    app,
    http: () => request(baseUrl),
    logs: () => lines.join(''),
    close: () => app.close(),
  };
}

/** Dirección de red distinta por prueba: el límite por origen de una prueba no afecta a las demás. */
export function randomIp(): string {
  return `10.${randomInt(0, 256)}.${randomInt(0, 256)}.${randomInt(1, 255)}`;
}

/** Correo inventado y único (principio IX, regla 8: sin datos reales). */
export function uniqueEmail(prefix = 'persona'): string {
  return `${prefix}.${randomUUID().slice(0, 8)}@ejemplo.com`;
}

export interface LegalIds {
  termsDocumentId: string;
  privacyDocumentId: string;
}

export async function currentLegalIds(t: TestApp): Promise<LegalIds> {
  const res = await t.http().get('/legal-documents').expect(200);
  const docs = res.body as Array<{ id: string; type: string }>;
  const find = (type: string) => {
    const doc = docs.find((d) => d.type === type);
    if (!doc) throw new Error(`Falta el texto legal ${type}`);
    return doc.id;
  };
  return { termsDocumentId: find('TERMS'), privacyDocumentId: find('PRIVACY') };
}

export function accountPayload(legal: LegalIds, overrides: Record<string, unknown> = {}) {
  return {
    fullName: 'Ana Pérez',
    email: uniqueEmail('ana'),
    password: 'caballo correcto batería grapa',
    phone: '+593991234567',
    location: { country: 'EC' },
    isAdult: true,
    ...legal,
    ...overrides,
  };
}

/** POST /accounts con Origin permitido y una dirección de red elegida. */
export function register(t: TestApp, body: unknown, ip = randomIp()) {
  return t.http().post('/accounts').set('Origin', ORIGIN).set('X-Forwarded-For', ip).send(body as object);
}

/** POST /sessions con Origin permitido y una dirección de red elegida. */
export function login(t: TestApp, body: unknown, ip = randomIp()) {
  return t.http().post('/sessions').set('Origin', ORIGIN).set('X-Forwarded-For', ip).send(body as object);
}

/** DELETE /sessions/current con la cookie indicada. */
export function logout(t: TestApp, cookie: string) {
  return t.http().delete('/sessions/current').set('Origin', ORIGIN).set('Cookie', cookie);
}

/** GET /me con la cookie indicada. */
export function getMe(t: TestApp, cookie: string) {
  return t.http().get('/me').set('Cookie', cookie);
}

/** Crea una cuenta y devuelve su correo y contraseña, para las pruebas de acceso. */
export async function createAccount(t: TestApp, overrides: Record<string, unknown> = {}) {
  const legal = await currentLegalIds(t);
  const body = accountPayload(legal, overrides);
  const res = await register(t, body);
  if (res.status !== 201) throw new Error(`No se pudo crear la cuenta de prueba: ${res.status}`);
  return { email: body.email, password: body.password, userId: (res.body as { id: string }).id };
}

/** Extrae "__Host-sg_session=<valor>" de Set-Cookie para reenviarlo. */
export function sessionCookieFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
  const cookie = list.find((c) => c.startsWith('__Host-sg_session='));
  if (!cookie) throw new Error('La respuesta no abrió sesión');
  return cookie.split(';')[0] as string;
}
