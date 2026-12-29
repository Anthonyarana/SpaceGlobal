// R4 fase 4A: ofertas inventadas y lo que hace falta para guardar un horario en las pruebas.
import { randomUUID } from 'node:crypto';
import { addMinutes, type BookableOffer, priceOf } from '@spaceglobal/contracts';
import type pg from 'pg';
import { toLocal } from '../src/schedules/local-time.js';
import type { startReservationsApp } from './reservations-app.js';

export type App = Awaited<ReturnType<typeof startReservationsApp>>;

/** Un día dentro de `days` días, en la zona. */
export const day = (days: number, timeZone = 'America/Guayaquil') =>
  toLocal(new Date(Date.now() + days * 86_400_000), timeZone).slice(0, 10);
export const nextDay = (date: string) => addMinutes(`${date}T00:00`, 1440).slice(0, 10);

export interface Options {
  /** `null` es un espacio. */
  units?: number | null;
  capacity?: number;
  timeZone?: string;
  price?: string;
  /** Tiempo libre del negocio, en minutos. */
  gap?: number;
  ranges?: Array<{ day: number; start: number; duration: number }>;
  offer?: Partial<BookableOffer>;
}

/** Una oferta que el catálogo da por reservable, con su horario (siempre abierto) y los ajustes de su negocio. */
export async function publish(t: App, db: pg.Client, options: Options = {}) {
  const { units = null, capacity = 10, timeZone = 'America/Guayaquil', price = '10.00', gap = 0 } = options;
  const business = t.business();
  const isSpace = units === null;
  const unitIds = Array.from({ length: units ?? 1 }, () => randomUUID());
  const offer: BookableOffer = {
    offerId: randomUUID(),
    resourceId: randomUUID(),
    companyId: business.companyId,
    establishmentId: randomUUID(),
    title: 'Sala de pruebas',
    price,
    discount: null,
    minimumHours: 1,
    cancellation: 'FLEXIBLE',
    conditions: 'Dejar todo en orden.',
    isSpace,
    unitIds,
    total: isSpace ? capacity : unitIds.length,
    country: 'EC',
    timeZone,
    ...options.offer,
  };
  t.catalog.offers.set(offer.offerId, offer);
  const ranges = options.ranges ?? [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, start: 0, duration: 1440 }));
  await db.query('INSERT INTO reservas.horario (recurso_id, version, actualizado_por) VALUES ($1, 1, $2)', [
    offer.resourceId,
    business.admin.userId,
  ]);
  for (const range of ranges) {
    await db.query('INSERT INTO reservas.horario_semanal VALUES ($1, $2, $3, $4)', [
      offer.resourceId,
      range.day,
      range.start,
      range.duration,
    ]);
  }
  if (gap > 0) {
    await db.query(
      `INSERT INTO reservas.ajuste_negocio (empresa_id, anticipacion_horas, tiempo_libre_minutos, version, actualizado_por)
       VALUES ($1, 24, $2, 1, $3)`,
      [business.companyId, gap, business.admin.userId],
    );
  }

  /** Lo que envía el navegador para guardar de `from` a `to`, horas del día `date`. */
  const request = (date: string, from: string, to: string, quantity = 1, extra: object = {}) => {
    const start = `${date}T${from}`;
    const end = to <= from ? `${nextDay(date)}T${to}` : `${date}T${to}`;
    const { total } = priceOf({
      price: offer.price,
      discount: offer.discount,
      units: offer.isSpace ? 1 : quantity,
      from: start,
      to: end,
    });
    return { id: randomUUID(), offerId: offer.offerId, from: start, to: end, quantity, expectedTotal: total, ...extra };
  };
  return { business, offer, request };
}

/** Lo guardado de un recurso: cada reserva con las unidades que se llevó. */
export async function stored(db: pg.Client, resourceId: string) {
  const { rows } = await db.query<{ id: string; estado: string; unidades: string[]; activas: number }>(
    `SELECT r.id, r.estado, array_agg(a.unidad_id::text ORDER BY a.unidad_id) AS unidades,
            count(*) FILTER (WHERE a.activa)::int AS activas
       FROM reservas.reserva r JOIN reservas.asignacion_recurso a ON a.reserva_id = r.id
      WHERE r.recurso_id = $1 GROUP BY r.id ORDER BY r.creada_en, r.id`,
    [resourceId],
  );
  return rows;
}

export const history = async (db: pg.Client, bookingId: string) =>
  (await db.query<{ estado: string }>('SELECT estado FROM reservas.reserva_historial WHERE reserva_id = $1 ORDER BY en', [bookingId]))
    .rows.map((r) => r.estado);

/** Adelanta el vencimiento, como si hubieran pasado los 15 minutos. */
export const expire = (db: pg.Client, bookingId: string) =>
  db.query(`UPDATE reservas.reserva SET vence_en = clock_timestamp() - interval '1 second' WHERE id = $1`, [bookingId]);
