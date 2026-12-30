// R4 T534 (FR-011, FR-024): pasar lo apartado en unidades que dejan de estar a otras libres durante todo su periodo,
// contando el tiempo libre. O pasan todas, o ninguna. Con el turno del recurso ya tomado y lo vencido ya vencido.
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import type { Pending } from '../booking/blocking.js';

/** Cuántos intentos de acomodar antes de darse por vencido. */
const STEPS = 20_000;
/** Con más que esto por mover, no se prueban otras combinaciones: basta con acomodarlas una tras otra. */
const TRY_ALL_MAX = 500;

interface Assigned {
  bookingId: string;
  unitId: string;
  /** Lo apartado: el periodo reservado y el tiempo libre. */
  from: Date;
  to: Date;
  startsAt: Date;
  endsAt: Date;
  quantity: number;
  timeZone: string;
}

const overlaps = (a: { from: Date; to: Date }, b: { from: Date; to: Date }) => a.from < b.to && b.from < a.to;

export type Reassigned = { moves: Array<{ move: Assigned; to: string }> } | { inTheWay: Pending[] };

/**
 * `gone` dice si una unidad deja de estar; `targets` son las que quedan. No cambia nada: dice cómo quedaría, o qué
 * reservas no tienen a dónde pasar.
 */
export async function plan(
  tx: PrismaTx,
  resourceId: string,
  at: Date,
  gone: (unitId: string) => boolean,
  targets: string[],
): Promise<Reassigned> {
  const rows = await tx.$queryRaw<Assigned[]>`
    SELECT a.reserva_id AS "bookingId", a.unidad_id::text AS "unitId", lower(a.periodo) AS "from", upper(a.periodo) AS "to",
           r.inicio AS "startsAt", r.fin AS "endsAt", r.cantidad AS quantity, r.zona_horaria AS "timeZone"
      FROM reservas.asignacion_recurso a JOIN reservas.reserva r ON r.id = a.reserva_id
     WHERE a.recurso_id = ${resourceId}::uuid AND a.activa AND upper(a.periodo) > ${at}
     ORDER BY r.inicio, r.id, a.unidad_id`;
  // Lo terminado no se mueve, aunque su tiempo libre siga ocupando.
  const displaced = rows.filter((r) => gone(r.unitId) && r.endsAt > at);
  if (displaced.length === 0) return { moves: [] };

  const blocks = await tx.block.findMany({
    where: { resourceId, cancelledAt: null, endsAt: { gt: at } },
    select: { startsAt: true, endsAt: true, units: { select: { unitId: true } } },
  });
  // Lo de cada unidad por separado: con cientos de unidades y miles de reservas, mirarlas todas cada vez dejaría el
  // servicio parado para todos.
  const byUnit = new Map<string, Assigned[]>();
  for (const row of rows) {
    const same = byUnit.get(row.unitId);
    if (same) same.push(row);
    else byUnit.set(row.unitId, [row]);
  }
  const blocked = blocks.map((b) => ({ from: b.startsAt, to: b.endsAt, units: new Set(b.units.map((u) => u.unitId)) }));
  // Los bloqueos no cuentan el tiempo libre: se comparan con lo reservado.
  const unitsFor = (move: Assigned) => {
    const inTheWay = blocked.filter((b) => overlaps(b, { from: move.startsAt, to: move.endsAt }));
    if (inTheWay.some((b) => b.units.size === 0)) return [];
    return targets.filter(
      (unitId) =>
        !(byUnit.get(unitId) ?? []).some((other) => overlaps(other, move)) && !inTheWay.some((b) => b.units.has(unitId)),
    );
  };
  // Primero las que menos opciones tienen.
  const options = displaced.map((move) => ({ move, units: unitsFor(move) })).sort((a, b) => a.units.length - b.units.length);

  let taken = new Map<string, Assigned[]>();
  const open = (move: Assigned, unitId: string) => !(taken.get(unitId) ?? []).some((other) => overlaps(other, move));
  const take = (move: Assigned, unitId: string) => {
    const same = taken.get(unitId);
    if (same) same.push(move);
    else taken.set(unitId, [move]);
  };

  // Una tras otra: casi siempre basta.
  const moves: Array<{ move: Assigned; to: string }> = [];
  const left = new Map<string, Pending>();
  for (const { move, units } of options) {
    const unitId = units.find((u) => open(move, u));
    if (unitId) {
      take(move, unitId);
      moves.push({ move, to: unitId });
    } else {
      const { bookingId: id, startsAt, endsAt, quantity, timeZone } = move;
      left.set(id, { id, startsAt, endsAt, quantity, timeZone });
    }
  }
  if (left.size === 0) return { moves };

  // Si alguna se queda fuera, puede que quepa cambiando de sitio a otra.
  if (options.length <= TRY_ALL_MAX && options.every((o) => o.units.length > 0)) {
    taken = new Map();
    const chosen: Array<{ move: Assigned; to: string }> = [];
    let steps = STEPS;
    const place = (i: number): boolean => {
      const option = options[i];
      if (!option) return true;
      for (const unitId of option.units) {
        if (!open(option.move, unitId)) continue;
        if ((steps -= 1) < 0) return false;
        take(option.move, unitId);
        chosen.push({ move: option.move, to: unitId });
        if (place(i + 1)) return true;
        taken.get(unitId)!.pop();
        chosen.pop();
      }
      return false;
    };
    if (place(0)) return { moves: chosen };
  }
  // Las que estorban son las que se quedaron fuera.
  return { inTheWay: [...left.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()) };
}

/** Lo decidido, de una vez, y en cada reserva movida queda escrito en su historial. */
export async function apply(tx: PrismaTx, moves: Array<{ move: Assigned; to: string }>): Promise<void> {
  if (moves.length === 0) return;
  const bookings = moves.map((m) => m.move.bookingId);
  const from = moves.map((m) => m.move.unitId);
  const to = moves.map((m) => m.to);
  // Primero se sueltan todas: la base no deja dos activas sobre la misma unidad ni un momento.
  await tx.$executeRaw`
    UPDATE reservas.asignacion_recurso a SET activa = false
      FROM unnest(${bookings}::uuid[], ${from}::uuid[]) AS m(reserva, unidad)
     WHERE a.reserva_id = m.reserva AND a.unidad_id = m.unidad`;
  // Si ya había tenido esa unidad, su fila vuelve a apartar.
  await tx.$executeRaw`
    INSERT INTO reservas.asignacion_recurso (reserva_id, recurso_id, unidad_id, periodo)
    SELECT a.reserva_id, a.recurso_id, m.nueva, a.periodo
      FROM unnest(${bookings}::uuid[], ${from}::uuid[], ${to}::uuid[]) AS m(reserva, unidad, nueva)
      JOIN reservas.asignacion_recurso a ON a.reserva_id = m.reserva AND a.unidad_id = m.unidad
    ON CONFLICT (reserva_id, unidad_id) DO UPDATE SET activa = true`;
  await tx.bookingHistory.createMany({
    data: [...new Set(bookings)].map((bookingId) => ({ bookingId, status: 'REASSIGNED', by: 'BUSINESS' })),
  });
}
