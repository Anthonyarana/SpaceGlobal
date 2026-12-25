// R2 T199: quien deja de administrar pierde sus enlaces pendientes, en el mismo cambio (FR-046, FR-032).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startCompaniesApp } from './companies-app.js';
import { invite, query } from './invitation-setup.js';
import { teamWith } from './team-setup.js';

type Team = Awaited<ReturnType<typeof teamWith>>;

describe('la creadora deja de administrar', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const status = async (id: string) =>
    (await query<{ estado: string }>('SELECT estado FROM organizacion.invitacion WHERE id = $1', [id]))[0]!.estado;

  const cases = [
    {
      name: 'la retiran',
      cause: 'ACCESO_RETIRADO',
      act: ({ companyId, people, ids }: Team) => people[0]!.removeMember(companyId, ids[1]!),
    },
    { name: 'sale', cause: 'MIEMBRO_SALIO', act: ({ companyId, people }: Team) => people[1]!.leave(companyId) },
    {
      name: 'la pasan a miembro',
      cause: 'PAPEL_CAMBIADO',
      act: ({ companyId, people, ids }: Team) =>
        people[0]!.changeRole(companyId, ids[1]!, { role: 'MEMBER', version: 1 }),
    },
  ];

  it.each(cases)('si $name, se cancelan las suyas y ninguna otra', async ({ cause, act }) => {
    const team = await teamWith(ctx, 'ADMINISTRADORA');
    const { companyId, people } = team;
    const [first, second] = [people[0]!, people[1]!];
    const theirs = [await invite(second, companyId), await invite(second, companyId, 'ADMINISTRATOR')];
    const kept = await invite(first, companyId);
    expect((await act(team)).status).toBeLessThan(300);

    for (const invitation of theirs) {
      expect(await status(invitation.id)).toBe('CANCELADA');
      // Ni siquiera quien la creó puede usarla para volver.
      expect((await second.preview(invitation.token)).status).toBe(404);
      expect((await second.accept(invitation.token)).status).toBe(404);
      const [log] = await query<{ motivo: string; detalle: { causa: string } }>(
        "SELECT motivo, detalle FROM organizacion.registro_actividad WHERE objeto_id = $1 AND tipo = 'INVITACION_CANCELADA'",
        [invitation.id],
      );
      expect(log).toMatchObject({ motivo: 'CREADORA_DEJO_DE_ADMINISTRAR', detalle: { causa: cause } });
    }
    expect(await status(kept.id)).toBe('PENDIENTE');
    expect([403, 404]).toContain((await second.invite(companyId, 'MEMBER')).status);
  });

  it('si el cambio se rechaza por ser la única, sus invitaciones siguen pendientes', async () => {
    const { companyId, people } = await teamWith(ctx);
    const created = await invite(people[0]!, companyId);
    const res = await people[0]!.leave(companyId);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'LAST_ADMINISTRATOR' });
    expect(await status(created.id)).toBe('PENDIENTE');
  });
});
