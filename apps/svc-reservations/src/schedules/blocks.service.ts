// R3 T435: bloqueos (FR-006, FR-010 a FR-012). Se escriben en hora del lugar y se guardan como instantes. El id lo crea
// el navegador: repetir el envío confirma el mismo bloqueo. No se borran: se anulan.
import { Injectable } from '@nestjs/common';
import {
  type Block,
  type BlockInput,
  type BlockList,
  BLOCKS_MAX,
  type BlockType,
  ReservationProblemCode,
  type ResourceAccess,
} from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { UUID } from '../access/resource-access.guard.js';
import { booked, pendingOf } from '../booking/blocking.js';
import { dbNow } from '../booking/booking-view.js';
import { isCrossing, lockResource } from '../booking/turns.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { toInstant, toLocal } from './local-time.js';

interface Row {
  id: string;
  resourceId: string;
  startsAt: Date;
  endsAt: Date;
  type: string;
  cancelledAt: Date | null;
}

const WITH_UNITS = { units: { orderBy: { unitId: 'asc' as const } } };
const unprocessable = (code: string, title: string) => new ProblemException({ status: 422, code, title });

const toBlock = (row: Row, unitCount: number, timeZone: string): Block => ({
  id: row.id,
  from: toLocal(row.startsAt, timeZone),
  to: toLocal(row.endsAt, timeZone),
  type: row.type as BlockType,
  unitCount,
});

/** El bloqueo que ya se guardó con ese id, si es el mismo que se envía; `null` si no hay ninguno. */
async function repeated(
  db: PrismaService | PrismaTx,
  resourceId: string,
  input: BlockInput,
  timeZone: string,
): Promise<Block | null> {
  const row = await db.block.findUnique({ where: { id: input.id }, include: WITH_UNITS });
  if (!row) return null;
  if (row.resourceId !== resourceId) throw Problems.notFound();
  const units = [...new Set(input.unitIds.map((id) => id.toLowerCase()))].sort();
  const same =
    row.cancelledAt === null &&
    row.type === input.type &&
    row.startsAt.getTime() === toInstant(input.from, timeZone).getTime() &&
    row.endsAt.getTime() === toInstant(input.to, timeZone).getTime() &&
    row.units.map((u) => u.unitId).join() === units.join();
  if (!same) {
    throw new ProblemException({
      status: 409,
      code: ReservationProblemCode.BLOCK_MISMATCH,
      title: 'Ese envío ya se guardó con otros datos o se anuló',
    });
  }
  return toBlock(row, row.units.length, timeZone);
}

@Injectable()
export class BlocksService {
  constructor(private readonly prisma: PrismaService) {}

  /** Los que no han terminado, por fecha de inicio. Las unidades solo se cuentan: traerlas todas agota la memoria. */
  async list(resourceId: string, timeZone: string): Promise<BlockList> {
    const rows = await this.prisma.block.findMany({
      where: { resourceId, cancelledAt: null, endsAt: { gt: new Date() } },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      include: { _count: { select: { units: true } } },
    });
    return { timeZone, items: rows.map((r) => toBlock(r, r._count.units, timeZone)) };
  }

  async create(resourceId: string, userId: string, access: ResourceAccess, input: BlockInput): Promise<Block> {
    const { timeZone } = access;
    // Antes de comprobar nada: repetir un envío sin respuesta lo confirma aunque ya no cumpla.
    const before = await repeated(this.prisma, resourceId, input, timeZone);
    if (before) return before;
    const startsAt = toInstant(input.from, timeZone);
    const endsAt = toInstant(input.to, timeZone);
    if (endsAt <= startsAt) {
      throw unprocessable(ReservationProblemCode.END_BEFORE_START, 'El bloqueo termina antes de empezar');
    }
    if (endsAt <= new Date()) throw unprocessable(ReservationProblemCode.BLOCK_IN_THE_PAST, 'Ese periodo ya pasó');
    const unitIds = [...new Set(input.unitIds.map((id) => id.toLowerCase()))];
    const own = new Set(access.unitIds.map((id) => id.toLowerCase()));
    if (unitIds.some((id) => !own.has(id))) {
      throw unprocessable(ReservationProblemCode.UNIT_NOT_IN_RESOURCE, 'Alguna unidad no es de este recurso');
    }
    const saving = this.prisma.$transaction(async (tx) => {
      // Uno a la vez por recurso: así el tope se cumple y dos envíos iguales no chocan.
      await lockResource(tx, resourceId);
      const meanwhile = await repeated(tx, resourceId, input, timeZone);
      if (meanwhile) return meanwhile;
      const active = await tx.block.count({ where: { resourceId, cancelledAt: null, endsAt: { gt: new Date() } } });
      if (active >= BLOCKS_MAX) {
        throw unprocessable(ReservationProblemCode.BLOCK_LIMIT, `No más de ${BLOCKS_MAX} bloqueos sin terminar`);
      }
      const period = { from: startsAt, to: endsAt, unitIds };
      const inTheWay = await pendingOf(tx, resourceId, await dbNow(tx), period);
      if (inTheWay.length > 0) throw booked(inTheWay, timeZone);
      const row = await tx.block.create({
        data: { id: input.id, resourceId, startsAt, endsAt, type: input.type, createdBy: userId },
      });
      if (unitIds.length > 0) {
        await tx.blockUnit.createMany({ data: unitIds.map((unitId) => ({ blockId: row.id, unitId })) });
      }
      // Por si algo se saltó el turno: la base comprueba aquí que no haya una reserva, antes de confirmar.
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      return toBlock(row, unitIds.length, timeZone);
    });
    return saving.catch(async (error: unknown) => {
      if (!isCrossing(error)) throw error;
      const period = { from: startsAt, to: endsAt, unitIds };
      const inTheWay = await this.prisma.$transaction(async (tx) => pendingOf(tx, resourceId, await dbNow(tx), period));
      // Lo que estorbaba acaba de soltarse: que lo intente otra vez.
      if (inTheWay.length === 0) throw Problems.unavailable();
      throw booked(inTheWay, timeZone);
    });
  }

  /** Anularlo otra vez no es un error: puede que se perdiera la respuesta. */
  async cancel(resourceId: string, blockId: string, userId: string): Promise<void> {
    const found = UUID.test(blockId)
      ? await this.prisma.block.findFirst({ where: { id: blockId, resourceId }, select: { id: true } })
      : null;
    if (!found) throw Problems.notFound();
    await this.prisma.block.updateMany({
      where: { id: blockId, cancelledAt: null },
      data: { cancelledBy: userId, cancelledAt: new Date() },
    });
  }
}
