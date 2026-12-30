// Aplicación y servidor falso de identidad para las pruebas de negocios. Todos los datos son inventados.
import { randomInt, randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { LOGGER } from '@spaceglobal/service-kit';
import type pg from 'pg';
import request from 'supertest';
import { inject } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import type { AppConfig } from '../src/config/config.js';
import { createLogger } from '../src/config/logging.js';
import { type IdentityStub, startIdentityStub } from './identity-stub.js';
import { startReservationsStub } from './reservations-stub.js';
import { connectAs, integrationConfig } from './support.js';

export const ORIGIN = 'https://localhost';

export async function startCompaniesApp(overrides: Partial<AppConfig> = {}) {
  const stub: IdentityStub = await startIdentityStub();
  const reservations = await startReservationsStub();
  const config = integrationConfig({
    identity: { url: stub.url, token: stub.token },
    reservations: { url: reservations.url, token: reservations.token },
    ...overrides,
  });
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString('utf8'));
      cb();
    },
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
    .overrideProvider(LOGGER)
    .useValue(createLogger('trace', stream))
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, config);
  await app.init();
  const server = app.getHttpServer();
  await new Promise<void>((resolve) => server.listen({ port: 0, host: '127.0.0.1', backlog: 512 }, resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  /** Una persona nueva con sesión vigente. */
  const person = () => {
    const userId = randomUUID();
    const token = randomUUID();
    stub.sessions.set(token, { userId });
    const cookie = `__Host-sg_session=${token}`;
    // Cada persona llega desde su propia dirección inventada: el límite de enlaces es por origen.
    const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
    const post = (path: string, body?: object) =>
      request(base)
        .post(path)
        .set('Cookie', cookie)
        .set('Origin', ORIGIN)
        .set('X-Forwarded-For', ip)
        .send(body);
    return {
      userId,
      invite: (id: string, role: string) => post(`/companies/${id}/invitations`, { role }),
      invitations: (id: string) => request(base).get(`/companies/${id}/invitations`).set('Cookie', cookie),
      cancelInvitation: (id: string, invitationId: string) =>
        post(`/companies/${id}/invitations/${invitationId}/cancel`),
      preview: (token: string) => post('/invitations/preview', { token }),
      accept: (token: string) => post('/invitations/accept', { token }),
      reject: (token: string) => post('/invitations/reject', { token }),
      list: () => request(base).get('/companies').set('Cookie', cookie),
      get: (id: string) => request(base).get(`/companies/${id}`).set('Cookie', cookie),
      verification: (id: string) => request(base).get(`/companies/${id}/verification`).set('Cookie', cookie),
      establishments: (id: string) => request(base).get(`/companies/${id}/establishments`).set('Cookie', cookie),
      addEstablishment: (id: string, body: object) =>
        request(base).post(`/companies/${id}/establishments`).set('Cookie', cookie).set('Origin', ORIGIN).send(body),
      editEstablishment: (id: string, establishmentId: string, body: object) =>
        request(base)
          .patch(`/companies/${id}/establishments/${establishmentId}`)
          .set('Cookie', cookie)
          .set('Origin', ORIGIN)
          .send(body),
      permission: (id: string, memberId: string, body: object) =>
        request(base)
          .put(`/companies/${id}/members/${memberId}/booking-permission`)
          .set('Cookie', cookie)
          .set('Origin', ORIGIN)
          .send(body),
      permissionFrom: (origin: string, path: string) =>
        request(base).put(path).set('Cookie', cookie).set('Origin', origin).send({ canBook: true }),
      members: (id: string) => request(base).get(`/companies/${id}/members`).set('Cookie', cookie),
      changeRole: (id: string, memberId: string, body: object) =>
        request(base)
          .patch(`/companies/${id}/members/${memberId}`)
          .set('Cookie', cookie)
          .set('Origin', ORIGIN)
          .send(body),
      removeMember: (id: string, memberId: string) =>
        request(base).delete(`/companies/${id}/members/${memberId}`).set('Cookie', cookie).set('Origin', ORIGIN),
      leave: (id: string) =>
        request(base).post(`/companies/${id}/membership/leave`).set('Cookie', cookie).set('Origin', ORIGIN),
      register: (body: object) =>
        request(base).post('/companies').set('Cookie', cookie).set('Origin', ORIGIN).send(body),
      update: (id: string, body: object) =>
        request(base).patch(`/companies/${id}`).set('Cookie', cookie).set('Origin', ORIGIN).send(body),
    };
  };

  return {
    app,
    stub,
    reservations,
    person,
    /** Sin sesión, desde la dirección que se indique. */
    anonymous: (path: string, ip: string) =>
      request(base).post(path).set('Origin', ORIGIN).set('X-Forwarded-For', ip),
    logs: () => lines.join(''),
    close: async () => {
      await app.close();
      await stub.close();
      await reservations.close();
    },
  };
}

/** RUC inventado de sociedad privada (tercer dígito 9, sin verificador). */
export const fakeRuc = () => `179${String(randomInt(0, 10_000_000)).padStart(7, '0')}001`;

export const companyBody = (overrides: Record<string, unknown> = {}) => ({
  legalName: 'Eventos de Prueba',
  taxpayerType: 'PRIVATE_COMPANY',
  taxId: fakeRuc(),
  location: { country: 'EC', division: '17', city: '1701' },
  address: 'Calle Inventada 123',
  ...overrides,
});

export const establishmentBody = (overrides: Record<string, unknown> = {}) => ({
  name: 'Salón de Prueba',
  location: { country: 'EC', division: '17', city: '1701' },
  address: 'Avenida Inventada 45',
  timeZone: 'America/Guayaquil',
  ...overrides,
});

/** Conexión directa con el rol del servicio, para mirar lo que quedó guardado. */
export async function appClient(): Promise<pg.Client> {
  const connected = await connectAs(inject('db').app, 'sg_organizations');
  if (!connected.ok) throw new Error(`No se pudo conectar: ${connected.code}`);
  return connected.client;
}
