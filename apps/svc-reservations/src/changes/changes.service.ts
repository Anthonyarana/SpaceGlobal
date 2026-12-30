// R4 T534 (FR-024, plan §3): el permiso antes de cambiar. Reservas toma el turno para sí, mira lo reservado sin terminar
// y, si nada estorba, veda guardar en ese ámbito 60 s mientras el otro servicio guarda su cambio. Nunca queda una
// transacción abierta esperando a nadie: pedir y terminar son dos llamadas.
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  CHANGE_PREPARE_MS,
  CHANGE_VETO_SECONDS,
  type ChangeFinish,
  type ChangeRequest,
  placeIds,
  ReservationProblemCode,
} from '@spaceglobal/contracts';
import { ProblemException } from '@spaceglobal/service-kit';
import { booked, pendingOf } from '../booking/blocking.js';
import { dbNow } from '../booking/booking-view.js';
import { expireOverdue } from '../booking/holds.service.js';
import { lockCompany, lockEstablishment, lockResource } from '../booking/turns.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { apply, plan } from './reassign.js';

/** Hay otro cambio en curso, o pasó uno desde que se leyó: el que pide vuelve a leer y a pedir. */
const busy = () =>
  new ProblemException({ status: 503, code: ReservationProblemCode.CHANGE_BUSY, title: 'Hay otro cambio en curso' });

const lower = (ids: string[]) => new Set(ids.map((id) => id.toLowerCase()));

@Injectable()
export class ChangesService {
  constructor(private readonly prisma: PrismaService) {}

  /** La versión de un recurso, para leer los datos después. Con un cambio en curso, todavía no. */
  async version(resourceId: string): Promise<number> {
    const row = await this.prisma.control.findUnique({ where: { scopeId: resourceId } });
    if (row?.closedUntil && row.closedUntil > (await dbNow(this.prisma))) throw busy();
    return row?.version ?? 0;
  }

  prepare(request: ChangeRequest): Promise<string> {
    const scope = request.scope;
    const [scopeId, lock] =
      'resourceId' in scope
        ? [scope.resourceId, lockResource]
        : 'establishmentId' in scope
          ? [scope.establishmentId, lockEstablishment]
          : [scope.companyId, lockCompany];
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, scopeId);
      const now = await dbNow(tx);
      const current = await tx.control.findUnique({ where: { scopeId } });
      // Un cambio a la vez, y nada leído antes de otro cambio. La suspensión nunca se rechaza.
      if (request.kind !== 'SUSPEND' && current?.closedUntil && current.closedUntil > now) throw busy();
      if ('seenVersion' in request && (current?.version ?? 0) !== request.seenVersion) throw busy();

      await this.check(tx, request, now);

      const changeId = randomUUID();
      const veto = { changeId, changedAt: now, closedUntil: new Date(now.getTime() + CHANGE_VETO_SECONDS * 1000) };
      await tx.control.upsert({
        where: { scopeId },
        create: { scopeId, version: 1, ...veto },
        update: { version: { increment: 1 }, ...veto },
      });
      return changeId;
    }, { timeout: CHANGE_PREPARE_MS });
  }

  /** Repetido, o cuando ya hay otro permiso en curso, no cambia nada. */
  async finish({ changeId }: ChangeFinish): Promise<void> {
    await this.prisma.control.updateMany({
      where: { changeId },
      data: { version: { increment: 1 }, closedUntil: null, changeId: null, changedAt: await dbNow(this.prisma) },
    });
  }

  /** Rechaza con lo que estorba; lo que puede pasar a otra unidad, pasa. */
  private async check(tx: PrismaTx, request: ChangeRequest, at: Date): Promise<void> {
    // Nada la estorba: lo reservado se anula al llegar el aviso (suspensions.service.ts).
    if (request.kind === 'SUSPEND') return;
    if (request.kind === 'DEACTIVATE' || request.kind === 'TIME_ZONE') {
      const found = await pendingOf(tx, request.scope, at);
      if (found.length > 0) throw booked(found);
      return;
    }
    const { resourceId } = request.scope;
    if (request.kind === 'UNITS_REMOVED' || request.kind === 'QUANTITY') {
      // Lo vencido que aún no se barrió no ocupa la unidad a la que se quiere pasar.
      await expireOverdue(tx, resourceId, at);
      let gone: (unitId: string) => boolean;
      let targets: string[];
      if (request.kind === 'QUANTITY') {
        targets = placeIds(resourceId, request.value);
        const kept = lower(targets);
        gone = (unitId) => !kept.has(unitId);
      } else {
        const removed = lower(request.unitIds);
        gone = (unitId) => removed.has(unitId);
        targets = [...lower(request.remainingUnitIds)].filter((id) => !removed.has(id));
      }
      const result = await plan(tx, resourceId, at, gone, targets);
      if ('inTheWay' in result) throw booked(result.inTheWay);
      await apply(tx, result.moves);
      return;
    }
    const found = await pendingOf(tx, resourceId, at);
    // En el aforo solo estorban las reservas de más personas de las que van a caber.
    const inTheWay = request.kind === 'CAPACITY' ? found.filter((b) => b.quantity > request.value) : found;
    if (inTheWay.length > 0) throw booked(inTheWay);
  }
}
