// R2 T157: las rutas privadas de svc-organizations preguntan la sesión a identidad (aquí, el servidor falso). La
// ruta protegida es solo de prueba: las reales llegan en las fases siguientes.
import { randomUUID } from 'node:crypto';
import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { VerifiedSession } from '@spaceglobal/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { IdentityClient } from '../src/identity-client/identity-client.js';
import { CurrentSession, SessionGuard } from '../src/identity-client/session.guard.js';
import { type IdentityStub, startIdentityStub } from './identity-stub.js';
import { integrationConfig } from './support.js';

@Controller('prueba')
@UseGuards(SessionGuard)
class ProbeController {
  @Get()
  read(@CurrentSession() session: VerifiedSession) {
    return { userId: session.userId };
  }

  @Post()
  change() {
    return {};
  }
}

let stub: IdentityStub;
let app: NestExpressApplication;
const userId = randomUUID();
const cookie = (token: string) => `__Host-sg_session=${token}`;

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
beforeEach(() => {
  stub.down = false;
  stub.calls.length = 0;
  stub.sessions.set('vigente', { userId });
  stub.sessions.set('sin-pais', { userId, countryRequired: true });
  stub.sessions.set('sin-aceptar', { userId, legalPending: true });
});

const get = (token?: string) => {
  const req = request(app.getHttpServer()).get('/prueba');
  return token ? req.set('Cookie', cookie(token)) : req;
};

describe('sesión en svc-organizations', () => {
  it('con sesión vigente pasa y sabe quién es', async () => {
    await get('vigente').expect(200, { userId });
    expect(stub.calls).toEqual([{ path: '/internal/sessions/verify', body: { sessionToken: 'vigente' } }]);
  });

  it('sin cookie, o con una que no vale, responde 401', async () => {
    await get().expect(401);
    await get('cerrada').expect(401);
    await get('x'.repeat(65)).expect(401);
  });

  it('con textos sin aceptar recibe 403 LEGAL_ACCEPTANCE_REQUIRED (spec 003, FR-041)', async () => {
    const res = await get('sin-aceptar').expect(403);
    expect(res.body).toMatchObject({ code: 'LEGAL_ACCEPTANCE_REQUIRED' });
  });

  it('una cuenta sin país recibe 403 COUNTRY_REQUIRED', async () => {
    const res = await get('sin-pais').expect(403);
    expect(res.body).toMatchObject({ code: 'COUNTRY_REQUIRED' });
  });

  it('si identidad no responde, 503', async () => {
    stub.down = true;
    const res = await get('vigente').expect(503);
    expect(res.body).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });

  it('una operación que cambia datos sin Origin permitido responde 403 y ni consulta la sesión', async () => {
    const post = () => request(app.getHttpServer()).post('/prueba').set('Cookie', cookie('vigente'));
    await post().expect(403);
    await post().set('Origin', 'https://otro.example').expect(403);
    expect(stub.calls).toHaveLength(0);
    await post().set('Origin', 'https://localhost').expect(201);
  });

  it('el cliente pide a identidad solo los datos indicados', async () => {
    const other = randomUUID();
    stub.users.set(other, { userId: other, name: 'Persona de Prueba', email: 'persona@ejemplo.com' });
    const users = await app.get(IdentityClient).displayUsers({ purpose: 'TEAM', fields: ['name'], userIds: [other] });
    expect(users).toEqual([{ userId: other, name: 'Persona de Prueba' }]);
  });
});
