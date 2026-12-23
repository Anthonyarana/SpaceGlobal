// T035: los 4 criterios de aceptación de la historia 1, contra el contrato identity-api.yaml.
// También FR-005, FR-006, FR-008, FR-017 y FR-027, que forman parte del registro.
import { legalDocumentSchema, meSchema, problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { Fingerprinter } from '../src/infrastructure/crypto/personal-data-cipher.js';
import {
  accountPayload,
  currentLegalIds,
  type LegalIds,
  ORIGIN,
  randomIp,
  register,
  sessionCookieFrom,
  startApp,
  type TestApp,
  uniqueEmail,
} from './app.js';

const problem = (res: { text: string }) => problemSchema.parse(JSON.parse(res.text));

describe('Historia 1: crear una cuenta', () => {
  let t: TestApp;
  let legal: LegalIds;
  let prisma: PrismaService;

  const accountsWith = (email: string) =>
    prisma.user.count({ where: { emailIndex: new Uint8Array(t.app.get(Fingerprinter).email(email)) } });

  beforeAll(async () => {
    t = await startApp();
    prisma = t.app.get(PrismaService);
    legal = await currentLegalIds(t);
  });

  afterAll(async () => {
    await t.close();
  });

  describe('GET /legal-documents (FR-005, FR-006)', () => {
    it('devuelve los textos vigentes de términos, privacidad y mayoría de edad, marcados como borrador', async () => {
      const res = await t.http().get('/legal-documents').expect(200);
      const docs = (res.body as unknown[]).map((d) => legalDocumentSchema.parse(d));
      expect(docs.map((d) => d.type).sort()).toEqual(['ADULTHOOD', 'PRIVACY', 'TERMS']);
      for (const doc of docs) {
        expect(doc.isDraft).toBe(true);
        expect(doc.locale).toBe('es');
        expect(doc.content.length).toBeGreaterThan(200);
      }
    });
  });

  describe('Escenario 1: datos completos, mayoría de edad y términos aceptados', () => {
    it('crea la cuenta, abre sesión y "Mi cuenta" muestra sus datos', async () => {
      const body = accountPayload(legal);
      const res = await register(t, body).expect(201);

      const me = meSchema.parse(res.body);
      expect(me).toMatchObject({
        fullName: 'Ana Pérez',
        email: body.email,
        emailConfirmed: false, // FR-008: "correo sin confirmar"
        phone: '+593991234567',
        locale: 'es-EC',
        timeZone: 'America/Guayaquil',
        roles: ['CLIENTE'], // FR-008: solo el rol de cliente
        version: 1,
      });

      // Inicia sesión automáticamente con la cookie de research.md §5.
      const setCookie = String(res.headers['set-cookie']);
      expect(setCookie).toMatch(/^__Host-sg_session=[A-Za-z0-9_-]{43}; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax/);
      expect(res.headers['cache-control']).toBe('no-store');

      const again = await t.http().get('/me').set('Cookie', sessionCookieFrom(res)).expect(200);
      expect(meSchema.parse(again.body)).toEqual(me);
    });

    it('registra qué versión de cada texto se aceptó o se mostró, y la actividad (FR-006, FR-026, FR-027)', async () => {
      const res = await register(t, accountPayload(legal)).expect(201);
      const { id } = meSchema.parse(res.body);

      const consents = await prisma.consent.findMany({ where: { userId: id }, include: { document: true } });
      expect(consents.map((c) => [c.document.type, c.action]).sort()).toEqual([
        ['MAYORIA_EDAD', 'ACEPTADO'],
        ['PRIVACIDAD', 'INFORMADO'],
        ['TERMINOS', 'ACEPTADO'],
      ]);
      expect(consents.find((c) => c.document.type === 'TERMINOS')?.documentId).toBe(legal.termsDocumentId);
      expect(consents.find((c) => c.document.type === 'PRIVACIDAD')?.documentId).toBe(legal.privacyDocumentId);

      const activity = await prisma.activityLog.findMany({ where: { userId: id }, orderBy: { occurredAt: 'asc' } });
      expect(activity.map((a) => a.action)).toEqual(expect.arrayContaining(['CUENTA_CREADA', 'ACCESO_CORRECTO']));
      expect(activity.every((a) => a.actorId === id)).toBe(true);

      const roles = await prisma.userRole.findMany({ where: { userId: id }, include: { role: true } });
      expect(roles).toHaveLength(1);
      expect(roles[0]).toMatchObject({ assignedBy: id, organizationId: null, countryCode: null, regionCode: null });
      expect(roles[0]?.role.code).toBe('CLIENTE');
    });

    it('el teléfono es opcional (FR-001)', async () => {
      const res = await register(t, accountPayload(legal, { phone: undefined })).expect(201);
      expect(meSchema.parse(res.body).phone).toBeNull();
    });

    it('acepta la contraseña exactamente como se escribió: espacios, tildes y emojis', async () => {
      await register(t, accountPayload(legal, { password: '  ñandú 🏖️ en la playa  ' })).expect(201);
    });
  });

  describe('Escenario 2: correo ya registrado', () => {
    it('rechaza " ANA@ejemplo.com " si existe "ana@ejemplo.com" y sugiere iniciar sesión (FR-002)', async () => {
      const email = uniqueEmail('ana');
      await register(t, accountPayload(legal, { email })).expect(201);

      const res = await register(t, accountPayload(legal, { email: `  ${email.toUpperCase()}  ` })).expect(409);
      expect(problem(res)).toMatchObject({ status: 409, code: 'EMAIL_ALREADY_REGISTERED' });
      expect(res.text).not.toContain(email);
      expect(await accountsWith(email)).toBe(1);
    });
  });

  describe('Escenario 3: contraseña corta o muy común (FR-003, FR-004)', () => {
    it.each([
      ['de 11 caracteres', 'abcdefghijk', 'PASSWORD_TOO_SHORT'],
      ['de 129 caracteres', 'a'.repeat(129), 'PASSWORD_TOO_LONG'],
      ['de uso muy común', 'qwerty123456', 'PASSWORD_TOO_COMMON'],
      ['común aunque cambie mayúsculas', 'QWERTY123456', 'PASSWORD_TOO_COMMON'],
      ['con el nombre de la plataforma', 'MiClave-SpaceGlobal-2026', 'PASSWORD_CONTAINS_PLATFORM_NAME'],
      ['con el nombre de la plataforma disfrazado', 'mi sp4c3 gl0b4l segura', 'PASSWORD_CONTAINS_PLATFORM_NAME'],
    ])('rechaza una contraseña %s y explica el motivo junto al campo', async (_label, password, code) => {
      const body = accountPayload(legal, { password });
      const res = await register(t, body).expect(400);
      const p = problem(res);
      expect(p.code).toBe('VALIDATION_FAILED');
      expect(p.errors).toEqual([{ field: 'password', code }]);
      expect(res.text).not.toContain(password);
      expect(await accountsWith(body.email)).toBe(0);
    });

    it('cuenta caracteres, no bytes: 12 emojis bastan', async () => {
      await register(t, accountPayload(legal, { password: '🌋🌊🏔️🌵🦙🌺🐢🌴🌞🌙⭐🌈'.slice(0) })).expect(201);
    });
  });

  describe('Escenario 4: sin aceptar los términos o sin declarar la mayoría de edad (FR-005)', () => {
    it.each([
      ['no declara ser mayor de edad', { isAdult: false }, 'isAdult'],
      ['omite la declaración', { isAdult: undefined }, 'isAdult'],
      ['no acepta los términos', { termsDocumentId: undefined }, 'termsDocumentId'],
      ['no recibió el aviso de privacidad', { privacyDocumentId: undefined }, 'privacyDocumentId'],
    ])('no crea la cuenta si %s', async (_label, overrides, field) => {
      const body = accountPayload(legal, overrides);
      const res = await register(t, body).expect(400);
      expect(problem(res).errors?.map((e) => e.field)).toContain(field);
      expect(await accountsWith(body.email)).toBe(0);
    });

    it('rechaza un texto legal que no es el vigente (409)', async () => {
      const body = accountPayload(legal, { termsDocumentId: legal.privacyDocumentId });
      const res = await register(t, body).expect(409);
      expect(problem(res).code).toBe('LEGAL_DOCUMENT_NOT_CURRENT');
      expect(await accountsWith(body.email)).toBe(0);
    });

    it('rige la versión 0.2 de los términos; la 0.1 se conserva, pero ya no se puede aceptar (409)', async () => {
      const res = await t.http().get('/legal-documents').expect(200);
      const terms = (res.body as unknown[]).map((d) => legalDocumentSchema.parse(d)).find((d) => d.type === 'TERMS');
      expect(terms?.version).toBe('0.2');
      expect(terms?.content).toContain('horarios ociosos');

      const previous = await prisma.legalDocument.findFirstOrThrow({ where: { type: 'TERMINOS', version: '0.1' } });
      const body = accountPayload(legal, { termsDocumentId: previous.id });
      const rejected = await register(t, body).expect(409);
      expect(problem(rejected).code).toBe('LEGAL_DOCUMENT_NOT_CURRENT');
      expect(await accountsWith(body.email)).toBe(0);
    });
  });

  describe('Reglas del registro', () => {
    it('nadie puede elegir su rol ni marcar el correo como confirmado (FR-008)', async () => {
      for (const extra of [{ roles: ['ADMIN'] }, { emailConfirmed: true }, { status: 'ACTIVO' }]) {
        const res = await register(t, accountPayload(legal, extra)).expect(400);
        expect(problem(res).errors).toEqual(expect.arrayContaining([{ field: '$', code: 'unrecognized_keys' }]));
      }
    });

    it('valida correo, nombre, teléfono, idioma y zona horaria', async () => {
      const res = await register(
        t,
        accountPayload(legal, { email: 'sin-arroba', fullName: 'A', phone: '0991234567', locale: 'no válido', timeZone: 'Marte/Olimpo' }),
      ).expect(400);
      expect(problem(res).errors?.map((e) => e.field).sort()).toEqual(['email', 'fullName', 'locale', 'phone', 'timeZone']);
    });

    it('acepta idioma y zona horaria válidos distintos de los iniciales', async () => {
      const res = await register(t, accountPayload(legal, { locale: 'en-US', timeZone: 'America/New_York' })).expect(201);
      expect(meSchema.parse(res.body)).toMatchObject({ locale: 'en-US', timeZone: 'America/New_York' });
    });

    it('exige un Origin permitido (research.md §5)', async () => {
      await t.http().post('/accounts').send(accountPayload(legal)).expect(403);
      await t.http().post('/accounts').set('Origin', 'https://evil.example').send(accountPayload(legal)).expect(403);
    });

    it('limita a 10 registros por hora desde un mismo origen e informa cuánto esperar (FR-017)', async () => {
      const ip = randomIp();
      for (let i = 0; i < 10; i += 1) await register(t, accountPayload(legal), ip).expect(201);
      const res = await register(t, accountPayload(legal), ip).expect(429);
      expect(problem(res).code).toBe('TOO_MANY_REQUESTS');
      const retryAfter = Number(res.headers['retry-after']);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(3600);
      // Otro origen no se ve afectado.
      await register(t, accountPayload(legal), randomIp()).expect(201);
    });

    it('un correo repetido cuenta para el límite; un dato inválido no', async () => {
      const ip = randomIp();
      const taken = uniqueEmail();
      await register(t, accountPayload(legal, { email: taken }), ip).expect(201);
      for (let i = 0; i < 5; i += 1) await register(t, accountPayload(legal, { password: 'corta' }), ip).expect(400);
      for (let i = 0; i < 9; i += 1) await register(t, accountPayload(legal, { email: taken }), ip).expect(409);
      await register(t, accountPayload(legal), ip).expect(429);
    });

    it('GET /me sin sesión responde 401 (FR-014)', async () => {
      const res = await t.http().get('/me').expect(401);
      expect(problem(res).code).toBe('UNAUTHENTICATED');
    });

    it('GET /me solo muestra los datos de quien tiene la sesión (FR-023)', async () => {
      const a = await register(t, accountPayload(legal, { fullName: 'Ana Pérez' })).expect(201);
      const b = await register(t, accountPayload(legal, { fullName: 'Bruno Díaz' })).expect(201);
      const meA = await t.http().get('/me').set('Cookie', sessionCookieFrom(a)).expect(200);
      const meB = await t.http().get('/me').set('Cookie', sessionCookieFrom(b)).expect(200);
      expect(meA.body).toMatchObject({ fullName: 'Ana Pérez' });
      expect(meB.body).toMatchObject({ fullName: 'Bruno Díaz' });
    });

    it('usa la cabecera X-Forwarded-For del gateway como dirección de la sesión', async () => {
      const res = await register(t, accountPayload(legal), '192.0.2.77').expect(201);
      const { id } = meSchema.parse(res.body);
      const session = await prisma.session.findFirstOrThrow({ where: { userId: id } });
      expect(session.ip).toBe('192.0.2.77');
      expect(ORIGIN).toBe('https://localhost');
    });
  });
});
