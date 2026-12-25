// Un negocio con su equipo para las pruebas. Las invitaciones llegan en la fase 12: aquí se agrega directo en la base.
import { appClient, companyBody, type startCompaniesApp } from './companies-app.js';

type Context = Awaited<ReturnType<typeof startCompaniesApp>>;

export async function teamWith(ctx: Context, ...others: ('ADMINISTRADORA' | 'MIEMBRO')[]) {
  const named = (name: string) => {
    const person = ctx.person();
    const email = `${person.userId.slice(0, 8)}@ejemplo.com`;
    ctx.stub.users.set(person.userId, { userId: person.userId, name, email });
    return Object.assign(person, { email });
  };
  const admin = named('Ana Pérez');
  const companyId = ((await admin.register(companyBody())).body as { id: string }).id;
  const people = [admin, ...others.map((_, i) => named(`Persona ${i + 1}`))];
  const db = await appClient();
  for (const [i, role] of others.entries()) {
    await db.query('INSERT INTO organizacion.miembro (empresa_id, usuario_id, papel) VALUES ($1, $2, $3)', [
      companyId,
      people[i + 1]!.userId,
      role,
    ]);
  }
  const res = await db.query<{ id: string; usuario_id: string }>(
    'SELECT id, usuario_id FROM organizacion.miembro WHERE empresa_id = $1',
    [companyId],
  );
  await db.end();
  const memberId = (userId: string) => res.rows.find((r) => r.usuario_id === userId)!.id;
  return { companyId, people, ids: people.map((p) => memberId(p.userId)) };
}
