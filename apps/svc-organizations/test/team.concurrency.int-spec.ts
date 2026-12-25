// R2 T191: dos administradoras que se retiran, salen o se cambian el papel a la vez nunca dejan el negocio sin
// ninguna (FR-021, SC-015).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appClient, startCompaniesApp } from './companies-app.js';
import { teamWith } from './team-setup.js';

describe('siempre queda quien administre', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('en 20 repeticiones con las dos únicas administradoras actuando a la vez', async () => {
    for (let round = 0; round < 20; round += 1) {
      const { companyId, people, ids } = await teamWith(ctx, 'ADMINISTRADORA');
      const [a, b] = [people[0]!, people[1]!];
      const demote = { role: 'MEMBER', version: 1 };
      const pairs = [
        () => [a.removeMember(companyId, ids[1]!), b.removeMember(companyId, ids[0]!)],
        () => [a.leave(companyId), b.leave(companyId)],
        () => [a.changeRole(companyId, ids[1]!, demote), b.changeRole(companyId, ids[0]!, demote)],
        () => [a.leave(companyId), b.changeRole(companyId, ids[0]!, demote)],
      ];
      const statuses = (await Promise.all(pairs[round % pairs.length]!())).map((r) => r.status);
      const done = statuses.filter((s) => s < 300).length;
      // En la última pareja las dos pueden lograrlo: si primero la pasan a miembro, después sí puede salir.
      const possible = round % pairs.length === 3 ? [1, 2] : [1];
      expect(possible, `ronda ${round}: ${statuses.join()}`).toContain(done);
      const db = await appClient();
      const left = await db.query(
        "SELECT 1 FROM organizacion.miembro WHERE empresa_id = $1 AND papel = 'ADMINISTRADORA' AND hasta IS NULL",
        [companyId],
      );
      await db.end();
      expect(left.rowCount, `ronda ${round}`).toBeGreaterThanOrEqual(1);
    }
  });
});
