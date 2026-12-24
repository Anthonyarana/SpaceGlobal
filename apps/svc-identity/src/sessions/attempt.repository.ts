// T061: reserva del intento antes de verificar la contraseña (historia 3; FR-015, FR-016; research.md §7).
// Principio IV: PostgreSQL decide. Una sola sentencia UPDATE ... WHERE ... RETURNING cuenta el intento y, si es el
// quinto seguido, fija el bloqueo. PostgreSQL bloquea la fila mientras la actualiza y vuelve a evaluar el WHERE
// para cada petición que esperaba: aunque lleguen 50 a la vez, solo 5 consiguen reservar y llegan a verificar.
// - Con la cuenta bloqueada no se reserva nada: el intento no se cuenta ni alarga el bloqueo (FR-015).
// - Si el bloqueo ya terminó, se cuenta desde cero: este intento es el primero (FR-016).
// - El quinto intento reservado fija el bloqueo antes de verificar. Si esa contraseña resulta correcta, `reset`
//   vuelve a cero el contador y quita el bloqueo.
import { Injectable } from '@nestjs/common';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

export type Reservation =
  /** El intento quedó contado. `locksAccount`: es el quinto y ya fijó el bloqueo. */
  | { reserved: true; attempt: number; locksAccount: boolean }
  /** La cuenta está bloqueada: no se puede verificar la contraseña. */
  | { reserved: false };

@Injectable()
export class AttemptRepository {
  constructor(private readonly prisma: PrismaService) {}

  async reserve(userId: string, now: Date): Promise<Reservation> {
    const lockUntil = new Date(now.getTime() + LOCK_DURATION_MS);
    // Con un bloqueo vencido el contador vuelve a empezar: este intento es el número 1. Las expresiones usan solo
    // la fila que se actualiza (sin subconsultas): así PostgreSQL las recalcula con la versión vigente de la fila
    // cuando una petición esperaba a otra. En SET, todas leen los valores anteriores de la fila.
    const rows = await this.prisma.$queryRaw<Array<{ intentos: number }>>`
      UPDATE "identidad"."credencial" AS c
      SET "intentos_fallidos" =
            CASE WHEN c."bloqueado_hasta" IS NOT NULL THEN 1 ELSE c."intentos_fallidos" + 1 END,
          "bloqueado_hasta" =
            CASE WHEN (CASE WHEN c."bloqueado_hasta" IS NOT NULL THEN 1 ELSE c."intentos_fallidos" + 1 END)
                      >= ${MAX_FAILED_ATTEMPTS}::int
                 THEN ${lockUntil}::timestamptz ELSE NULL END,
          "actualizado_en" = ${now}::timestamptz
      WHERE c."usuario_id" = ${userId}::uuid
        AND (c."bloqueado_hasta" IS NULL OR c."bloqueado_hasta" <= ${now}::timestamptz)
      RETURNING c."intentos_fallidos" AS intentos`;
    const row = rows[0];
    if (!row) return { reserved: false };
    const attempt = Number(row.intentos);
    return { reserved: true, attempt, locksAccount: attempt >= MAX_FAILED_ATTEMPTS };
  }

  /** Acceso correcto: contador a cero y sin bloqueo (FR-016). Dentro de la transacción que abre la sesión. */
  async reset(tx: PrismaTx, userId: string, now: Date): Promise<void> {
    await tx.credential.update({
      where: { userId },
      data: { failedAttempts: 0, lockedUntil: null, updatedAt: now },
    });
  }
}
