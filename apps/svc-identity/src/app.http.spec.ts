// Pruebas HTTP de la base común (T024, T026, T029) con la base de datos simulada.
// Las mismas rutas se prueban contra PostgreSQL real en test/foundation.int-spec.ts.
import 'reflect-metadata';
import { Body, Controller, type INestApplication, Module, Post, UsePipes } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { problemSchema } from '@spaceglobal/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppModule } from './app.module.js';
import { PasswordHasher } from './infrastructure/crypto/password-hasher.js';
import { ZodValidationPipe } from './infrastructure/http/zod-validation.pipe.js';
import { PrismaService } from './infrastructure/persistence/prisma.service.js';
import { testConfig } from './test-support/test-config.js';

const echoSchema = z.strictObject({ email: z.email(), age: z.int().min(18) });

@Controller('echo')
class EchoController {
  @Post()
  @UsePipes(new ZodValidationPipe(echoSchema))
  echo(@Body() body: z.infer<typeof echoSchema>) {
    return { ok: body.age };
  }
}
@Module({ controllers: [EchoController] })
class EchoModule {}

describe('svc-identity HTTP (base común)', () => {
  let app: INestApplication;
  let server: Parameters<typeof request>[0];
  const isHealthy = vi.fn<() => Promise<boolean>>();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(testConfig()), EchoModule] })
      .overrideProvider(PrismaService)
      .useValue({ isHealthy, $connect: vi.fn(), $disconnect: vi.fn() })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    server = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    await app.close();
  });

  it('al arrancar, el servicio ya tiene calculado el hash ficticio de PasswordHasher (FR-010)', () => {
    expect(app.get(PasswordHasher).isPrepared).toBe(true);
  });

  describe('GET /health (T029)', () => {
    it('responde 200 {status:"ok"} cuando la base responde', async () => {
      isHealthy.mockResolvedValueOnce(true);
      const res = await request(server).get('/health').expect(200);
      expect(res.body).toEqual({ status: 'ok' });
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('responde 503 {status:"error"} cuando la base no responde', async () => {
      isHealthy.mockResolvedValueOnce(false);
      const res = await request(server).get('/health').expect(503);
      expect(res.body).toEqual({ status: 'error' });
    });
  });

  describe('errores RFC 9457 y correlación (T024)', () => {
    it('una ruta inexistente responde application/problem+json conforme al contrato', async () => {
      const res = await request(server).get('/no-existe').expect(404);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
      const problem = problemSchema.parse(JSON.parse(res.text));
      expect(problem).toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect(res.headers['x-correlation-id']).toBe(problem.correlationId);
    });

    it('reutiliza un X-Correlation-Id válido y reemplaza uno inválido', async () => {
      const id = '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e';
      const ok = await request(server).get('/health').set('X-Correlation-Id', id);
      expect(ok.headers['x-correlation-id']).toBe(id);
      const bad = await request(server).get('/health').set('X-Correlation-Id', '<script>');
      expect(bad.headers['x-correlation-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('la validación Zod informa campo y código, nunca el valor recibido', async () => {
      const res = await request(server)
        .post('/echo')
        .set('Origin', 'https://localhost')
        .send({ email: 'ana@@ejemplo', age: 12, extra: 'x' })
        .expect(400);
      const problem = problemSchema.parse(JSON.parse(res.text));
      expect(problem.code).toBe('VALIDATION_FAILED');
      expect(problem.errors?.map((e) => e.field).sort()).toEqual(['$', 'age', 'email']);
      expect(res.text).not.toContain('ana@@ejemplo');
    });

    it('acepta datos válidos', async () => {
      await request(server)
        .post('/echo')
        .set('Origin', 'https://localhost')
        .send({ email: 'ana@ejemplo.com', age: 30 })
        .expect(201, { ok: 30 });
    });

    it('un JSON mal formado responde 400 con formato de problema', async () => {
      const res = await request(server)
        .post('/echo')
        .set('Origin', 'https://localhost')
        .set('Content-Type', 'application/json')
        .send('{"email":')
        .expect(400);
      expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    });
  });

  describe('encabezado Origin (T026)', () => {
    it('rechaza con 403 un POST de otro origen', async () => {
      const res = await request(server)
        .post('/echo')
        .set('Origin', 'https://atacante.example')
        .send({ email: 'ana@ejemplo.com', age: 30 })
        .expect(403);
      expect(JSON.parse(res.text)).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED' });
    });

    it('rechaza con 403 un POST sin Origin', async () => {
      await request(server).post('/echo').send({ email: 'ana@ejemplo.com', age: 30 }).expect(403);
    });

    it('no exige Origin en lecturas', async () => {
      isHealthy.mockResolvedValueOnce(true);
      await request(server).get('/health').set('Origin', 'https://atacante.example').expect(200);
    });
  });
});
