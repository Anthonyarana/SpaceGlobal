// R2 T137: registro con ubicación y corrección con control de versión (FR-001 a FR-008; historia 1).
import { meSchema, problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  accountPayload,
  createAccount,
  currentLegalIds,
  getMe,
  login,
  ORIGIN,
  register,
  sessionCookieFrom,
  startApp,
  type TestApp,
} from './app.js';

describe('R2: ubicación de la persona', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp();
  });

  afterAll(async () => {
    await t.close();
  });

  const signedIn = async () => {
    const account = await createAccount(t);
    return sessionCookieFrom(await login(t, { email: account.email, password: account.password }).expect(200));
  };
  const putLocation = (cookie: string, body: object) =>
    t.http().put('/me/location').set('Origin', ORIGIN).set('Cookie', cookie).send(body);
  const me = async (cookie: string) => meSchema.parse((await getMe(t, cookie).expect(200)).body);

  it.each([
    [{ country: 'EC' }, { country: 'EC', division: null, city: null }],
    [{ country: 'EC', division: '17', city: '1701' }, { country: 'EC', division: '17', city: '1701' }],
  ])('crea la cuenta con %j', async (location, saved) => {
    const res = await register(t, accountPayload(await currentLegalIds(t), { location })).expect(201);
    expect(meSchema.parse(res.body)).toMatchObject({ location: saved, countryRequired: false });
  });

  it.each([
    ['sin ubicación', undefined, 'VALIDATION_FAILED', 'location'],
    ['sin país', {}, 'VALIDATION_FAILED', 'location.country'],
    ['país no habilitado', { country: 'PE' }, 'LOCATION_INVALID', 'location.country'],
    ['provincia inexistente', { country: 'EC', division: '99' }, 'LOCATION_INVALID', 'location.division'],
    ['ciudad de otra provincia', { country: 'EC', division: '17', city: '0901' }, 'LOCATION_INVALID', 'location.city'],
    ['ciudad sin provincia', { country: 'EC', city: '1701' }, 'VALIDATION_FAILED', 'location.city'],
  ])('rechaza el registro %s', async (_, location, code, field) => {
    const res = await register(t, accountPayload(await currentLegalIds(t), { location })).expect(400);
    const problem = problemSchema.parse(JSON.parse(res.text));
    expect(problem.code).toBe(code);
    expect(problem.errors?.map((e) => e.field)).toContain(field);
  });

  it('corrige la ubicación, sube la versión y no sobrescribe cambios ajenos', async () => {
    const cookie = await signedIn();
    const { version } = await me(cookie);
    const location = { country: 'EC', division: '16', city: '1601' };
    const res = await putLocation(cookie, { location, version }).expect(200);
    expect(res.body).toMatchObject({ location, version: version + 1 });
    const conflict = await putLocation(cookie, { location: { country: 'EC' }, version }).expect(409);
    expect(problemSchema.parse(JSON.parse(conflict.text)).code).toBe('VERSION_CONFLICT');
    expect((await me(cookie)).location).toEqual(location);
  });

  it('corregir exige sesión, Origin permitido y valores del catálogo', async () => {
    const cookie = await signedIn();
    await t.http().put('/me/location').set('Origin', ORIGIN).send({ location: { country: 'EC' }, version: 1 }).expect(401);
    await t.http().put('/me/location').set('Cookie', cookie).send({ location: { country: 'EC' }, version: 1 }).expect(403);
    await putLocation(cookie, { location: { country: 'EC', division: '99' }, version: 1 }).expect(400);
  });
});
