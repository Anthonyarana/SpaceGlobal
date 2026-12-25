// Ayudas de las pruebas de invitaciones. Todos los datos son inventados.
import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { appClient, type startCompaniesApp } from './companies-app.js';

type Context = Awaited<ReturnType<typeof startCompaniesApp>>;
type Person = ReturnType<Context['person']>;

export function namedPerson(ctx: Context, name = 'Invitada Inventada') {
  const person = ctx.person();
  ctx.stub.users.set(person.userId, { userId: person.userId, name, email: `${randomUUID()}@ejemplo.com` });
  return person;
}

export const tokenOf = (link: string) => link.split('#t=')[1]!;

export async function invite(admin: Person, companyId: string, role: 'MEMBER' | 'ADMINISTRATOR' = 'MEMBER') {
  const res = await admin.invite(companyId, role);
  expect(res.status, res.text).toBe(201);
  const body = res.body as { id: string; link: string; role: string; expiresAt: string };
  return { ...body, token: tokenOf(body.link), cacheControl: String(res.headers['cache-control']) };
}

export async function query<T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) {
  const db = await appClient();
  try {
    return (await db.query<T>(sql, values)).rows;
  } finally {
    await db.end();
  }
}
