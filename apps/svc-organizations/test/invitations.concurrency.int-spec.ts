// R2 T198: un enlace solo sirve una vez aunque lleguen muchas aceptaciones juntas (FR-018, SC-011).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startCompaniesApp } from './companies-app.js';
import { invite, namedPerson, query } from './invitation-setup.js';
import { teamWith } from './team-setup.js';

describe('aceptaciones simultáneas', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('de 20 a la vez solo una tiene efecto', async () => {
    const { companyId, people } = await teamWith(ctx);
    const { token } = await invite(people[0]!, companyId);
    const guests = Array.from({ length: 20 }, () => namedPerson(ctx));
    const statuses = (await Promise.all(guests.map((g) => g.accept(token)))).map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 404)).toHaveLength(19);
    const members = await query('SELECT 1 FROM organizacion.miembro WHERE empresa_id = $1 AND hasta IS NULL', [
      companyId,
    ]);
    expect(members).toHaveLength(2);
  });
});
