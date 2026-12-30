// R2 T138 y T139: cuentas anteriores sin país. Entran, deben completarlo antes de lo privado y, al hacerlo, queda
// la constancia del aviso vigente (FR-007, FR-044, FR-045, SC-007, SC-016).
import { consentsSchema, meSchema, problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import {
  accountPayload,
  createAccount,
  currentLegalIds,
  getMe,
  login,
  logout,
  ORIGIN,
  register,
  sessionCookieFrom,
  startApp,
  type TestApp,
} from './app.js';

const problem = (res: { text: string }) => problemSchema.parse(JSON.parse(res.text));

describe('R2: cuentas sin país', () => {
  let t: TestApp;
  let prisma: PrismaService;

  beforeAll(async () => {
    t = await startApp();
    prisma = t.app.get(PrismaService);
  });

  afterAll(async () => {
    await t.close();
  });

  /** Una cuenta como las de R1: sin país y con la sesión abierta. */
  async function oldAccount() {
    const account = await createAccount(t);
    await prisma.user.update({ where: { id: account.userId }, data: { countryCode: null } });
    const cookie = sessionCookieFrom(await login(t, { email: account.email, password: account.password }).expect(200));
    return { ...account, cookie };
  }
  const putLocation = (cookie: string, body: object) =>
    t.http().put('/me/location').set('Origin', ORIGIN).set('Cookie', cookie).send(body);
  const consents = async (cookie: string) =>
    consentsSchema.parse((await t.http().get('/me/consents').set('Cookie', cookie).expect(200)).body);

  it('entra, ve sus datos y sus consentimientos, y GET /me avisa que falta el país', async () => {
    const a = await oldAccount();
    const res = await getMe(t, a.cookie).expect(200);
    expect(meSchema.parse(res.body)).toMatchObject({ location: null, countryRequired: true });
    expect(await consents(a.cookie)).toHaveLength(3);
  });

  it.each([
    ['patch', '/me', { fullName: 'Otro Nombre', version: 1 }],
    ['put', '/me/email', { newEmail: 'nuevo@ejemplo.com', currentPassword: 'caballo correcto batería grapa' }],
    ['put', '/me/password', { currentPassword: 'caballo correcto batería grapa', newPassword: 'otra frase muy larga' }],
  ] as const)('%s %s responde 403 COUNTRY_REQUIRED', async (method, url, body) => {
    const a = await oldAccount();
    const res = await t.http()[method](url).set('Origin', ORIGIN).set('Cookie', a.cookie).send(body).expect(403);
    expect(problem(res).code).toBe('COUNTRY_REQUIRED');
  });

  it('puede cerrar sesión sin elegir país', async () => {
    const a = await oldAccount();
    await logout(t, a.cookie).expect(204);
  });

  it('al completar el país conserva datos y sesión y suma un consentimiento INFORMADO del aviso vigente', async () => {
    const a = await oldAccount();
    const before = await consents(a.cookie);
    const { version, email } = meSchema.parse((await getMe(t, a.cookie).expect(200)).body);
    const { privacyDocumentId } = await currentLegalIds(t);

    const missing = await putLocation(a.cookie, { location: { country: 'EC' }, version }).expect(400);
    expect(problem(missing).code).toBe('PRIVACY_NOTICE_REQUIRED');

    const res = await putLocation(a.cookie, { location: { country: 'EC' }, version, privacyDocumentId }).expect(200);
    expect(res.body).toMatchObject({ email, countryRequired: false, location: { country: 'EC' } });
    const after = await consents(a.cookie);
    expect(after).toHaveLength(before.length + 1);
    expect(after[0]).toMatchObject({ type: 'PRIVACY', action: 'INFORMED', documentVersion: '0.5' });
    expect(after.slice(1)).toEqual(before);
  });

  it('el aviso 0.1 ya no sirve ni para registrarse ni para completar el país', async () => {
    const previous = await prisma.legalDocument.findFirstOrThrow({ where: { type: 'PRIVACIDAD', version: '0.1' } });
    const legal = await currentLegalIds(t);
    expect(legal.privacyDocumentId).not.toBe(previous.id);
    const res = await register(t, accountPayload(legal, { privacyDocumentId: previous.id })).expect(409);
    expect(problem(res).code).toBe('LEGAL_DOCUMENT_NOT_CURRENT');

    const a = await oldAccount();
    const put = await putLocation(a.cookie, { location: { country: 'EC' }, version: 1, privacyDocumentId: previous.id }).expect(409);
    expect(problem(put).code).toBe('LEGAL_DOCUMENT_NOT_CURRENT');
    expect((await getMe(t, a.cookie).expect(200)).body).toMatchObject({ location: null });
  });
});
