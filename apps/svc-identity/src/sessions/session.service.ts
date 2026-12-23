// T028: sesiones de 7 días que se pueden revocar (FR-011, FR-012, FR-013; research.md §5).
// - El valor de la cookie es aleatorio (256 bits); en la base solo se guarda su SHA-256. Una copia de la base
//   no sirve para entrar.
// - La sesión vence 7 días después de iniciarse y no se prolonga con el uso (la base lo exige con un CHECK).
// - Cerrar una sesión no cierra las demás (FR-013); cambiar la contraseña sí cierra las otras (FR-021).
import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import type { ClientInfo } from '../infrastructure/http/client-info.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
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
}

/** SHA-256 del valor de la cookie, listo para la columna bytea. */
export function hashToken(token: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash('sha256').update(token, 'utf8').digest());
}

@Injectable()
export class SessionService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Abre una sesión. Con `tx` queda dentro de la transacción del registro o del acceso. */
  async create(userId: string, client: ClientInfo, tx?: PrismaTx): Promise<CreatedSession> {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const createdAt = this.clock.now();
    const expiresAt = new Date(createdAt.getTime() + SESSION_TTL_MS);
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
      select: { id: true, userId: true, expiresAt: true },
    });
    return session;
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
