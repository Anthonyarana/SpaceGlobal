// Aplicación y servidores falsos de identidad y organizaciones para las pruebas del catálogo. Datos inventados.
import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { CatalogEstablishment, Permission } from '@spaceglobal/contracts';
import { InternalListener } from '@spaceglobal/service-kit';
import request from 'supertest';
import { inject } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import type { AppConfig } from '../src/config/config.js';
import { startIdentityStub, startOrganizationsStub, startReservationsStub, type StubSession } from './stubs.js';
import { connectAs, integrationConfig } from './support.js';

export const ORIGIN = 'https://localhost';
export const RESERVATIONS_TOKEN = 'token-de-reservas-ante-el-catalogo-0123456789';

export async function startCatalogApp(overrides: Partial<AppConfig> = {}) {
  const identity = await startIdentityStub();
  const organizations = await startOrganizationsStub();
  const reservations = await startReservationsStub();
  const config = integrationConfig({
    reservations: { url: reservations.url, token: reservations.token },
    identity: { url: identity.url, token: identity.token },
    organizations: { url: organizations.url, token: organizations.token },
    reservationsCallerToken: RESERVATIONS_TOKEN,
    ...overrides,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, config);
  await app.init();
  const server = app.getHttpServer();
  await new Promise<void>((resolve) => server.listen({ port: 0, host: '127.0.0.1' }, resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  const internalPort = await app.get(InternalListener).listen(app, 0, '127.0.0.1');

  const person = (session: Partial<StubSession> = {}, userId = randomUUID()) => {
    const token = randomUUID();
    identity.sessions.set(token, { userId, ...session });
    const cookie = `__Host-sg_session=${token}`;
    const get = (path: string) => request(base).get(path).set('Cookie', cookie);
    const renameFrom = (origin: string, companyId: string, body: object) =>
      request(base).put(`/companies/${companyId}/profile`).set('Cookie', cookie).set('Origin', origin).send(body);
    return {
      userId,
      profile: (companyId: string) => get(`/companies/${companyId}/profile`),
      renameFrom,
      rename: (companyId: string, body: object) => renameFrom(ORIGIN, companyId, body),
      staffProfile: (companyId: string) => get(`/staff/companies/${companyId}/profile`),
      cookie,
      putLogo: (companyId: string, image: Buffer, version: number, origin = ORIGIN) =>
        request(base)
          .put(`/companies/${companyId}/logo?version=${version}`)
          .set('Cookie', cookie)
          .set('Origin', origin)
          .set('Content-Type', 'image/jpeg')
          .send(image),
      removeLogo: (companyId: string, version: number) =>
        request(base).delete(`/companies/${companyId}/logo?version=${version}`).set('Cookie', cookie).set('Origin', ORIGIN),
      logo: (companyId: string, size = 'page') => get(`/companies/${companyId}/logo/${size}`),
      get,
      send: (method: 'post' | 'put' | 'patch' | 'delete', path: string, body?: object) =>
        request(base)[method](path).set('Cookie', cookie).set('Origin', ORIGIN).send(body),
      putImage: (path: string, image: Buffer) =>
        request(base).put(path).set('Cookie', cookie).set('Origin', ORIGIN).set('Content-Type', 'image/jpeg').send(image),
    };
  };

  return {
    app,
    base,
    photosDir: config.photosDir,
    identity,
    organizations,
    reservations,
    person,
    staff: (permissions: Permission[]) => person({ accountType: 'INTERNAL', permissions }),
    anonymous: () => request(base),
    internal: () => request(`http://127.0.0.1:${internalPort}`),
    /** Un negocio con quien administra y un miembro. */
    business({ verified = true } = {}) {
      const companyId = randomUUID();
      const admin = person();
      const member = person();
      organizations.add(companyId, admin.userId, 'ADMINISTRATOR', verified);
      organizations.add(companyId, member.userId, 'MEMBER', verified);
      const place = (extra: Partial<CatalogEstablishment> = {}): CatalogEstablishment => {
        const item = {
          companyId,
          establishmentId: randomUUID(),
          name: 'Sede Centro',
          active: true,
          country: 'EC',
          division: '12',
          city: '1205',
          timeZone: 'America/Guayaquil',
          ...extra,
        };
        organizations.establishments(companyId).push(item);
        return item;
      };
      return { companyId, admin, member, place, adminWith: (s: Partial<StubSession>) => person(s, admin.userId) };
    },
    close: async () => {
      await app.close();
      await identity.close();
      await organizations.close();
      await reservations.close();
    },
  };
}

/** Conexión directa con el rol del servicio, para probar sus permisos. */
export async function appClient() {
  const connected = await connectAs(inject('db').app, 'sg_catalog');
  if (!connected.ok) throw new Error(`No se pudo conectar: ${connected.code}`);
  return connected.client;
}
