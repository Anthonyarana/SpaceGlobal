// R4 T534 (FR-011, FR-024): pasar lo apartado en unidades que dejan de estar a otras libres durante todo su periodo,
// contando el tiempo libre. O pasan todas, o ninguna. Con el turno del recurso ya tomado y lo vencido ya vencido.
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import type { Pending } from '../booking/blocking.js';

/** Cuántos intentos de acomodar antes de darse por vencido. Con lo que cabe en un recurso sobra. */
const STEPS = 20_000;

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
  const free = (d: Assigned, unitId: string) =>
    !rows.some((r) => r.unitId === unitId && overlaps(r, d)) &&
    !blocks.some(
      (b) =>
        overlaps({ from: b.startsAt, to: b.endsAt }, { from: d.startsAt, to: d.endsAt }) &&
        (b.units.length === 0 || b.units.some((u) => u.unitId === unitId)),
    );
  // Primero las que menos opciones tienen.
  const options = displaced
    .map((move) => ({ move, units: targets.filter((unitId) => free(move, unitId)) }))
    .sort((a, b) => a.units.length - b.units.length);

  const taken = new Map<string, Assigned[]>();
  const open = (move: Assigned, unitId: string) => !(taken.get(unitId) ?? []).some((other) => overlaps(other, move));
  const chosen: Array<{ move: Assigned; to: string }> = [];
  let steps = STEPS;
  const place = (i: number): boolean => {
    const option = options[i];
    if (!option) return true;
    for (const unitId of option.units) {
      if (!open(option.move, unitId)) continue;
      if ((steps -= 1) < 0) return false;
      taken.set(unitId, [...(taken.get(unitId) ?? []), option.move]);
      chosen.push({ move: option.move, to: unitId });
      if (place(i + 1)) return true;
      taken.get(unitId)!.pop();
      chosen.pop();
    }
    return false;
  };
  if (options.every((o) => o.units.length > 0) && place(0)) return { moves: chosen };

  // Cuáles estorban: las que se quedan fuera acomodando una tras otra.
  taken.clear();
  const left = new Map<string, Pending>();
  for (const { move, units } of options) {
    const unitId = units.find((u) => open(move, u));
    if (unitId) taken.set(unitId, [...(taken.get(unitId) ?? []), move]);
    else {
      const { bookingId: id, startsAt, endsAt, quantity, timeZone } = move;
      left.set(id, { id, startsAt, endsAt, quantity, timeZone });
    }
  }
  return { inTheWay: [...left.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()) };
}

/** Lo decidido, y en cada reserva movida queda escrito en su historial. */
export async function apply(tx: PrismaTx, moves: Array<{ move: Assigned; to: string }>): Promise<void> {
  // Primero se sueltan todas: la base no deja dos activas sobre la misma unidad ni un momento.
  for (const { move } of moves) {
    await tx.$executeRaw`UPDATE reservas.asignacion_recurso SET activa = false
      WHERE reserva_id = ${move.bookingId}::uuid AND unidad_id = ${move.unitId}::uuid`;
  }
  for (const { move, to } of moves) {
    // Si ya había tenido esa unidad, su fila vuelve a apartar.
    await tx.$executeRaw`
      INSERT INTO reservas.asignacion_recurso (reserva_id, recurso_id, unidad_id, periodo)
      SELECT reserva_id, recurso_id, ${to}::uuid, periodo FROM reservas.asignacion_recurso
       WHERE reserva_id = ${move.bookingId}::uuid AND unidad_id = ${move.unitId}::uuid
      ON CONFLICT (reserva_id, unidad_id) DO UPDATE SET activa = true`;
  }
  if (moves.length === 0) return;
  await tx.bookingHistory.createMany({
    data: [...new Set(moves.map((m) => m.move.bookingId))].map((bookingId) => ({ bookingId, status: 'REASSIGNED' })),
  });
}
