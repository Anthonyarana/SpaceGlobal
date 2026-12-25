// R2 T201: el valor del enlace no aparece en ningún registro, y abrir enlaces tiene un límite por origen
// (FR-024, FR-040).
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startCompaniesApp } from './companies-app.js';
import { invite, namedPerson, query } from './invitation-setup.js';
import { teamWith } from './team-setup.js';

describe('privacidad y límite de los enlaces', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('el valor no queda en el registro del servicio ni en la actividad, tampoco si algo falla', async () => {
    const { companyId, people } = await teamWith(ctx);
    const admin = people[0]!;
    const used = await invite(admin, companyId);
    const spare = await invite(admin, companyId);
    const guest = namedPerson(ctx);
    await ctx.anonymous('/invitations/preview', '10.1.0.1').send({ token: used.token });
    await guest.accept(used.token);
    await guest.accept(spare.token);
    await guest.reject(spare.token);
    await guest.preview(used.token);
    await admin.invitations(companyId);

    // Cuerpos mal formados, cortados o demasiado grandes, y campos de más.
    const broken = await invite(admin, companyId);
    const answers = [];
    for (const body of [`{"token":"${broken.token}"`, `{"token":${broken.token}}`, broken.token]) {
      answers.push(
        await ctx.anonymous('/invitations/preview', '10.1.0.2').set('Content-Type', 'application/json').send(body),
      );
    }
    answers.push(await ctx.anonymous('/invitations/preview', '10.1.0.2').send({ token: broken.token, x: 1 }));
    ctx.stub.down = true;
    answers.push(await ctx.anonymous('/invitations/preview', '10.1.0.2').send({ token: broken.token }));
    ctx.stub.down = false;
    expect(answers.map((res) => res.status)).toEqual([400, 400, 400, 400, 503]);
    // Ni siquiera un trozo: los errores de lectura del cuerpo citan fragmentos.
    const pieces = (token: string) => Array.from({ length: token.length - 5 }, (_, i) => token.slice(i, i + 6));
    for (const res of answers) for (const piece of pieces(broken.token)) expect(res.text).not.toContain(piece);

    const activity = JSON.stringify(await query('SELECT * FROM organizacion.registro_actividad'));
    const attempts = JSON.stringify(await query('SELECT * FROM organizacion.limite_origen'));
    const logs = ctx.logs();
    expect(logs.length).toBeGreaterThan(0);
    for (const { token } of [used, spare, broken]) {
      const hash = createHash('sha256').update(token).digest('hex');
      for (const text of [logs, activity, attempts]) {
        for (const piece of pieces(token)) expect(text).not.toContain(piece);
        expect(text).not.toContain(hash);
      }
    }
  });

  it('ver, aceptar y rechazar comparten 30 consultas cada 15 minutos por origen', async () => {
    const ip = '10.2.0.1';
    const token = 'y'.repeat(43);
    const paths = ['/invitations/preview', '/invitations/accept', '/invitations/reject'];
    for (let i = 0; i < 30; i += 1) {
      const res = await ctx.anonymous(paths[i % 3]!, ip).send({ token });
      expect(res.status, `consulta ${i + 1}`).not.toBe(429);
    }
    const noted = async () =>
      (await query("SELECT 1 FROM organizacion.registro_actividad WHERE tipo = 'LIMITE_ALCANZADO' AND motivo = 'VER_INVITACION'"))
        .length;
    const before = await noted();
    for (const path of [...paths, ...paths, ...paths]) {
      const res = await ctx.anonymous(path, ip).send({ token });
      expect(res.status).toBe(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    }
    // Insistir no llena el registro: se anota una vez por origen y ventana.
    expect((await noted()) - before).toBe(1);
    expect((await ctx.anonymous('/invitations/preview', '10.2.0.2').send({ token })).status).toBe(404);
  });
});
