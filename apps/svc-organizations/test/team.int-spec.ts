// R2 T190: equipo (historia 4, escenarios 8 a 17). Todos los datos son inventados.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, companyBody, startCompaniesApp } from './companies-app.js';
import { teamWith } from './team-setup.js';

type Listed = { id: string; name: string; email?: string; role: string; isMe: boolean; version: number };

describe('equipo de un negocio', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const rows = async (companyId: string) => {
    const db = await appClient();
    const members = await db.query(
      'SELECT usuario_id, papel, hasta, motivo_fin, finalizado_por FROM organizacion.miembro WHERE empresa_id = $1 ORDER BY desde, id',
      [companyId],
    );
    const activity = await db.query<{ tipo: string }>(
      "SELECT tipo FROM organizacion.registro_actividad WHERE empresa_id = $1 AND tipo <> 'EMPRESA_REGISTRADA' ORDER BY ocurrido_en",
      [companyId],
    );
    await db.end();
    return { members: members.rows as Record<string, unknown>[], activity: activity.rows.map((r) => r.tipo) };
  };

  it('quien administra ve nombre, correo y papel; un miembro, nombre y papel; nadie ve teléfonos', async () => {
    const { companyId, people } = await teamWith(ctx, 'MIEMBRO');
    const [admin, member] = [people[0]!, people[1]!];
    const forAdmin = await admin.members(companyId);
    expect(forAdmin.status).toBe(200);
    expect(forAdmin.headers['cache-control']).toBe('no-store');
    expect((forAdmin.body as Listed[]).map((m) => [m.name, m.email, m.role, m.isMe])).toEqual([
      ['Ana Pérez', admin.email, 'ADMINISTRATOR', true],
      ['Persona 1', member.email, 'MEMBER', false],
    ]);
    const calls = ctx.stub.calls.length;
    const forMember = (await member.members(companyId)).body as Listed[];
    expect(forMember.map((m) => Object.keys(m).sort())).toEqual(
      Array(2).fill(['id', 'isMe', 'name', 'role', 'since', 'version']),
    );
    const display = ctx.stub.calls.slice(calls).find((c) => c.path === '/internal/users/display');
    expect(display?.body).toMatchObject({ purpose: 'TEAM', fields: ['name'], requesterUserId: member.userId });
    expect(JSON.stringify(forAdmin.body)).not.toContain('phone');
  });

  it('cambiar el papel rige desde la siguiente petición y queda registrado', async () => {
    const { companyId, people, ids } = await teamWith(ctx, 'MIEMBRO');
    const [admin, member] = [people[0]!, people[1]!];
    expect((await member.changeRole(companyId, ids[0]!, { role: 'MEMBER', version: 1 })).status).toBe(403);
    expect((await member.removeMember(companyId, ids[0]!)).status).toBe(403);
    const up = await admin.changeRole(companyId, ids[1]!, { role: 'ADMINISTRATOR', version: 1 });
    expect(up.status).toBe(200);
    expect(up.body).toMatchObject({ role: 'ADMINISTRATOR', version: 2, email: member.email });
    expect((await member.changeRole(companyId, ids[0]!, { role: 'MEMBER', version: 1 })).status).toBe(200);
    // Ana ya no administra, desde su siguiente petición.
    expect((await admin.removeMember(companyId, ids[1]!)).status).toBe(403);
    expect((await rows(companyId)).activity).toEqual(['PAPEL_CAMBIADO', 'PAPEL_CAMBIADO']);
  });

  it('nadie cambia su propio papel ni se retira a sí mismo', async () => {
    const { companyId, people, ids } = await teamWith(ctx, 'ADMINISTRADORA');
    expect((await people[0]!.changeRole(companyId, ids[0]!, { role: 'MEMBER', version: 1 })).status).toBe(403);
    expect((await people[0]!.removeMember(companyId, ids[0]!)).status).toBe(403);
    expect((await rows(companyId)).activity).toEqual([]);
  });

  it('con una versión vieja responde 409', async () => {
    const { companyId, people, ids } = await teamWith(ctx, 'MIEMBRO');
    const late = await people[0]!.changeRole(companyId, ids[1]!, { role: 'ADMINISTRATOR', version: 7 });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: 'VERSION_CONFLICT' });
  });

  it('la única administradora no puede salir; con otra, sí', async () => {
    const { companyId, people, ids } = await teamWith(ctx, 'MIEMBRO');
    const [admin, member] = [people[0]!, people[1]!];
    const alone = await admin.leave(companyId);
    expect(alone.status).toBe(409);
    expect(alone.body).toMatchObject({ code: 'LAST_ADMINISTRATOR' });
    expect((await admin.get(companyId)).status).toBe(200);
    await admin.changeRole(companyId, ids[1]!, { role: 'ADMINISTRATOR', version: 1 });
    expect((await admin.leave(companyId)).status).toBe(204);
    expect((await admin.get(companyId)).status).toBe(404);
    // La que queda no puede irse.
    expect((await member.leave(companyId)).status).toBe(409);
  });

  it('retirar quita el acceso en la siguiente acción, sin borrar la fila ni la cuenta', async () => {
    const { companyId, people, ids } = await teamWith(ctx, 'MIEMBRO');
    const [admin, member] = [people[0]!, people[1]!];
    expect((await admin.removeMember(companyId, ids[1]!)).status).toBe(204);
    expect((await member.get(companyId)).status).toBe(404);
    expect((await member.establishments(companyId)).status).toBe(404);
    expect((await member.list()).status).toBe(200);
    expect((await admin.removeMember(companyId, ids[1]!)).status).toBe(404);
    const { members, activity } = await rows(companyId);
    expect(members[1]).toMatchObject({ motivo_fin: 'RETIRADO', finalizado_por: admin.userId });
    expect(members[1]!['hasta']).toBeInstanceOf(Date);
    expect(activity).toEqual(['ACCESO_RETIRADO']);
  });

  it('un miembro puede salir, y queda registrado', async () => {
    const { companyId, people } = await teamWith(ctx, 'MIEMBRO');
    expect((await people[1]!.leave(companyId)).status).toBe(204);
    const { members, activity } = await rows(companyId);
    expect(members[1]).toMatchObject({ motivo_fin: 'SALIO', finalizado_por: people[1]!.userId });
    expect(activity).toEqual(['MIEMBRO_SALIO']);
  });

  it('quien pertenece a dos negocios ve solo el equipo del elegido, y un ajeno no ve nada', async () => {
    const first = await teamWith(ctx, 'MIEMBRO');
    const person = first.people[0]!;
    const second = ((await person.register(companyBody())).body as { id: string }).id;
    expect((await person.members(second)).body).toHaveLength(1);
    expect((await first.people[1]!.members(second)).status).toBe(404);
    // Un miembro de otro negocio no se puede tocar desde este.
    expect((await person.removeMember(second, first.ids[1]!)).status).toBe(404);
  });
});
