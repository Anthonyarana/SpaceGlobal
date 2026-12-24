// FR-031: límite de intentos por cuenta, en PostgreSQL (principio IV), con ventanas fijas como el límite por origen
// (research.md §8). Cada intento se reserva con una sola sentencia atómica (INSERT ... ON CONFLICT DO UPDATE ...
// WHERE): aunque lleguen muchos a la vez, nunca pasan más de `max` por ventana. El intento cuenta con cualquier
// resultado y no se devuelve: lo que se limita es la cantidad de preguntas, no solo las fallidas.
import { Inject, Injectable } from '@nestjs/common';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { windowFor } from '../infrastructure/http/origin-limit.service.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';

export type AccountLimitAction = 'CAMBIO_CORREO';

/** FR-031: 5 intentos de cambio de correo por hora y por cuenta. */
export const ACCOUNT_LIMITS: Record<AccountLimitAction, { max: number; windowSeconds: number }> = {
  CAMBIO_CORREO: { max: 5, windowSeconds: 60 * 60 },
};

export type AccountLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

@Injectable()
export class AccountLimitService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async consume(userId: string, action: AccountLimitAction): Promise<AccountLimitDecision> {
    const rule = ACCOUNT_LIMITS[action];
    const window = windowFor(this.clock.now(), rule.windowSeconds);
    const rows = await this.prisma.$queryRaw<Array<{ cantidad: number }>>`
      INSERT INTO "identidad"."limite_cuenta" ("usuario_id", "accion", "ventana_inicio", "cantidad")
      VALUES (${userId}::uuid, ${action}, ${window.start}, 1)
      ON CONFLICT ("usuario_id", "accion", "ventana_inicio")
        DO UPDATE SET "cantidad" = "limite_cuenta"."cantidad" + 1
        WHERE "limite_cuenta"."cantidad" < ${rule.max}
      RETURNING "cantidad"`;
    return rows.length > 0 ? { allowed: true } : { allowed: false, retryAfterSeconds: window.retryAfterSeconds };
  }
}
