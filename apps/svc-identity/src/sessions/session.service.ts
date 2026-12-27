// T028: sesiones de 7 días que se pueden revocar (FR-011, FR-012, FR-013; research.md §5).
// - El valor de la cookie es aleatorio (256 bits); en la base solo se guarda su SHA-256. Una copia de la base
//   no sirve para entrar.
// - La sesión vence 7 días después de iniciarse y no se prolonga con el uso (la base lo exige con un CHECK).
// - Cerrar una sesión no cierra las demás (FR-013); cambiar la contraseña sí cierra las otras (FR-021).
import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AccountType, Permission } from '@spaceglobal/contracts';
import { LegalDocumentsService } from '../consents/legal-documents.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import type { ClientInfo } from '../infrastructure/http/client-info.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** R2B FR-012: una cuenta interna vuelve a entrar cada jornada. La base exige las dos duraciones. */
export const INTERNAL_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const TOKEN_BYTES = 32;
// base64url de 32 bytes: 43 caracteres.
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export interface CreatedSession {
  id: string;
  token: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface ActiveSession {
  id: string;
  userId: string;
  expiresAt: Date;
  accountType: AccountType;
  /** Permisos vigentes ahora; vacío para un cliente (FR-004, FR-006). */
  permissions: Permission[];
  countryRequired: boolean;
  /** Falta aceptar los términos o ver el aviso vigentes (spec 003, FR-041). */
  legalPending: boolean;
}

/** SHA-256 del valor de la cookie, listo para la columna bytea. */
export function hashToken(token: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash('sha256').update(token, 'utf8').digest());
}

export const accountTypeOf = (userType: string): AccountType => (userType === 'INTERNO' ? 'INTERNAL' : 'CUSTOMER');

/**
 * Los roles vigentes: los que ya empezaron y no tienen fecha de fin. Esa fecha la pone la base al quitar un rol, así
 * que no se compara con el reloj del servicio: quitar uno rige de inmediato aunque los dos relojes difieran.
 */
export const currentRoles = (now: Date) => ({
  where: { validFrom: { lte: now }, validUntil: null },
  select: { role: { select: { code: true, permissions: { select: { permission: { select: { code: true } } } } } } },
});

/** La suma de los permisos de sus roles (FR-003). Un cliente nunca tiene ninguno (FR-006). */
export function permissionsOf(
  accountType: AccountType,
  roles: { role: { permissions: { permission: { code: string } }[] } }[],
): Permission[] {
  if (accountType !== 'INTERNAL') return [];
  const codes = roles.flatMap((r) => r.role.permissions.map((p) => p.permission.code as Permission));
  return [...new Set(codes)].sort();
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly legal: LegalDocumentsService,
  ) {}

  /** Abre una sesión. Con `tx` queda dentro de la transacción del registro o del acceso. */
  async create(
    userId: string,
    client: ClientInfo,
    tx?: PrismaTx,
    accountType: AccountType = 'CUSTOMER',
  ): Promise<CreatedSession> {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const createdAt = this.clock.now();
    // La base comprueba que la duración corresponda al tipo de la cuenta (R2B T301).
    const ttl = accountType === 'INTERNAL' ? INTERNAL_SESSION_TTL_MS : SESSION_TTL_MS;
    const expiresAt = new Date(createdAt.getTime() + ttl);
    const session = await (tx ?? this.prisma).session.create({
      data: {
        userId,
        tokenHash: hashToken(token),
        createdAt,
        expiresAt,
        ip: client.ip ?? null,
        userAgent: client.userAgent ?? null,
      },
      select: { id: true },
    });
    return { id: session.id, token, createdAt, expiresAt };
  }

  /**
   * Devuelve la sesión si está vigente: existe, no está revocada, no venció y la cuenta está activa.
   * Cualquier otro caso da `null`, sin distinguir el motivo (SC-006).
   */
  async verify(token: string | undefined): Promise<ActiveSession | null> {
    if (!token || !TOKEN_FORMAT.test(token)) return null;
    const now = this.clock.now();
    const session = await this.prisma.session.findFirst({
      where: {
        tokenHash: hashToken(token),
        revokedAt: null,
        expiresAt: { gt: now },
        user: { status: 'ACTIVO' },
      },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        user: { select: { userType: true, countryCode: true, roles: currentRoles(now) } },
      },
    });
    if (!session) return null;
    const { user, ...active } = session;
    const accountType = accountTypeOf(user.userType);
    return {
      ...active,
      accountType,
      permissions: permissionsOf(accountType, user.roles),
      // Una cuenta interna no necesita país (T304).
      countryRequired: accountType === 'CUSTOMER' && !user.countryCode,
      // Al personal no se le piden.
      legalPending: accountType === 'CUSTOMER' && (await this.legal.pendingFor(session.userId)).length > 0,
    };
  }

  /** Cierra una sesión de inmediato (FR-012). Devuelve falso si ya estaba cerrada. */
  async revoke(sessionId: string, tx?: PrismaTx): Promise<boolean> {
    const { count } = await (tx ?? this.prisma).session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: this.clock.now() },
    });
    return count === 1;
  }

  /** Cierra todas las sesiones de la cuenta menos la indicada (FR-021). Devuelve cuántas cerró. */
  async revokeOthers(userId: string, keepSessionId: string, tx?: PrismaTx): Promise<number> {
    const now = this.clock.now();
    const { count } = await (tx ?? this.prisma).session.updateMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now }, id: { not: keepSessionId } },
      data: { revokedAt: now },
    });
    return count;
  }
}
