// R4: cómo se muestra una reserva. Lo guardado que pasó de su hora sale Vencido aunque el barrido no haya pasado, salvo
// que se esté pagando; y lo confirmado que terminó sale Completada.
import type {
  Booking,
  BookingDetail,
  BookingStatus,
  Cancellation,
  HistoryBy,
  HistoryStep,
  PriceLine,
} from '@spaceglobal/contracts';
import type { Booking as Row, BookingHistory } from '../generated/prisma/client.js';
import type { PrismaService, PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const dbNow = async (db: PrismaService | PrismaTx) =>
  (await db.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`)[0]!.now;

export function view(row: Row, now: Date): Booking {
  const left = row.expiresAt ? Math.floor((row.expiresAt.getTime() - now.getTime()) / 1000) : 0;
  const stored = row.status as BookingStatus;
  // Con un pago del que no se sabe, sigue guardada aunque haya pasado su hora.
  const paying = stored === 'HELD' && !!row.payingSince;
  // Igual con lo confirmado que ya terminó: «Completada» aunque no se haya anotado todavía.
  const status: BookingStatus =
    stored === 'HELD' && !paying && left <= 0
      ? 'EXPIRED'
      : stored === 'CONFIRMED' && row.endsAt <= now
        ? 'COMPLETED'
        : stored;
  return {
    id: row.id,
    offerId: row.offerId,
    status,
    ...(row.requesterCompanyId ? { onBehalfOfCompanyId: row.requesterCompanyId } : {}),
    ...(status === 'HELD'
      ? { expiresAt: row.expiresAt!.toISOString(), expiresInSeconds: Math.max(0, left), gapMinutes: row.gapMinutes }
      : {}),
    ...(paying ? { paymentPending: true as const } : {}),
    // Solo se anula por esto.
    ...(status === 'ANNULLED' ? { annulReason: 'BUSINESS_UNAVAILABLE' as const } : {}),
    title: row.title,
    from: row.startsAt.toISOString(),
    to: row.endsAt.toISOString(),
    timeZone: row.timeZone,
    quantity: row.quantity,
    total: row.total.toFixed(2),
    currency: 'USD',
    breakdown: row.breakdown as unknown as PriceLine[],
    cancellation: row.cancellation as Cancellation,
    ...(row.conditions ? { conditions: row.conditions } : {}),
  };
}

/** El historial que se muestra, con los pasos que ya pasaron aunque el barrido todavía no los haya anotado. */
export function historyOf(row: Row & { history: BookingHistory[] }, status: BookingStatus): BookingDetail['history'] {
  const history = row.history.map(({ status: step, at, by }) => ({
    status: step as HistoryStep,
    by: by as HistoryBy,
    // Venció a su hora, aunque se anotara después.
    at: (step === 'EXPIRED' && row.expiresAt && row.expiresAt < at ? row.expiresAt : at).toISOString(),
  }));
  // El barrido todavía no la anotó, pero ya venció.
  if (status === 'EXPIRED' && row.status === 'HELD') {
    history.push({ status: 'EXPIRED', at: row.expiresAt!.toISOString(), by: 'SYSTEM' });
  }
  // Lo mismo con lo que ya terminó.
  if (status === 'COMPLETED' && row.status === 'CONFIRMED') {
    history.push({ status: 'COMPLETED', at: row.endsAt.toISOString(), by: 'SYSTEM' });
  }
  return history;
}
