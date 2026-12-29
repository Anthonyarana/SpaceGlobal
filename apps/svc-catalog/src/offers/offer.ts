// R3 T442: lo que comparten las rutas de la oferta, el recurso y el inventario.
import { type Cancellation, type Discount, type Offer, type OfferStatus, timeOf } from '@spaceglobal/contracts';
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';

interface OfferRow {
  id: string;
  title: string;
  conditions: string | null;
  price: { toFixed(places: number): string };
  minimumHours: number;
  cancellation: string;
  discountPercent: number | null;
  discountDays: number[];
  discountStart: number | null;
  discountDuration: number | null;
  status: string;
  version: number;
}

export function toDiscount(
  row: Pick<OfferRow, 'discountPercent' | 'discountDays' | 'discountStart' | 'discountDuration'>,
): Discount | null {
  const { discountPercent: percent, discountDays: days, discountStart: start, discountDuration: duration } = row;
  if (percent == null || start == null || duration == null) return null;
  return { percent, days: [...days].sort((a, b) => a - b), start: timeOf(start), durationMinutes: duration };
}

export const toOffer = (row: OfferRow): Offer => ({
  id: row.id,
  title: row.title,
  ...(row.conditions != null ? { conditions: row.conditions } : {}),
  price: { amount: row.price.toFixed(2), currency: 'USD' },
  minimumHours: row.minimumHours,
  cancellation: row.cancellation as Cancellation,
  ...(toDiscount(row) ? { discount: toDiscount(row)! } : {}),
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
