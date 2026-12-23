// T036: SC-003. De 50 registros simultáneos con el mismo correo, desde orígenes distintos, se crea
// exactamente una cuenta. Lo garantiza la restricción única de PostgreSQL (principio IV), no el servicio.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Fingerprinter } from '../src/infrastructure/crypto/personal-data-cipher.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import {
  accountPayload,
  currentLegalIds,
  type LegalIds,
  randomIp,
  register,
  startApp,
  type TestApp,
  uniqueEmail,
} from './app.js';

describe('registros simultáneos', () => {
  let t: TestApp;
  let legal: LegalIds;
  let prisma: PrismaService;

  const countByEmail = (email: string) =>
    prisma.user.count({ where: { emailIndex: new Uint8Array(t.app.get(Fingerprinter).email(email)) } });

  beforeAll(async () => {
    t = await startApp();
    prisma = t.app.get(PrismaService);
    legal = await currentLegalIds(t);
  });

  afterAll(async () => {
    await t.close();
  });

  it('50 registros a la vez con el mismo correo (con variantes de mayúsculas y espacios) crean una sola cuenta', async () => {
    const email = uniqueEmail('carrera');
    const variants = [email, email.toUpperCase(), ` ${email} `, `\t${email}`];
    const responses = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        register(t, accountPayload(legal, { email: variants[i % variants.length] }), randomIp()),
      ),
    );
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(49);
    expect(await countByEmail(email)).toBe(1);

    // Ninguna transacción perdedora dejó filas a medias: una sola credencial y una sola sesión.
    const user = await prisma.user.findFirstOrThrow({
      where: { emailIndex: new Uint8Array(t.app.get(Fingerprinter).email(email)) },
      include: { credential: true, sessions: true, roles: true, consents: true },
    });
    expect(user.credential).not.toBeNull();
    expect(user.sessions).toHaveLength(1);
    expect(user.roles).toHaveLength(1);
    expect(user.consents).toHaveLength(3);
  });

  it('pulsar "Crear cuenta" dos veces seguidas no crea cuentas repetidas', async () => {
    const body = accountPayload(legal);
    const ip = randomIp();
    const [a, b] = await Promise.all([register(t, body, ip), register(t, body, ip)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await countByEmail(body.email)).toBe(1);
  });

  it('30 registros a la vez desde un mismo origen: pasan exactamente 10 (FR-017)', async () => {
    const ip = randomIp();
    const responses = await Promise.all(Array.from({ length: 30 }, () => register(t, accountPayload(legal), ip)));
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(20);
  });
});
