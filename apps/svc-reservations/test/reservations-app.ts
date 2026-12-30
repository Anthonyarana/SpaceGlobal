// Aplicación y servidores falsos de identidad y catálogo para las pruebas de reservas. Datos inventados.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { ResourceAccess } from '@spaceglobal/contracts';
import { createLogger, InternalListener, LOGGER } from '@spaceglobal/service-kit';
import request from 'supertest';
import { inject } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { startCatalogStub, startFinanceStub, startIdentityStub, startOrganizationsStub, type StubSession } from './stubs.js';
import { connectAs, integrationConfig } from './support.js';

export const ORIGIN = 'https://localhost';
export const CATALOG_TOKEN = 'token-del-catalogo-ante-reservas-0123456789';
export const ORGANIZATIONS_TOKEN = 'token-de-organizaciones-ante-reservas-01234';

/**
 * `events`: el Redis de los avisos (R4 fase 9). Sin él, la aplicación solo tiene el repaso.
 * `logs`: recibe cada línea que el servicio registraría (R4 fase 10).
 */
export async function startReservationsApp(
  options: { events?: { url: string; password: string }; logs?: string[] } = {},
) {
  const identity = await startIdentityStub();
  const catalog = await startCatalogStub();
  const organizations = await startOrganizationsStub();
  const finance = await startFinanceStub();
  const config = integrationConfig({
    identity: { url: identity.url, token: identity.token },
    catalog: { url: catalog.url, token: catalog.token },
    organizations: { url: organizations.url, token: organizations.token },
    finance: { url: finance.url, token: finance.token },
    catalogCallerToken: CATALOG_TOKEN,
    organizationsCallerToken: ORGANIZATIONS_TOKEN,
    ...(options.events ? { events: options.events } : {}),
  });
  const builder = Test.createTestingModule({ imports: [AppModule.forRoot(config)] });
  const { logs } = options;
  if (logs) {
    const sink = { write: (line: string) => void logs.push(line) };
    builder.overrideProvider(LOGGER).useValue(createLogger('debug', sink, { service: 'svc-reservations' }));
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, config);
  await app.init();
  const server = app.getHttpServer();
  await new Promise<void>((resolve) => server.listen({ port: 0, host: '127.0.0.1' }, resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const internalPort = await app.get(InternalListener).listen(app, 0, '127.0.0.1');
  const internal = `http://127.0.0.1:${internalPort}`;

  const person = (session: Partial<StubSession> = {}, userId = randomUUID()) => {
    const token = randomUUID();
    identity.sessions.set(token, { userId, ...session });
    const cookie = `__Host-sg_session=${token}`;
    const get = (path: string) => request(base).get(path).set('Cookie', cookie);
    const send = (method: 'put' | 'post' | 'delete', path: string, body?: object, origin = ORIGIN) =>
      request(base)[method](path).set('Cookie', cookie).set('Origin', origin).send(body);
    return {
      userId,
      schedule: (resourceId: string) => get(`/resources/${resourceId}/schedule`),
      putSchedule: (resourceId: string, body: object, origin?: string) =>
        send('put', `/resources/${resourceId}/schedule`, body, origin),
      blocks: (resourceId: string) => get(`/resources/${resourceId}/blocks`),
      block: (resourceId: string, body: object) => send('post', `/resources/${resourceId}/blocks`, body),
      cancelBlock: (resourceId: string, blockId: string) => send('delete', `/resources/${resourceId}/blocks/${blockId}`),
      book: (body: object, origin?: string) => send('post', '/bookings', body, origin),
      mine: (query = '') => get(`/bookings${query}`),
      annulmentPreview: (companyId: string) => get(`/staff/companies/${companyId}/annulment-preview`),
      current: () => get('/bookings/current'),
      pay: (bookingId: string, body: object, origin?: string) => send('post', `/bookings/${bookingId}/payment`, body, origin),
      detail: (bookingId: string) => get(`/bookings/${bookingId}`),
      received: (companyId: string, query = '') => get(`/companies/${companyId}/received${query}`),
      receivedSummary: (companyId: string) => get(`/companies/${companyId}/received/summary`),
      receivedDetail: (companyId: string, bookingId: string) => get(`/companies/${companyId}/received/${bookingId}`),
      settings: (companyId: string) => get(`/companies/${companyId}/booking-settings`),
      putSettings: (companyId: string, body: object, origin?: string) =>
        send('put', `/companies/${companyId}/booking-settings`, body, origin),
    };
  };

  return {
    app,
    identity,
    catalog,
    organizations,
    finance,
    person,
    /** Un negocio con quien administra y un miembro, como los conoce organizaciones. */
    business({ verified = true } = {}) {
      const companyId = randomUUID();
      const admin = person();
      const member = person();
      organizations.members.set(`${companyId}:${admin.userId}`, { role: 'ADMINISTRATOR', verified });
      organizations.members.set(`${companyId}:${member.userId}`, { role: 'MEMBER', verified });
      return { companyId, admin, member };
    },
    anonymous: () => request(base),
    public: () => request(base),
    internal: () => request(internal),
    /** Un recurso con quien administra su negocio y un miembro. */
    resource(extra: Partial<ResourceAccess> = {}) {
      const id = randomUUID();
      const admin = person();
      const member = person();
      const data: ResourceAccess = {
        role: 'ADMINISTRATOR',
        canEdit: true,
        timeZone: 'America/Guayaquil',
        published: false,
        minimumHours: null,
        unitIds: [],
        ...extra,
      };
      catalog.resources.set(`${id}:${admin.userId}`, data);
      catalog.resources.set(`${id}:${member.userId}`, { ...data, role: 'MEMBER', canEdit: false });
      return {
        id,
        admin,
        member,
        data,
        adminWith: (s: Partial<StubSession>) => person(s, admin.userId),
        change: (next: Partial<ResourceAccess>) => Object.assign(data, next),
      };
    },
    close: async () => {
      await app.close();
      await identity.close();
      await catalog.close();
      await organizations.close();
      await finance.close();
    },
  };
}

/** Conexión directa con el rol del servicio, para probar sus permisos y lo guardado. */
export async function appClient() {
  const connected = await connectAs(inject('db').app, 'sg_reservations');
  if (!connected.ok) throw new Error(`No se pudo conectar: ${connected.code}`);
  return connected.client;
}
