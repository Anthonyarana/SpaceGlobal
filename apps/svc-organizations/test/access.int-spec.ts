// R2B T306 y T307 (spec 003, FR-004 a FR-006): una cuenta interna no usa ninguna operación de clientes, y una ruta con
// permiso solo responde a quien lo tiene ahora. Identidad es el servidor falso; los datos son inventados.
import { randomUUID } from 'node:crypto';
import { Controller, Get, UseGuards } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { RequirePermission } from '@spaceglobal/service-kit';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { SessionGuard } from '../src/identity-client/session.guard.js';
import { type IdentityStub, type StubSession, startIdentityStub } from './identity-stub.js';
import { integrationConfig } from './support.js';

@Controller('prueba-permiso')
@UseGuards(SessionGuard)
class ProbeController {
  @Get('decidir')
  @RequirePermission('NEGOCIOS_DECIDIR')
  decide() {
    return {};
  }
}

let app: NestExpressApplication;
let stub: IdentityStub;

beforeAll(async () => {
  stub = await startIdentityStub();
  const config = integrationConfig({ identity: { url: stub.url, token: stub.token } });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
    controllers: [ProbeController],
  }).compile();
  app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app, config);
  await app.init();
});
afterAll(async () => {
  await app.close();
  await stub.close();
});

function signIn(session: Omit<StubSession, 'userId'>) {
  const token = randomUUID();
  stub.sessions.set(token, { userId: randomUUID(), ...session });
  return { token, cookie: `__Host-sg_session=${token}` };
}

const ID = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
const BASE = `/companies/${ID}`;
const LINK = { token: 'A'.repeat(43) };
/** Todas las operaciones privadas del servicio. La vista previa de una invitación es pública y no está aquí. */
const OPERATIONS: [('get' | 'post' | 'patch' | 'delete'), string, object?][] = [
  ['get', '/companies'],
  ['post', '/companies', {}],
  ['get', BASE],
  ['patch', BASE, {}],
  ['get', `${BASE}/verification`],
  ['get', `${BASE}/establishments`],
  ['post', `${BASE}/establishments`, {}],
  ['patch', `${BASE}/establishments/${ID}`, {}],
  ['get', `${BASE}/members`],
  ['patch', `${BASE}/members/${ID}`, {}],
  ['delete', `${BASE}/members/${ID}`],
  ['post', `${BASE}/membership/leave`],
  ['get', `${BASE}/invitations`],
  ['post', `${BASE}/invitations`, {}],
  ['post', `${BASE}/invitations/${ID}/cancel`],
  ['post', '/invitations/accept', LINK],
  ['post', '/invitations/reject', LINK],
];

const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, cookie: string, body?: object) =>
  request(app.getHttpServer())[method](path)
    .set('Cookie', cookie)
    .set('Origin', 'https://localhost')
    .send(body);

describe('una cuenta interna no usa las operaciones de clientes (FR-006)', () => {
  it.each(OPERATIONS)('%s %s responde 404', async (method, path, body) => {
    // Con todos los permisos y sin país: ninguno de los dos cambia la respuesta.
    const { cookie } = signIn({
      accountType: 'INTERNAL',
      permissions: ['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR', 'NEGOCIOS_DECIDIR'],
      countryRequired: true,
    });
    const res = await call(method, path, cookie, body).expect(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('ruta con permiso (FR-002, FR-004, FR-005)', () => {
  const decide = (cookie: string) => call('get', '/prueba-permiso/decidir', cookie);

  it('solo pasa la cuenta interna que lo tiene', async () => {
    await decide(signIn({ accountType: 'INTERNAL', permissions: ['NEGOCIOS_DECIDIR'] }).cookie).expect(200);
    await decide(signIn({ accountType: 'INTERNAL', permissions: ['NEGOCIOS_VER'] }).cookie).expect(404);
    await decide(signIn({ accountType: 'CUSTOMER' }).cookie).expect(404);
    await decide(signIn({ accountType: 'CUSTOMER', permissions: ['NEGOCIOS_DECIDIR'] }).cookie).expect(404);
    await decide('').expect(404);
  });

  it('quitar el permiso rige en la siguiente petición: se pregunta a identidad cada vez', async () => {
    const { token, cookie } = signIn({ accountType: 'INTERNAL', permissions: ['NEGOCIOS_DECIDIR'] });
    await decide(cookie).expect(200);
    stub.sessions.get(token)!.permissions = [];
    await decide(cookie).expect(404);
  });
});
