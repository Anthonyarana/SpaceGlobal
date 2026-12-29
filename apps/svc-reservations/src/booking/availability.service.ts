// R4 T512 (FR-002 a FR-004): qué medias horas de un periodo se pueden usar. Horario, bloqueos, anticipación y 90 días,
// cada recurso en la zona de su lugar. Las reservas entran en la fase 4A; entonces también el tiempo libre.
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
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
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

@Injectable()
export class AvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  async of({ resources, from, to }: AvailabilityQuery): Promise<Availability> {
    if (!resources.every((r) => knownZone(r.timeZone))) {
      throw new ProblemException({ status: 400, code: 'VALIDATION_FAILED', title: 'Zona horaria desconocida' });
    }
    const ids = resources.map((r) => r.resourceId);
    const starts = resources.map((r) => toInstant(from, r.timeZone).getTime());
    const ends = resources.map((r) => toInstant(to, r.timeZone).getTime());
    const [ranges, settings, blocks] = await Promise.all([
      this.prisma.weeklyRange.findMany({ where: { resourceId: { in: ids } } }),
      this.prisma.businessSettings.findMany({ where: { companyId: { in: resources.map((r) => r.companyId) } } }),
      this.prisma.block.findMany({
        where: {
          resourceId: { in: ids },
          cancelledAt: null,
          startsAt: { lt: new Date(Math.max(...ends)) },
          endsAt: { gt: new Date(Math.min(...starts)) },
        },
        include: { units: { select: { unitId: true } } },
      }),
    ]);
    const now = Date.now();
    const latest = now + BOOKING_DAYS_MAX * 86_400_000;
    const wanted = halfHoursBetween(from, to);

    return {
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
        const busy = own
          .filter((b) => b.units.length > 0)
          .map((b) => ({
            from: toLocal(b.startsAt, timeZone),
            to: toLocal(b.endsAt, timeZone),
            unitIds: b.units.map((u) => u.unitId),
          }));
        return { resourceId, slots, busy };
      }),
    };
  }
}
