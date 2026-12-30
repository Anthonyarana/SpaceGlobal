// R4 T512 (FR-002 a FR-004): qué medias horas de un periodo se pueden usar. Horario, bloqueos, anticipación y 90 días,
// cada recurso en la zona de su lugar. Desde la fase 4A, también lo reservado y lo guardado que no ha vencido, con el
// tiempo libre del negocio por delante y por detrás.
import { Injectable } from '@nestjs/common';
import {
  type Availability,
  type AvailabilityQuery,
  BOOKING_DAYS_MAX,
  halfHoursBetween,
  isOpen,
  SLOT_MINUTES,
  type SlotReason,
  timeOf,
} from '@spaceglobal/contracts';
import { ProblemException } from '@spaceglobal/service-kit';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { toInstant, toLocal } from '../schedules/local-time.js';
import { DEFAULT_SETTINGS } from './settings.service.js';

const knownZone = (timeZone: string) => {
  try {
    toLocal(new Date(0), timeZone);
    return true;
  } catch {
    return false;
  }
};

/** El tiempo libre más largo que un negocio puede pedir, en minutos. */
const GAP_MAX = 120;

interface Taken {
  resourceId: string;
  startsAt: Date;
  /** El fin con el tiempo libre que tenía al reservarse. */
  until: Date;
  unitIds: string[];
}

/** Lo reservado, lo que se está pagando y lo guardado sin vencer. Vence según el reloj de la base, aunque el barrido no haya pasado. */
function takenIn(
  db: PrismaService | PrismaTx,
  ids: string[],
  after: Date,
  before: Date,
  at: Date | null,
  holder: string | null,
) {
  return db.$queryRaw<Taken[]>`
    SELECT r.recurso_id AS "resourceId", r.inicio AS "startsAt",
           r.fin + make_interval(mins => r.tiempo_libre_minutos::int) AS "until",
           array_agg(a.unidad_id::text ORDER BY a.unidad_id) AS "unitIds"
      FROM reservas.reserva r
      JOIN reservas.asignacion_recurso a ON a.reserva_id = r.id AND a.activa
     WHERE r.recurso_id = ANY(${ids}::uuid[])
       AND (r.estado <> 'HELD' OR r.pago_desde IS NOT NULL
            OR r.vence_en > COALESCE(${at?.toISOString() ?? null}::timestamptz, clock_timestamp()))
       AND NOT (r.estado = 'HELD' AND r.usuario_id IS NOT DISTINCT FROM ${holder}::uuid)
       AND r.inicio < ${before.toISOString()}::timestamptz AND r.fin > ${after.toISOString()}::timestamptz
     GROUP BY r.id`;
}

@Injectable()
export class AvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  async of(query: AvailabilityQuery): Promise<Availability> {
    return { resources: (await this.read(query)).resources };
  }

  /**
   * Igual que `of`, dentro de una transacción si se da, con el tiempo libre de cada negocio. `at` es el momento con el que
   * se decide si algo guardado venció. Lo que `holder` tiene guardado no se cuenta.
   */
  async read(
    { resources, from, to }: AvailabilityQuery,
    db: PrismaService | PrismaTx = this.prisma,
    at: Date | null = null,
    holder: string | null = null,
  ): Promise<Availability & { gaps: number[] }> {
    if (!resources.every((r) => knownZone(r.timeZone))) {
      throw new ProblemException({ status: 400, code: 'VALIDATION_FAILED', title: 'Zona horaria desconocida' });
    }
    const ids = resources.map((r) => r.resourceId);
    const starts = resources.map((r) => toInstant(from, r.timeZone).getTime());
    const ends = resources.map((r) => toInstant(to, r.timeZone).getTime());
    // Una tras otra: dentro de una transacción hay una sola conexión.
    const ranges = await db.weeklyRange.findMany({ where: { resourceId: { in: ids } } });
    const settings = await db.businessSettings.findMany({ where: { companyId: { in: resources.map((r) => r.companyId) } } });
    const blocks = await db.block.findMany({
      where: {
        resourceId: { in: ids },
        cancelledAt: null,
        startsAt: { lt: new Date(Math.max(...ends)) },
        endsAt: { gt: new Date(Math.min(...starts)) },
      },
      include: { units: { select: { unitId: true } } },
    });
    const margin = GAP_MAX * 60_000;
    const taken = await takenIn(db, ids, new Date(Math.min(...starts) - margin), new Date(Math.max(...ends) + margin), at, holder);
    const gaps = resources.map(
      (r) => settings.find((s) => s.companyId === r.companyId)?.gapMinutes ?? DEFAULT_SETTINGS.gapMinutes,
    );
    const now = Date.now();
    const latest = now + BOOKING_DAYS_MAX * 86_400_000;
    const wanted = halfHoursBetween(from, to);

    return {
      gaps,
      resources: resources.map(({ resourceId, companyId, timeZone }, i) => {
        const week = ranges
          .filter((r) => r.resourceId === resourceId)
          .map((r) => ({ day: r.day, start: timeOf(r.start), durationMinutes: r.duration }));
        const notice = settings.find((s) => s.companyId === companyId)?.noticeHours ?? DEFAULT_SETTINGS.noticeHours;
        const own = blocks.filter(
          (b) => b.resourceId === resourceId && b.startsAt.getTime() < ends[i]! && b.endsAt.getTime() > starts[i]!,
        );
        const whole = own.filter((b) => b.units.length === 0);
        const slots = wanted.flatMap((start) => {
          if (!isOpen(week, start)) return [];
          const instant = toInstant(start, timeZone);
          // Donde el reloj salta hacia delante, esa media hora no existe.
          if (toLocal(instant, timeZone) !== start) return [];
          const at = instant.getTime();
          const until = at + SLOT_MINUTES * 60_000;
          const reason: SlotReason | undefined = whole.some((b) => b.startsAt.getTime() < until && b.endsAt.getTime() > at)
            ? 'BLOCKED'
            : at < now + notice * 3600_000
              ? 'TOO_SOON'
              : at > latest
                ? 'TOO_FAR'
                : undefined;
          return [{ start, ...(reason ? { reason } : {}) }];
        });
        // Lo reservado ocupa también su tiempo libre; delante, el que necesitaría quien termine justo antes. El mismo
        // cruce que impide la base. Los bloqueos no llevan tiempo libre.
        const gap = gaps[i]! * 60_000;
        const booked = taken
          .filter((t) => t.resourceId === resourceId)
          .map((t) => ({ startsAt: new Date(t.startsAt.getTime() - gap), endsAt: t.until, unitIds: t.unitIds }))
          .filter((t) => t.startsAt.getTime() < ends[i]! && t.endsAt.getTime() > starts[i]!);
        const busy = [
          ...own
            .filter((b) => b.units.length > 0)
            .map((b) => ({ startsAt: b.startsAt, endsAt: b.endsAt, unitIds: b.units.map((u) => u.unitId) })),
          ...booked,
        ].map((b) => ({ from: toLocal(b.startsAt, timeZone), to: toLocal(b.endsAt, timeZone), unitIds: b.unitIds }));
        return { resourceId, slots, busy };
      }),
    };
  }
}
