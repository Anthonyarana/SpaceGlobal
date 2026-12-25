// R2 T200: invitar o aceptar a la vez que la creadora deja de administrar (FR-046, SC-017).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startCompaniesApp } from './companies-app.js';
import { invite, namedPerson, query } from './invitation-setup.js';
import { teamWith } from './team-setup.js';

describe('a la vez que la creadora deja de administrar', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('en 20 repeticiones no queda ningún enlace vigente de quien ya no administra', async () => {
    for (let round = 0; round < 20; round += 1) {
      const { companyId, people, ids } = await teamWith(ctx, 'ADMINISTRADORA');
      const [first, second] = [people[0]!, people[1]!];
      const pending = await invite(second, companyId);
      const guest = namedPerson(ctx);
      const changes = [
        () => first.removeMember(companyId, ids[1]!),
        () => first.changeRole(companyId, ids[1]!, { role: 'MEMBER', version: 1 }),
        () => second.leave(companyId),
      ];
      const [created, changed, accepted] = await Promise.all([
        second.invite(companyId, 'MEMBER'),
        changes[round % changes.length]!(),
        guest.accept(pending.token),
      ]);
      expect(changed.status, `ronda ${round}`).toBeLessThan(300);
      expect([201, 403, 404], `ronda ${round}`).toContain(created.status);
      expect([200, 404], `ronda ${round}`).toContain(accepted.status);
      const left = await query(
        "SELECT 1 FROM organizacion.invitacion WHERE empresa_id = $1 AND creada_por = $2 AND estado = 'PENDIENTE'",
        [companyId, second.userId],
      );
      expect(left, `ronda ${round}`).toHaveLength(0);
      // La aceptación contó solo si llegó antes del cambio.
      const members = await query('SELECT 1 FROM organizacion.miembro WHERE empresa_id = $1 AND usuario_id = $2', [
        companyId,
        guest.userId,
      ]);
      expect(members, `ronda ${round}`).toHaveLength(accepted.status === 200 ? 1 : 0);
    }
  });
});
