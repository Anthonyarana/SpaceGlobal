// R4 (FR-001 a FR-004): qué se puede reservar en un periodo. La usan la cotización de la ficha y la búsqueda con fecha,
// para que lo que sale al buscar se cotice igual.
import {
  type Availability,
  halfHoursBetween,
  MINIMUM_HOURS_MAX,
  type QuoteReason,
  SLOT_MINUTES,
} from '@spaceglobal/contracts';

export type Schedule = Availability['resources'][number];

/** Lo que hace falta saber de una oferta para decirlo. */
export interface Bookable {
  minimumHours: number;
  isSpace: boolean;
  /** Las unidades que se ofrecen; `null` si la cantidad no se cuenta por unidades. */
  unitIds: ReadonlySet<string> | null;
  /** Personas en un espacio; unidades ofrecidas o quienes atienden a la vez en lo demás. */
  total: number;
}

/**
 * Cuántas de las que se ofrecen están libres de principio a fin. Una reserva se lleva las mismas unidades todo el
 * periodo: no vale una libre la primera hora y otra la segunda.
 */
export function freeBetween(found: Schedule, { unitIds, total }: Bookable, from: string, to: string): number {
  if (!unitIds) return total;
  const busy = new Set(
    found.busy.filter((b) => b.from < to && b.to > from).flatMap((b) => b.unitIds.filter((id) => unitIds.has(id))),
  );
  return unitIds.size - busy.size;
}

/** La primera regla que no se cumple (FR-003, FR-004), o `null` si se puede reservar. */
export function broken(offer: Bookable, found: Schedule, from: string, to: string, wanted: number): QuoteReason | null {
  const slots = halfHoursBetween(from, to);
  const hours = (slots.length * SLOT_MINUTES) / 60;
  if (hours < offer.minimumHours) return 'MINIMUM_HOURS';
  if (hours > MINIMUM_HOURS_MAX) return 'MAXIMUM_HOURS';
  const open = new Map(found.slots.map((s) => [s.start, s.reason]));
  if (!slots.every((s) => open.has(s))) return 'CLOSED';
  // La anticipación y los 90 días son del comienzo.
  const first = open.get(from);
  if (first === 'TOO_SOON' || first === 'TOO_FAR') return first;
  if (wanted > offer.total) return 'QUANTITY';
  const need = offer.isSpace ? 1 : wanted;
  const blocked = slots.some((s) => open.get(s) === 'BLOCKED');
  return blocked || freeBetween(found, offer, from, to) < need ? 'TAKEN' : null;
}
