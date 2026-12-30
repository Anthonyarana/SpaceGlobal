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
  timeZone: string;
}

/**
 * Lo sin terminar de un recurso o de un establecimiento: lo guardado que no venció o que se está pagando, y lo confirmado. Con `period`, solo lo
 * que se cruza con él y, si además hay unidades, lo que usa alguna de ellas.
 */
export function pendingOf(
  tx: PrismaTx,
  of: string | { establishmentId: string },
  at: Date,
  period?: { from: Date; to: Date; unitIds: string[] },
): Promise<Pending[]> {
  return tx.booking.findMany({
    where: {
      ...(typeof of === 'string' ? { resourceId: of } : of),
      endsAt: { gt: period && period.from > at ? period.from : at },
      OR: [{ status: 'HELD', expiresAt: { gt: at } }, { status: 'HELD', payingSince: { not: null } }, { status: 'CONFIRMED' }],
      ...(period ? { startsAt: { lt: period.to } } : {}),
      ...(period && period.unitIds.length > 0
        ? { assignments: { some: { active: true, unitId: { in: period.unitIds } } } }
        : {}),
    },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    select: { id: true, startsAt: true, endsAt: true, quantity: true, timeZone: true },
  });
}

/** Cada una en la hora de su lugar, que es la que se guardó con ella. */
export function booked(bookings: Pending[]): ProblemException {
  const current: Blocking = {
    total: bookings.length,
    bookings: bookings.slice(0, BLOCKING_LIST_MAX).map((b) => ({
      id: b.id,
      from: toLocal(b.startsAt, b.timeZone),
      to: toLocal(b.endsAt, b.timeZone),
      quantity: b.quantity,
    })),
  };
  return new ProblemException({
    status: 409,
    code: ReservationProblemCode.BOOKED,
    title: 'Hay reservas u horarios guardados que estorban',
    current,
  });
}
