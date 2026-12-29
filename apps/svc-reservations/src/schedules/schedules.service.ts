// R3 T435: horario semanal (FR-010 a FR-012). Se guarda como se muestra, en horas del reloj del lugar. Guardar
// reemplaza los tramos, sobre la versión que la persona abrió.
import { Injectable } from '@nestjs/common';
import {
  longestStretch,
  minutesOf,
  normalizeRanges,
  ReservationProblemCode,
  type ResourceAccess,
  halfHoursBetween,
  isOpen,
  type Schedule,
  type ScheduleInput,
  type ScheduleRange,
  type ScheduleSummary,
  timeOf,
} from '@spaceglobal/contracts';
import { ProblemException } from '@spaceglobal/service-kit';
import { booked, pendingOf } from '../booking/blocking.js';
import { dbNow } from '../booking/booking-view.js';
import { lockResource } from '../booking/turns.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { toLocal } from './local-time.js';

async function rangesOf(db: PrismaService | PrismaTx, resourceId: string): Promise<ScheduleRange[]> {
  const rows = await db.weeklyRange.findMany({ where: { resourceId }, orderBy: [{ day: 'asc' }, { start: 'asc' }] });
  return rows.map((r) => ({ day: r.day, start: timeOf(r.start), durationMinutes: r.duration }));
}

const same = (a: ScheduleRange[], b: ScheduleRange[]) => JSON.stringify(a) === JSON.stringify(b);

@Injectable()
export class SchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  async get(resourceId: string, timeZone: string): Promise<Schedule> {
    // Versión y tramos de la misma foto de la base.
    return this.prisma.$transaction(
      async (tx) => {
        const header = await tx.schedule.findUnique({ where: { resourceId } });
        return { timeZone, ranges: await rangesOf(tx, resourceId), version: header?.version ?? 0 };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async replace(resourceId: string, userId: string, access: ResourceAccess, input: ScheduleInput): Promise<Schedule> {
    const ranges = normalizeRanges(input.ranges);
    const { timeZone } = access;
    return this.prisma.$transaction(async (tx) => {
      // El mismo turno que quien guarda un horario: nadie reserva sobre un horario a medio cambiar.
      await lockResource(tx, resourceId);
      // La fila del recurso, creada si falta y bloqueada: dos guardados a la vez van uno tras otro.
      await tx.schedule.createMany({ data: { resourceId, version: 0, updatedBy: userId }, skipDuplicates: true });
      const [row] = await tx.$queryRaw<Array<{ version: number }>>`
        SELECT version FROM reservas.horario WHERE recurso_id = ${resourceId}::uuid FOR UPDATE`;
      const version = row?.version ?? 0;
      const current = await rangesOf(tx, resourceId);
      // Repetir lo que ya quedó (se perdió la respuesta, u otra persona puso lo mismo) no es un choque.
      if (same(current, ranges) && version > 0) return { timeZone, ranges, version };
      if (version !== input.version) {
        throw new ProblemException({
          status: 409,
          code: ReservationProblemCode.VERSION_CONFLICT,
          title: 'El horario cambió mientras lo editabas',
          current: { timeZone, ranges: current, version },
        });
      }
      // R4: no se quita una hora reservada. El tiempo libre no necesita estar en el horario.
      const now = await dbNow(tx);
      const inTheWay = (await pendingOf(tx, resourceId, now)).filter((b) => {
        // Lo que ya pasó de una reserva en curso no estorba.
        const from = toLocal(b.startsAt > now ? b.startsAt : new Date(now.getTime() - (now.getTime() % 1_800_000)), timeZone);
        return halfHoursBetween(from, toLocal(b.endsAt, timeZone)).some((slot) => isOpen(current, slot) && !isOpen(ranges, slot));
      });
      if (inTheWay.length > 0) throw booked(inTheWay, timeZone);
      const minimum = access.published ? (access.minimumHours ?? 0) : 0;
      if (longestStretch(ranges) < minimum * 60) {
        throw new ProblemException({
          status: 422,
          code: ReservationProblemCode.MINIMUM_DOES_NOT_FIT,
          title: 'El mínimo de horas de la oferta publicada no cabe en este horario',
        });
      }
      await tx.weeklyRange.deleteMany({ where: { resourceId } });
      await tx.weeklyRange.createMany({
        data: ranges.map((r) => ({ resourceId, day: r.day, start: minutesOf(r.start), duration: r.durationMinutes })),
      });
      await tx.schedule.update({ where: { resourceId }, data: { version: version + 1, updatedBy: userId } });
      return { timeZone, ranges, version: version + 1 };
    });
  }

  async summary(resourceId: string): Promise<ScheduleSummary> {
    const ranges = await rangesOf(this.prisma, resourceId);
    return { ranges, longestMinutes: longestStretch(ranges) };
  }
}
