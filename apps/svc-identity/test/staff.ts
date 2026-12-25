// R2B: cuentas internas para las pruebas, escritas directo en la base (su alta por el panel llega en las fases 2 y 3).
// Datos inventados.
import type { Response } from 'supertest';
import { PasswordHasher } from '../src/infrastructure/crypto/password-hasher.js';
import { Fingerprinter, PersonalDataCipher } from '../src/infrastructure/crypto/personal-data-cipher.js';
import { toBytes } from '../src/infrastructure/persistence/bytes.js';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { login, sessionCookieFrom, type TestApp, uniqueEmail } from './app.js';

export const STAFF_PASSWORD = 'mapa lento de una tarde violeta';

export async function createStaff(t: TestApp, roles: string[]) {
  const prisma = t.app.get(PrismaService);
  const cipher = t.app.get(PersonalDataCipher);
  const email = uniqueEmail('interna');
  const user = await prisma.user.create({
    data: {
      userType: 'INTERNO',
      nameEncrypted: toBytes(cipher.encrypt('Persona Interna', 'usuario.nombre')),
      emailEncrypted: toBytes(cipher.encrypt(email, 'usuario.correo')),
      emailIndex: toBytes(t.app.get(Fingerprinter).email(email)),
      credential: { create: { passwordHash: await t.app.get(PasswordHasher).hash(STAFF_PASSWORD) } },
    },
    select: { id: true },
  });
  for (const role of roles) await giveRole(t, user.id, role);
  return { userId: user.id, email, password: STAFF_PASSWORD };
}

export async function giveRole(t: TestApp, userId: string, code: string) {
  const prisma = t.app.get(PrismaService);
  const role = await prisma.role.findUniqueOrThrow({ where: { code } });
  await prisma.userRole.create({
    data: { userId, roleId: role.id, validFrom: new Date(Date.now() - 60_000), assignedBy: userId },
  });
}

/** Quitar un rol no borra nada: pone la fecha de fin. */
export async function removeRole(t: TestApp, userId: string, code: string) {
  await t.app.get(PrismaService).userRole.updateMany({
    where: { userId, role: { code }, validUntil: null },
    data: { validUntil: new Date(Date.now() - 1000) },
  });
}

export async function signInStaff(
  t: TestApp,
  roles: string[],
): Promise<{ userId: string; email: string; password: string; cookie: string; token: string; response: Response }> {
  const account = await createStaff(t, roles);
  const res = await login(t, { email: account.email, password: account.password }).expect(200);
  const cookie = sessionCookieFrom(res);
  return { ...account, cookie, token: cookie.slice(cookie.indexOf('=') + 1), response: res };
}
