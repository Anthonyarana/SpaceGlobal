// R4 (FR-001 a FR-004, FR-011): qué se puede reservar en un periodo. La usan la cuadrícula, la cotización, la búsqueda
// con fecha y el guardado, para que lo que sale libre se pueda guardar.
import { MINIMUM_HOURS_MAX } from '../catalog/offer.js';
import type { QuoteReason } from '../catalog/public.js';
import type { Availability } from './availability.js';
import { halfHoursBetween, SLOT_MINUTES } from './local.js';

export type ResourceSchedule = Availability['resources'][number];

/** Lo que hace falta saber de una oferta para decirlo. */
export interface Bookable {
  minimumHours: number;
  isSpace: boolean;
  /**
   * Lo que se puede apartar, en el orden en que se toma: las unidades que se ofrecen o, en lo que no tiene código, sus
   * lugares (un espacio tiene uno).
   */
  unitIds: ReadonlySet<string>;
  /** Personas en un espacio; unidades ofrecidas o quienes atienden a la vez en lo demás. */
  total: number;
}

/**
 * Los lugares de lo que no tiene código (un espacio, un servicio, el personal): ids fijos a partir del recurso, para que la
 * base impida apartar dos veces el mismo. No son unidades del inventario.
 */
export const placeIds = (resourceId: string, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `${resourceId.toLowerCase().slice(0, 32)}${(i + 1).toString(16).padStart(4, '0')}`);

/**
 * Las que están libres de principio a fin. Una reserva se lleva las mismas unidades todo el periodo: no vale una libre la
 * primera hora y otra la segunda.
 */
export function freeUnits(found: ResourceSchedule, { unitIds }: Bookable, from: string, to: string): string[] {
  const busy = new Set(found.busy.filter((b) => b.from < to && b.to > from).flatMap((b) => b.unitIds));
  return [...unitIds].filter((id) => !busy.has(id));
}

/** La primera regla que no se cumple, o `null` si se puede reservar. */
export function broken(offer: Bookable, found: ResourceSchedule, from: string, to: string, wanted: number): QuoteReason | null {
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
  return blocked || freeUnits(found, offer, from, to).length < need ? 'TAKEN' : null;
}
