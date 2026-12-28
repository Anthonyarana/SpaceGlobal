// R3 T442: lo que comparten las rutas de la oferta, el recurso y el inventario.
import type { Cancellation, Offer, OfferStatus } from '@spaceglobal/contracts';
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';

interface OfferRow {
  id: string;
  title: string;
  conditions: string | null;
  price: { toFixed(places: number): string };
  minimumHours: number;
  cancellation: string;
  status: string;
  version: number;
}

export const toOffer = (row: OfferRow): Offer => ({
  id: row.id,
  title: row.title,
  ...(row.conditions != null ? { conditions: row.conditions } : {}),
  price: { amount: row.price.toFixed(2), currency: 'USD' },
  minimumHours: row.minimumHours,
  cancellation: row.cancellation as Cancellation,
  status: row.status as OfferStatus,
  version: row.version,
});

export type ChangeAction =
  | 'OFFER_SAVED'
  | 'PRICE_CHANGED'
  | 'PUBLISHED'
  | 'PAUSED'
  | 'AUTO_PAUSED'
  | 'LOGO_SET'
  | 'LOGO_REMOVED';

/** Deja constancia de quién hizo el cambio (FR-042), en la misma transacción que el cambio. */
export async function logChange(
  tx: PrismaTx,
  change: {
    companyId: string;
    resourceId?: string;
    userId: string;
    action: ChangeAction;
    detail?: Record<string, string>;
  },
): Promise<void> {
  await tx.changeLog.create({ data: change });
}
