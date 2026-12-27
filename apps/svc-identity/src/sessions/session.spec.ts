// Pruebas unitarias de T028. Las de integración con PostgreSQL real (SC-006) llegan con T050.
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { LegalDocumentsService } from '../consents/legal-documents.service.js';
import { FixedClock } from '../infrastructure/clock.js';
import { ProblemException } from '../infrastructure/http/problem.js';
import type { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { clearedSessionCookie, readCookie, SESSION_COOKIE, sessionCookie } from './session-cookie.js';
import { SessionGuard } from './session.guard.js';
import { hashToken, SESSION_TTL_MS, SessionService } from './session.service.js';

const NOW = new Date('2026-12-23T15:00:00.000Z');

function setup() {
  const prisma = {
    session: {
      create: vi.fn().mockResolvedValue({ id: 's1' }),
      findFirst: vi.fn().mockResolvedValue(null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const clock = new FixedClock(NOW);
  const legal = { pendingFor: vi.fn().mockResolvedValue([]) } as unknown as LegalDocumentsService;
  return { prisma, clock, service: new SessionService(prisma as unknown as PrismaService, clock, legal) };
}

describe('SessionService', () => {
  it('crea una sesión de 7 días exactos y guarda solo el hash del valor (FR-011)', async () => {
    const { service, prisma } = setup();
    const created = await service.create('u1', { ip: '192.0.2.10', userAgent: 'Prueba' });
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.expiresAt.getTime() - NOW.getTime()).toBe(SESSION_TTL_MS);
    const data = (prisma.session.create.mock.calls[0]?.[0] as { data: Record<string, unknown> }).data;
    expect(data['createdAt']).toEqual(NOW);
    expect(data['expiresAt']).toEqual(created.expiresAt);
    expect(Buffer.from(data['tokenHash'] as Uint8Array).equals(Buffer.from(hashToken(created.token)))).toBe(true);
    expect(JSON.stringify(data)).not.toContain(created.token);
  });

  it('cada sesión tiene un valor distinto', async () => {
    const { service } = setup();
    const a = await service.create('u1', { ip: undefined, userAgent: undefined });
    const b = await service.create('u1', { ip: undefined, userAgent: undefined });
    expect(a.token).not.toBe(b.token);
  });

  it('busca solo sesiones no revocadas, no vencidas y de cuentas activas', async () => {
    const { service, prisma } = setup();
    const token = 'A'.repeat(43);
    await service.verify(token);
    expect(prisma.session.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tokenHash: hashToken(token), revokedAt: null, expiresAt: { gt: NOW }, user: { status: 'ACTIVO' } },
      }),
    );
  });

  it('no consulta la base con valores con formato inválido', async () => {
    const { service, prisma } = setup();
    await expect(service.verify(undefined)).resolves.toBeNull();
    await expect(service.verify('corto')).resolves.toBeNull();
    await expect(service.verify(`${'A'.repeat(42)}=`)).resolves.toBeNull();
    expect(prisma.session.findFirst).not.toHaveBeenCalled();
  });

  it('revoca una sesión y, al cambiar la contraseña, las demás (FR-012, FR-021)', async () => {
    const { service, prisma } = setup();
    await expect(service.revoke('s1')).resolves.toBe(true);
    expect(prisma.session.updateMany).toHaveBeenLastCalledWith({
      where: { id: 's1', revokedAt: null },
      data: { revokedAt: NOW },
    });
    await service.revokeOthers('u1', 's1');
    expect(prisma.session.updateMany).toHaveBeenLastCalledWith({
      where: { userId: 'u1', revokedAt: null, expiresAt: { gt: NOW }, id: { not: 's1' } },
      data: { revokedAt: NOW },
    });
  });
});

describe('cookie de sesión', () => {
  it('usa __Host-, HttpOnly, Secure, SameSite=Lax y Path=/', () => {
    const cookie = sessionCookie('abc', new Date(NOW.getTime() + SESSION_TTL_MS), NOW);
    expect(cookie).toBe(`${SESSION_COOKIE}=abc; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax`);
    expect(clearedSessionCookie()).toContain('Max-Age=0');
  });

  it('lee la cookie entre otras', () => {
    expect(readCookie(`a=1; ${SESSION_COOKIE}=valor; b=2`, SESSION_COOKIE)).toBe('valor');
    expect(readCookie('sg_session=otro', SESSION_COOKIE)).toBeUndefined();
    expect(readCookie(undefined, SESSION_COOKIE)).toBeUndefined();
  });
});

describe('SessionGuard (FR-014)', () => {
  const context = (cookie?: string) => {
    const req: Record<string, unknown> = { headers: cookie ? { cookie } : {} };
    return {
      req,
      ctx: {
        switchToHttp: () => ({ getRequest: () => req }),
        getHandler: () => () => {},
        getClass: () => class {},
      } as never,
    };
  };

  it('rechaza sin sesión con 401', async () => {
    const guard = new SessionGuard({ verify: vi.fn().mockResolvedValue(null) } as never, new Reflector());
    const { ctx } = context();
    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ProblemException);
    await expect(guard.canActivate(ctx)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('deja pasar con sesión vigente y la adjunta a la petición', async () => {
    const active = { id: 's1', userId: 'u1', expiresAt: NOW, accountType: 'CUSTOMER', permissions: [] };
    const verify = vi.fn().mockResolvedValue(active);
    const guard = new SessionGuard({ verify } as never, new Reflector());
    const { ctx, req } = context(`${SESSION_COOKIE}=${'A'.repeat(43)}`);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(verify).toHaveBeenCalledWith('A'.repeat(43));
    expect(req['session']).toEqual(active);
  });
});
