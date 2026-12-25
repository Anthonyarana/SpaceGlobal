// R2 T197: invitaciones (FR-017 a FR-020, FR-023, FR-032, FR-034, FR-040; SC-011, SC-013).
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startCompaniesApp } from './companies-app.js';
import { invite, namedPerson, query } from './invitation-setup.js';
import { teamWith } from './team-setup.js';

const UNKNOWN = 'z'.repeat(43);

describe('invitaciones', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('el enlace se entrega una vez, no se guarda en caché y en la base solo queda su huella', async () => {
    const { companyId, people } = await teamWith(ctx);
    const created = await invite(people[0]!, companyId);
    expect(created.cacheControl).toBe('no-store');
    expect(created.link).toBe(`https://localhost/invitacion#t=${created.token}`);
    const rows = await query<{ token_hash: Buffer; dias: string }>(
      "SELECT token_hash, extract(epoch FROM vence_en - creada_en) / 86400 AS dias FROM organizacion.invitacion WHERE id = $1",
      [created.id],
    );
    expect(rows[0]!.token_hash).toEqual(createHash('sha256').update(created.token).digest());
    expect(Number(rows[0]!.dias)).toBe(7);
    const list = await people[0]!.invitations(companyId);
    expect(list.text).not.toContain(created.token);
  });

  it('la vista previa muestra solo razón social, papel y quién invita, sin sesión', async () => {
    const { companyId, people } = await teamWith(ctx);
    const { token } = await invite(people[0]!, companyId, 'ADMINISTRATOR');
    const res = await ctx.anonymous('/invitations/preview', '10.0.0.1').send({ token });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ legalName: 'Eventos de Prueba', role: 'ADMINISTRATOR', invitedByName: 'Ana Pérez' });
    const asked = ctx.stub.calls.at(-1)!.body;
    expect(asked).toEqual({ purpose: 'INVITATION_PREVIEW', fields: ['name'], userIds: [people[0]!.userId] });
  });

  it('aceptar crea la pertenencia con el papel ofrecido, gasta el enlace y queda anotado', async () => {
    const { companyId, people } = await teamWith(ctx);
    const admin = people[0]!;
    const guest = namedPerson(ctx, 'Berta Inventada');
    const created = await invite(admin, companyId);
    const res = await guest.accept(created.token);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: companyId, myRole: 'MEMBER' });
    expect((await guest.preview(created.token)).status).toBe(404);
    expect((await namedPerson(ctx).accept(created.token)).status).toBe(404);
    const [listed] = (await admin.invitations(companyId)).body as Record<string, unknown>[];
    expect(listed).toMatchObject({
      status: 'ACCEPTED',
      role: 'MEMBER',
      createdByName: 'Ana Pérez',
      acceptedByName: 'Berta Inventada',
    });
    const types = await query<{ tipo: string }>(
      'SELECT tipo FROM organizacion.registro_actividad WHERE objeto_id = $1 ORDER BY ocurrido_en',
      [created.id],
    );
    expect(types.map((t) => t.tipo)).toEqual(['INVITACION_CREADA', 'INVITACION_ACEPTADA']);
  });

  it('rechazar gasta el enlace', async () => {
    const { companyId, people } = await teamWith(ctx);
    const created = await invite(people[0]!, companyId);
    const guest = namedPerson(ctx);
    expect((await guest.reject(created.token)).status).toBe(204);
    expect((await guest.accept(created.token)).status).toBe(404);
    expect((await guest.list()).body).toEqual([]);
    const [listed] = (await people[0]!.invitations(companyId)).body as { status: string }[];
    expect(listed!.status).toBe('REJECTED');
  });

  it('aceptada, rechazada, vencida, cancelada o inexistente responden igual y sin datos', async () => {
    const { companyId, people } = await teamWith(ctx);
    const admin = people[0]!;
    const [accepted, rejected, expired, cancelled] = [
      await invite(admin, companyId),
      await invite(admin, companyId),
      await invite(admin, companyId),
      await invite(admin, companyId),
    ];
    await namedPerson(ctx).accept(accepted.token);
    await namedPerson(ctx).reject(rejected.token);
    await query(
      "UPDATE organizacion.invitacion SET creada_en = now() - interval '8 days', vence_en = now() - interval '1 day' WHERE id = $1",
      [expired.id],
    );
    expect((await admin.cancelInvitation(companyId, cancelled.id)).status).toBe(204);

    const guest = namedPerson(ctx);
    for (const token of [accepted.token, rejected.token, expired.token, cancelled.token, UNKNOWN]) {
      for (const res of [await guest.preview(token), await guest.accept(token), await guest.reject(token)]) {
        expect(res.status).toBe(404);
        const { correlationId, ...body } = res.body as Record<string, unknown>;
        expect(correlationId).toBeDefined();
        expect(body).toEqual({
          type: (body as { type: string }).type,
          title: 'La invitación no está disponible' as const,
          status: 404,
          code: 'INVITATION_NOT_AVAILABLE',
        });
      }
    }
    const list = (await admin.invitations(companyId)).body as { id: string; status: string }[];
    const status = (id: string) => list.find((i) => i.id === id)!.status;
    expect([accepted, rejected, expired, cancelled].map((i) => status(i.id))).toEqual([
      'ACCEPTED',
      'REJECTED',
      'EXPIRED',
      'CANCELLED',
    ]);
    for (const used of [accepted, expired, cancelled]) {
      const again = await admin.cancelInvitation(companyId, used.id);
      expect(again.status).toBe(409);
      expect(again.body).toMatchObject({ code: 'INVITATION_NOT_PENDING' });
    }
  });

  it('un miembro no puede invitar, listar ni cancelar, y un extraño no ve el negocio', async () => {
    const { companyId, people } = await teamWith(ctx, 'MIEMBRO');
    const [admin, member] = [people[0]!, people[1]!];
    const created = await invite(admin, companyId);
    for (const res of [
      await member.invite(companyId, 'MEMBER'),
      await member.invitations(companyId),
      await member.cancelInvitation(companyId, created.id),
    ]) {
      expect(res.status).toBe(403);
    }
    const stranger = namedPerson(ctx);
    expect((await stranger.invitations(companyId)).status).toBe(404);
    expect((await stranger.cancelInvitation(companyId, created.id)).status).toBe(404);
    // La invitación de un negocio no se cancela desde otro.
    const other = await teamWith(ctx);
    expect((await other.people[0]!.cancelInvitation(other.companyId, created.id)).status).toBe(404);
    expect((await stranger.preview(created.token)).status).toBe(200);
  });

  it('quien ya pertenece recibe 409 y el enlace sigue sirviendo a otra persona', async () => {
    const { companyId, people } = await teamWith(ctx, 'MIEMBRO');
    const { token } = await invite(people[0]!, companyId, 'ADMINISTRATOR');
    const res = await people[1]!.accept(token);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'ALREADY_MEMBER' });
    // El correo no decide de quién es: la acepta quien tenga el enlace y una cuenta.
    expect((await namedPerson(ctx).accept(token)).status).toBe(200);
  });

  it('quien salió vuelve con una invitación nueva', async () => {
    const { companyId, people } = await teamWith(ctx, 'MIEMBRO');
    const [admin, member] = [people[0]!, people[1]!];
    expect((await member.leave(companyId)).status).toBe(204);
    const { token } = await invite(admin, companyId);
    expect((await member.accept(token)).status).toBe(200);
    expect((await member.list()).body).toHaveLength(1);
  });

  it('pide sesión para aceptar y rechazar, y valida la forma de lo que llega', async () => {
    const { companyId, people } = await teamWith(ctx);
    const { token } = await invite(people[0]!, companyId);
    for (const path of ['/invitations/accept', '/invitations/reject']) {
      expect((await ctx.anonymous(path, '10.0.0.2').send({ token })).status).toBe(401);
    }
    expect((await ctx.anonymous('/invitations/preview', '10.0.0.2').send({ token: 'corto' })).status).toBe(400);
    expect((await people[0]!.invite(companyId, 'DUEÑA')).status).toBe(400);
  });

  it('si identidad no responde, la vista previa falla sin mostrar nada y el enlace sigue vigente', async () => {
    const { companyId, people } = await teamWith(ctx);
    const { token } = await invite(people[0]!, companyId);
    ctx.stub.down = true;
    const res = await ctx.anonymous('/invitations/preview', '10.0.0.3').send({ token });
    ctx.stub.down = false;
    expect(res.status).toBe(503);
    expect(res.text).not.toContain('Eventos');
    expect((await namedPerson(ctx).accept(token)).status).toBe(200);
  });
});
