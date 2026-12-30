// R4: los turnos de la base. Se toman siempre en el orden del plan: persona, negocio, establecimiento, recurso.
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';

/** El turno de un recurso: el mismo para guardar, bloquear, cambiar el horario y los disparadores de la base. */
export const lockResource = (tx: PrismaTx, resourceId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${resourceId.toLowerCase()}, 0))`;

/** El de un establecimiento, para él solo: lo toma quien va a desactivarlo o a cambiarle la zona. */
export const lockEstablishment = (tx: PrismaTx, establishmentId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`establecimiento:${establishmentId.toLowerCase()}`}, 0))`;

/** El de un negocio, para él solo: lo toma quien aplica su suspensión o la está guardando. */
export const lockCompany = (tx: PrismaTx, companyId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`negocio:${companyId.toLowerCase()}`}, 0))`;

/** El primero de todos: mientras dura, nadie más toca lo guardado de esa persona. */
export const lockPerson = (tx: PrismaTx, userId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`persona:${userId}`}, 0))`;

/**
 * Después del de la persona. Los recursos (el que se quiere y el que se suelta) van siempre ordenados: dos personas que se
 * cambian entre las mismas dos salas piden los turnos en el mismo orden y no se traban.
 */
export async function lockToBook(
  tx: PrismaTx,
  { companyId, establishmentId, resourceIds }: { companyId: string; establishmentId: string; resourceIds: string[] },
): Promise<void> {
  // Compartidos: dos personas reservan a la vez en el mismo lugar; quien suspende o pausa los tomará para él solo.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${`negocio:${companyId.toLowerCase()}`}, 0))`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${`establecimiento:${establishmentId.toLowerCase()}`}, 0))`;
  for (const resourceId of [...new Set(resourceIds.map((id) => id.toLowerCase()))].sort()) {
    await lockResource(tx, resourceId);
  }
}

/** Si la base rechazó algo porque se cruza con una reserva o un bloqueo. */
export function isCrossing(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { code, meta, cause } = error as Error & { code?: unknown; meta?: unknown; cause?: unknown };
  const all = `${String(code)} ${error.message} ${JSON.stringify(meta ?? null)} ${JSON.stringify(cause ?? null)}`;
  return /23P01|RESERVAS_CRUCE|asignacion_recurso_sin_cruce/.test(all);
}
