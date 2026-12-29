// R4: cómo se muestra una reserva. Lo guardado que pasó de su hora sale Vencido aunque el barrido no haya pasado.
import type { Booking, BookingStatus, Cancellation, PriceLine } from '@spaceglobal/contracts';
import type { Booking as Row } from '../generated/prisma/client.js';
import type { PrismaService, PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const dbNow = async (db: PrismaService | PrismaTx) =>
  (await db.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`)[0]!.now;

export function view(row: Row, now: Date): Booking {
  const left = row.expiresAt ? Math.floor((row.expiresAt.getTime() - now.getTime()) / 1000) : 0;
  const stored = row.status as BookingStatus;
  const status: BookingStatus = stored === 'HELD' && left <= 0 ? 'EXPIRED' : stored;
  return {
    id: row.id,
    offerId: row.offerId,
    status,
    ...(status === 'HELD'
      ? { expiresAt: row.expiresAt!.toISOString(), expiresInSeconds: left, gapMinutes: row.gapMinutes }
      : {}),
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
