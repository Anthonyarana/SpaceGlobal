// R4 fase 9 (FR-025): si desde que se guardó, el negocio que ofrece fue suspendido. Aunque después se reactive.
import type { Booking as Row } from '../generated/prisma/client.js';
import type { PrismaService, PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const suspendedSince = async (db: PrismaService | PrismaTx, row: Row) =>
  (await db.processedEvent.count({ where: { companyId: row.companyId, occurredAt: { gt: row.createdAt } } })) > 0;
