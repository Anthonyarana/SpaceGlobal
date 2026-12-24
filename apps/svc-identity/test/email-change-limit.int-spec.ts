// FR-031: como máximo 5 intentos de cambio de correo por hora y por cuenta, con cualquier resultado (cambiado, correo
// ya registrado o contraseña actual equivocada). Así PUT /me/email no sirve para sondear sin límite qué correos
// existen (409). Al superarlo: 429 con Retry-After. Reloj controlado para probar la ventana.
import { meSchema, problemSchema } from '@spaceglobal/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FixedClock } from '../src/infrastructure/clock.js';
import { createAccount, getMe, login, ORIGIN, sessionCookieFrom, startApp, type TestApp, uniqueEmail } from './app.js';

// 10:20: faltan 40 minutos para la siguiente ventana fija de una hora (11:00).
const START = new Date('2027-04-05T10:20:00.000Z');
const problem = (res: { text: string }) => problemSchema.parse(JSON.parse(res.text));

describe('FR-031: límite de intentos de cambio de correo por cuenta', () => {
  const clock = new FixedClock(START);
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp({}, { clock });
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(() => clock.set(START));

  async function signedIn() {
    const account = await createAccount(t);
    const cookie = sessionCookieFrom(await login(t, { email: account.email, password: account.password }).expect(200));
    return { ...account, cookie };
  }
  const putEmail = (cookie: string, newEmail: string, currentPassword: string) =>
    t.http().put('/me/email').set('Origin', ORIGIN).set('Cookie', cookie).send({ newEmail, currentPassword });

  it('cuenta los 5 intentos con cualquier resultado; el sexto responde 429 con el tiempo de espera', async () => {
    const a = await signedIn();
    const taken = await createAccount(t);

    await putEmail(a.cookie, taken.email, a.password).expect(409); // correo de otra cuenta
    await putEmail(a.cookie, uniqueEmail('sondeo'), 'no es la mía').expect(401); // contraseña equivocada
    await putEmail(a.cookie, uniqueEmail('nuevo'), a.password).expect(200); // cambiado
    await putEmail(a.cookie, taken.email, a.password).expect(409);
    await putEmail(a.cookie, uniqueEmail('nuevo'), a.password).expect(200);

    const limited = await putEmail(a.cookie, uniqueEmail('nuevo'), a.password).expect(429);
    expect(problem(limited).code).toBe('EMAIL_CHANGE_LIMIT_REACHED');
    expect(limited.headers['retry-after']).toBe(String(40 * 60));
    // Con el límite alcanzado no se revela nada: un correo ya registrado también responde 429, no 409.
    await putEmail(a.cookie, taken.email, a.password).expect(429);
  });

  it('el límite es de cada cuenta: otra cuenta, aunque esté en la misma conexión, puede seguir', async () => {
    const a = await signedIn();
    const b = await signedIn();
    for (let i = 0; i < 5; i += 1) await putEmail(a.cookie, uniqueEmail('a'), a.password).expect(200);
    await putEmail(a.cookie, uniqueEmail('a'), a.password).expect(429);
    await putEmail(b.cookie, uniqueEmail('b'), b.password).expect(200);
  });

  it('el límite no depende de la sesión: entrar de nuevo o desde otro dispositivo no lo reinicia', async () => {
    const a = await signedIn();
    for (let i = 0; i < 5; i += 1) await putEmail(a.cookie, uniqueEmail('a'), 'equivocada').expect(401);
    // Los 5 fallos bloquearon además la cuenta; se espera a que termine el bloqueo, dentro de la misma hora.
    clock.advance(15 * 60 * 1000);
    const another = sessionCookieFrom(
      await login(t, { email: (meSchema.parse((await getMe(t, a.cookie)).body)).email, password: a.password }).expect(200),
    );
    await putEmail(another, uniqueEmail('a'), a.password).expect(429);
  });

  it('en la ventana siguiente se puede volver a intentar', async () => {
    const a = await signedIn();
    for (let i = 0; i < 5; i += 1) await putEmail(a.cookie, uniqueEmail('a'), a.password).expect(200);
    await putEmail(a.cookie, uniqueEmail('a'), a.password).expect(429);
    clock.advance(40 * 60 * 1000);
    await putEmail(a.cookie, uniqueEmail('a'), a.password).expect(200);
  });

  it('con 20 intentos simultáneos de la misma cuenta, solo 5 se procesan', async () => {
    const a = await signedIn();
    const taken = await createAccount(t);
    const responses = await Promise.all(Array.from({ length: 20 }, () => putEmail(a.cookie, taken.email, a.password)));
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 409)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(15);
  });

  it('los datos no válidos no cuentan (400 antes del límite)', async () => {
    const a = await signedIn();
    for (let i = 0; i < 8; i += 1) await putEmail(a.cookie, 'sin-arroba', a.password).expect(400);
    await putEmail(a.cookie, uniqueEmail('nuevo'), a.password).expect(200);
  });
});
