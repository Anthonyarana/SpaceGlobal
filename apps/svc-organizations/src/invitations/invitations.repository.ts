// R2 T204 y T205: cambios de estado de las invitaciones. Todos se hacen con la fila del negocio bloqueada, el mismo
// candado que usan los retiros y los cambios de papel (research.md §9), y con una sentencia condicionada a
// PENDIENTE. El orden siempre es negocio y después invitación: así aceptar y retirar no se bloquean entre sí.
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const PENDING = 'PENDIENTE';

export async function lockCompany(tx: PrismaTx, companyId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM organizacion.empresa WHERE id = ${companyId}::uuid FOR UPDATE`;
}

/** `false` si ya no estaba pendiente. */
export async function resolvePending(
  tx: PrismaTx,
  id: string,
  status: 'ACEPTADA' | 'RECHAZADA' | 'CANCELADA',
  by: string,
  now: Date,
): Promise<boolean> {
  const { count } = await tx.invitation.updateMany({
    where: { id, status: PENDING },
    data: { status, resolvedAt: now, resolvedBy: by },
  });
  return count === 1;
}

/** FR-046: todas las pendientes de quien deja de administrar. Devuelve cuáles se cancelaron. */
export async function cancelPendingOf(tx: PrismaTx, companyId: string, createdBy: string, by: string, now: Date) {
  const rows = await tx.invitation.updateManyAndReturn({
    where: { companyId, createdBy, status: PENDING },
    data: { status: 'CANCELADA', resolvedAt: now, resolvedBy: by },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
