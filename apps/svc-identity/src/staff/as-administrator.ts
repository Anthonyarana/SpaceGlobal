// Cambios sobre cuentas y roles: se hacen de uno en uno (candado) y, ya dentro, se vuelve a comprobar que quien lo
// hace sigue siendo un administrador general activo. Así, de dos cambios a la vez, el segundo ve lo que hizo el primero.
import { lockAdministrators } from '../activations/activation.service.js';
import type { Clock } from '../infrastructure/clock.js';
import { Problems } from '../infrastructure/http/problem.js';
import type { PrismaService, PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export function asAdministrator<T>(
  prisma: PrismaService,
  clock: Clock,
  actorId: string,
  work: (tx: PrismaTx) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await lockAdministrators(tx);
    const stillAdmin = await tx.user.count({
      where: {
        id: actorId,
        userType: 'INTERNO',
        status: 'ACTIVO',
        credential: { invalidatedAt: null },
        roles: { some: { role: { code: 'ADMIN_GENERAL' }, validFrom: { lte: clock.now() }, validUntil: null } },
      },
    });
    // Dejó de serlo mientras esperaba su turno: se le responde como a cualquiera sin permiso.
    if (stillAdmin === 0) throw Problems.notFound();
    return work(tx);
  });
}
