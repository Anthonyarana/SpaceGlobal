// R4: los turnos de la base. Se toman siempre en el orden del plan: persona, negocio, establecimiento, recurso.
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';

/** El turno de un recurso: el mismo para guardar, bloquear, cambiar el horario y los disparadores de la base. */
export const lockResource = (tx: PrismaTx, resourceId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${resourceId.toLowerCase()}, 0))`;

export async function lockToBook(
  tx: PrismaTx,
  { userId, companyId, establishmentId, resourceId }: Record<'userId' | 'companyId' | 'establishmentId' | 'resourceId', string>,
): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`persona:${userId}`}, 0))`;
  // Compartidos: dos personas reservan a la vez en el mismo lugar; quien suspende o pausa los tomará para él solo.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${`negocio:${companyId}`}, 0))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${`establecimiento:${establishmentId}`}, 0))`;
  await lockResource(tx, resourceId);
}

/** Si la base rechazó algo porque se cruza con una reserva o un bloqueo. */
export function isCrossing(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, meta, cause } = error as Error & { code?: unknown; meta?: unknown; cause?: unknown };
  const all = `${String(code)} ${error.message} ${JSON.stringify(meta ?? null)} ${JSON.stringify(cause ?? null)}`;
  return /23P01|RESERVAS_CRUCE|asignacion_recurso_sin_cruce/.test(all);
}
