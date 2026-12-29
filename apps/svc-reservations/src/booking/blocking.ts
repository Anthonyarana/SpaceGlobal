// R4 T529 (FR-024): lo reservado o guardado que estorba a un bloqueo o a un cambio del horario. Se responde BOOKED con la
// lista, en hora del lugar y sin datos de quien reservó.
import { type Blocking, BLOCKING_LIST_MAX, ReservationProblemCode } from '@spaceglobal/contracts';
import { ProblemException } from '@spaceglobal/service-kit';
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { toLocal } from '../schedules/local-time.js';

export interface Pending {
  id: string;
  startsAt: Date;
  endsAt: Date;
  quantity: number;
}

/**
 * Lo sin terminar de un recurso: lo guardado que no venció y lo confirmado. Con `period`, solo lo que se cruza con él y,
 * si además hay unidades, lo que usa alguna de ellas.
 */
export function pendingOf(
  tx: PrismaTx,
  resourceId: string,
  at: Date,
  period?: { from: Date; to: Date; unitIds: string[] },
): Promise<Pending[]> {
  return tx.booking.findMany({
    where: {
      resourceId,
      endsAt: { gt: period && period.from > at ? period.from : at },
      OR: [{ status: 'HELD', expiresAt: { gt: at } }, { status: 'CONFIRMED' }],
      ...(period ? { startsAt: { lt: period.to } } : {}),
      ...(period && period.unitIds.length > 0
        ? { assignments: { some: { active: true, unitId: { in: period.unitIds } } } }
        : {}),
    },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: { id: true, startsAt: true, endsAt: true, quantity: true },
  });
}

export function booked(bookings: Pending[], timeZone: string): ProblemException {
  const current: Blocking = {
    total: bookings.length,
    bookings: bookings.slice(0, BLOCKING_LIST_MAX).map((b) => ({
      id: b.id,
      from: toLocal(b.startsAt, timeZone),
      to: toLocal(b.endsAt, timeZone),
      quantity: b.quantity,
    })),
  };
  return new ProblemException({
    status: 409,
    code: ReservationProblemCode.BOOKED,
    title: 'Ya hay una reserva o un horario guardado en ese periodo',
    current,
  });
}
