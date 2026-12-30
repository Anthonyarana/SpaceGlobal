// R4 fase 9 (FR-025): si desde que se guardó, el negocio que ofrece fue suspendido. Aunque después se reactive.
import type { Booking } from '@spaceglobal/contracts';
import type { Booking as Row } from '../generated/prisma/client.js';
import type { PrismaService, PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const suspendedSince = async (db: PrismaService | PrismaTx, row: Row) =>
  (await db.processedEvent.count({ where: { companyId: row.companyId, occurredAt: { gt: row.createdAt } } })) > 0;

/**
 * R4 9B (FR-025): de las vencidas, cuáles se soltaron por una suspensión: llegó mientras seguían apartadas. Las que ya
 * habían vencido por tiempo o por elegir otro horario no la llevan.
 */
export async function withReleaseReason(db: PrismaService, rows: Row[], bookings: Booking[]): Promise<Booking[]> {
  const expired = new Set(bookings.filter((b) => b.status === 'EXPIRED').map((b) => b.id));
  if (expired.size === 0) return bookings;
  const events = await db.processedEvent.findMany({
    where: { companyId: { in: [...new Set(rows.filter((r) => expired.has(r.id)).map((r) => r.companyId))] } },
  });
  const released = new Set(
    rows
      .filter(
        (row) =>
          expired.has(row.id) &&
          events.some(
            (e) => e.companyId === row.companyId && e.occurredAt > row.createdAt && e.occurredAt < row.expiresAt!,
          ),
      )
      .map((row) => row.id),
  );
  return bookings.map((b) => (released.has(b.id) ? { ...b, annulReason: 'BUSINESS_UNAVAILABLE' as const } : b));
}
