// R3 T428: movimientos de inventario (FR-005, FR-006, FR-042). Cada movimiento bloquea la fila del recurso, así dos a
// la vez no dejan existencias negativas ni usan la misma unidad. El historial solo se inserta.
import { Inject, Injectable } from '@nestjs/common';
import {
  addsUnits,
  type CatalogAccess,
  CatalogProblemCode,
  type ChangeRequest,
  hasUnits,
  HISTORY_CODES_MAX,
  HISTORY_PAGE_SIZE,
  type MovementDirection,
  type MovementInput,
  type MovementList,
  type MovementReason,
  type MovementResult,
  type MovementType,
  QUANTITY_MAX,
  type ResourceKind,
  type Stock,
} from '@spaceglobal/contracts';
import { ChangeBusy, ChangePermission, LOGGER, ProblemException, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { IdentityClient } from '../identity-client/identity-client.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { logChange } from '../offers/offer.js';
import { stockOf } from './stock.js';
import { createUnits, lockCodes, LONG_TRANSACTION } from './unit-codes.js';
import { UUID } from './uuid.js';

const conflict = (code: string, title: string, current?: unknown) =>
  new ProblemException({ status: 409, code, title, ...(current !== undefined ? { current } : {}) });
const unprocessable = (code: string, title: string) => new ProblemException({ status: 422, code, title });

/** Lo que hace falta para pedir permiso antes de quitar unidades. */
type Removal = Extract<ChangeRequest, { kind: 'UNITS_REMOVED' }>;

/** A donde llegan unidades (el destino, o el del recurso en una entrada) tiene que estar activo. */
function checkArrival(access: CatalogAccess, resource: Locked, input: MovementInput): void {
  const toId = input.toEstablishmentId ?? null;
  const arrival = toId ?? (addsUnits(input.type, input.direction) ? resource.establishmentId : null);
  if (arrival === null) return;
  const place = access.establishments.find((e) => e.establishmentId === arrival);
  if (toId !== null && !place) throw Problems.notFound();
  if (!place?.active) {
    throw unprocessable(CatalogProblemCode.ESTABLISHMENT_INACTIVE, 'El establecimiento está desactivado');
  }
}

/** De las elegidas, las que dejan de ofrecerse: las del establecimiento del recurso que no se quedan en él. */
const leaving = (resource: Locked, input: MovementInput, units: Array<{ id: string; establishmentId: string }>) =>
  addsUnits(input.type, input.direction) || input.toEstablishmentId === resource.establishmentId
    ? []
    : units.filter((u) => u.establishmentId === resource.establishmentId).map((u) => u.id);

interface Locked {
  id: string;
  establishmentId: string;
  kind: string;
  categoryCode: string;
}

/** La fila del recurso, bloqueada hasta terminar: los movimientos y los traslados del recurso van de uno en uno. */
async function lockResource(tx: PrismaTx, companyId: string, resourceId: string): Promise<Locked> {
  const rows = await tx.$queryRaw<Locked[]>`
    SELECT id, establecimiento_id AS "establishmentId", clase AS kind, categoria_codigo AS "categoryCode"
    FROM catalogo.recurso
    WHERE id = ${resourceId}::uuid AND empresa_id = ${companyId}::uuid AND archivado_en IS NULL
    FOR UPDATE`;
  if (!rows[0]) throw Problems.notFound();
  return rows[0];
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityClient,
    private readonly permission: ChangePermission,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async register(
    companyId: string,
    resourceId: string,
    userId: string,
    access: CatalogAccess,
    input: MovementInput,
  ): Promise<MovementResult> {
    if (!UUID.test(resourceId)) throw Problems.notFound();
    const save = (inTime: () => void, removal: Removal | null) =>
      this.prisma.$transaction(async (tx) => {
        // El turno del negocio primero, como al registrar un recurso: una entrada escribe códigos.
        if (addsUnits(input.type, input.direction)) await lockCodes(tx, companyId);
        const resource = await lockResource(tx, companyId, resourceId);
        const done = await this.alreadyDone(tx, companyId, resourceId, input);
        if (!done) await this.apply(tx, companyId, userId, access, resource, input, removal?.unitIds ?? []);
        const stock = await stockOf(tx, resource.id, resource.establishmentId);
        const owner = { companyId, resourceId: resource.id, userId };
        const result = { offerPaused: await this.afterStockChange(tx, owner, stock), stock };
        inTime();
        return result;
      }, LONG_TRANSACTION);
    try {
      // R4 (FR-024): si dejan de ofrecerse unidades, reservas pasa lo reservado a otras antes de que se vayan.
      return await this.permission.during(() => this.removal(companyId, resourceId, access, input), save);
    } catch (error) {
      // El mismo id a la vez en otro recurso: el que llega segundo se compara con lo que quedó.
      if ((error as { code?: unknown }).code !== 'P2002') throw error;
      if (!(await this.prisma.inventoryMovement.count({ where: { id: input.id } }))) throw error;
      return this.register(companyId, resourceId, userId, access, input);
    }
  }

  /**
   * Qué unidades dejarían de ofrecerse y cuáles quedarían, mirado sin abrir ninguna transacción. `null` si no se va
   * ninguna, o si el movimiento ya se hizo. Al guardar se vuelve a comprobar.
   */
  private async removal(
    companyId: string,
    resourceId: string,
    access: CatalogAccess,
    input: MovementInput,
  ): Promise<Removal | null> {
    if (addsUnits(input.type, input.direction)) return null;
    const read = () =>
      this.prisma.resource.findFirst({
        where: { id: resourceId, companyId, archivedAt: null },
        select: { id: true, establishmentId: true, kind: true, categoryCode: true },
      });
    const found = await read();
    // Lo que no existe o no lleva inventario lo dice el guardado.
    if (!found || !hasUnits(found.kind as ResourceKind)) return null;
    if (await this.prisma.inventoryMovement.count({ where: { id: input.id } })) return null;
    const seenVersion = await this.permission.version(resourceId);
    const resource = (await read()) ?? found;
    checkArrival(access, resource, input);
    const unitIds = leaving(resource, input, await this.pick(this.prisma, resource, input));
    if (unitIds.length === 0) return null;
    const gone = new Set(unitIds);
    const offered = await this.prisma.inventoryUnit.findMany({
      where: { resourceId, establishmentId: resource.establishmentId, removedAt: null },
      orderBy: { number: 'asc' },
      select: { id: true },
    });
    const remainingUnitIds = offered.flatMap((u) => (gone.has(u.id) ? [] : [u.id]));
    return { scope: { resourceId }, kind: 'UNITS_REMOVED', unitIds, remainingUnitIds, seenVersion };
  }

  /** Si este id ya se registró con los mismos datos. Con otros, avisa y no cambia nada. */
  private async alreadyDone(
    tx: PrismaTx,
    companyId: string,
    resourceId: string,
    input: MovementInput,
  ): Promise<boolean> {
    const found = await tx.inventoryMovement.findUnique({
      where: { id: input.id },
      include: { units: { select: { unitId: true } }, note: true },
    });
    if (!found) return false;
    // El de otro negocio no existe.
    if (found.companyId !== companyId) throw Problems.notFound();
    const chosen = input.unitIds !== undefined;
    const units = new Set(found.units.map((u) => u.unitId));
    const same =
      found.resourceId === resourceId &&
      found.type === input.type &&
      found.reason === input.reason &&
      found.direction === (input.direction ?? null) &&
      found.toId === (input.toEstablishmentId ?? null) &&
      found.chosen === chosen &&
      found.quantity === (input.unitIds?.length ?? input.quantity) &&
      (input.unitIds === undefined || input.unitIds.every((id) => units.has(id))) &&
      found.hasNote === (input.note !== undefined) &&
      // Si la nota ya se quitó, no queda con qué compararla.
      (found.note === null || found.note.text === input.note);
    if (!same) throw conflict(CatalogProblemCode.MOVEMENT_MISMATCH, 'Ese movimiento ya se registró con otros datos');
    return true;
  }

  private async apply(
    tx: PrismaTx,
    companyId: string,
    userId: string,
    access: CatalogAccess,
    resource: Locked,
    input: MovementInput,
    /** Las que reservas dio permiso para quitar. */
    allowed: string[],
  ): Promise<void> {
    if (!hasUnits(resource.kind as ResourceKind)) {
      throw unprocessable(CatalogProblemCode.NO_INVENTORY, 'Este recurso no lleva inventario');
    }
    const toId = input.toEstablishmentId ?? null;
    const added = addsUnits(input.type, input.direction);
    checkArrival(access, resource, input);
    let units: Array<{ id: string; establishmentId: string }>;
    if (added) {
      units = await this.add(tx, companyId, resource, input.quantity ?? 0);
    } else {
      units = await this.pick(tx, resource, input);
      if (toId !== null && units.some((u) => u.establishmentId === toId)) {
        throw unprocessable(CatalogProblemCode.SAME_ESTABLISHMENT, 'Ya están en ese establecimiento');
      }
    }
    // Entre que se preguntó y ahora cambió qué se va: sin permiso para esas, no se hace.
    if (leaving(resource, input, units).some((id) => !allowed.includes(id))) throw new ChangeBusy();
    await tx.inventoryMovement.create({
      data: {
        id: input.id,
        resourceId: resource.id,
        companyId,
        type: input.type,
        direction: input.direction ?? null,
        reason: input.reason,
        quantity: units.length,
        chosen: input.unitIds !== undefined,
        toId,
        hasNote: input.note !== undefined,
        userId,
      },
    });
    await tx.movementUnit.createMany({
      data: units.map((u) => ({ movementId: input.id, unitId: u.id, fromId: u.establishmentId })),
    });
    if (input.note !== undefined) await tx.movementNote.create({ data: { movementId: input.id, text: input.note } });
    if (added) return;
    await tx.inventoryUnit.updateMany({
      where: { id: { in: units.map((u) => u.id) } },
      data: toId !== null ? { establishmentId: toId } : { removedAt: new Date() },
    });
  }

  /** Crea las unidades de una entrada, todas o ninguna. Las retiradas no ocupan lugar en el tope. */
  private async add(tx: PrismaTx, companyId: string, resource: Locked, quantity: number) {
    const active = await tx.inventoryUnit.count({ where: { resourceId: resource.id, removedAt: null } });
    if (active + quantity > QUANTITY_MAX) {
      throw unprocessable(CatalogProblemCode.UNIT_LIMIT, `Un recurso admite hasta ${QUANTITY_MAX} unidades`);
    }
    const { id, establishmentId, categoryCode } = resource;
    return createUnits(tx, { resourceId: id, companyId, establishmentId, categoryCode }, quantity);
  }

  /** Las elegidas, o las de número más alto que estén en el establecimiento del recurso. */
  private async pick(tx: PrismaTx | PrismaService, resource: Locked, input: MovementInput) {
    const select = { id: true, establishmentId: true, removedAt: true };
    if (input.unitIds) {
      const found = await tx.inventoryUnit.findMany({
        where: { id: { in: input.unitIds }, resourceId: resource.id },
        select,
      });
      if (found.length !== input.unitIds.length) throw Problems.notFound();
      if (found.some((u) => u.removedAt)) {
        throw conflict(CatalogProblemCode.UNIT_NOT_AVAILABLE, 'Alguna unidad ya no está en el inventario');
      }
      return found;
    }
    const where = { resourceId: resource.id, establishmentId: resource.establishmentId, removedAt: null };
    const found = await tx.inventoryUnit.findMany({
      where,
      orderBy: { number: 'desc' },
      take: input.quantity ?? 0,
      select,
    });
    if (found.length < (input.quantity ?? 0)) {
      throw conflict(CatalogProblemCode.NOT_ENOUGH_STOCK, 'No hay tantas unidades', {
        stock: await stockOf(tx, resource.id, resource.establishmentId),
      });
    }
    return found;
  }

  /** Sin nada que ofrecer, la oferta publicada se pausa en esta misma transacción y no vuelve sola (FR-024). */
  private async afterStockChange(
    tx: PrismaTx,
    owner: { companyId: string; resourceId: string; userId: string },
    stock: Stock,
  ): Promise<boolean> {
    if (stock.offered > 0) return false;
    const { count } = await tx.offer.updateMany({
      where: { resourceId: owner.resourceId, status: 'PUBLISHED' },
      data: { status: 'PAUSED' },
    });
    if (count === 0) return false;
    await logChange(tx, { ...owner, action: 'AUTO_PAUSED' });
    return true;
  }

  async history(
    companyId: string,
    resourceId: string,
    userId: string,
    access: CatalogAccess,
    page: number,
  ): Promise<MovementList> {
    await this.find(companyId, resourceId);
    const where = { resourceId, companyId };
    const [total, rows] = await Promise.all([
      this.prisma.inventoryMovement.count({ where }),
      this.prisma.inventoryMovement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * HISTORY_PAGE_SIZE,
        take: HISTORY_PAGE_SIZE,
        include: { note: true },
      }),
    ]);
    const names = await this.names(userId, [...new Set(rows.map((r) => r.userId))]);
    const place = (id: string) => access.establishments.find((e) => e.establishmentId === id)?.name;
    const items = await Promise.all(
      rows.map(async (row) => {
        const [origins, units] = await Promise.all([
          // Solo un traslado dice de dónde. Agrupa la base: un movimiento puede tener 1000 unidades.
          row.toId ? this.prisma.movementUnit.groupBy({ by: ['fromId'], where: { movementId: row.id } }) : [],
          this.prisma.movementUnit.findMany({
            where: { movementId: row.id },
            orderBy: { unit: { number: 'asc' } },
            take: HISTORY_CODES_MAX,
            select: { unit: { select: { code: true } } },
          }),
        ]);
        return {
          id: row.id,
          type: row.type as MovementType,
          direction: row.direction as MovementDirection | null,
          reason: row.reason as MovementReason,
          quantity: row.quantity,
          createdAt: row.createdAt.toISOString(),
          by: names.get(row.userId) ?? null,
          note: row.note?.text ?? null,
          from: origins.flatMap((o) => place(o.fromId) ?? []),
          to: row.toId ? (place(row.toId) ?? null) : null,
          codes: units.map((u) => u.unit.code),
        };
      }),
    );
    return { items, total, page, pageSize: HISTORY_PAGE_SIZE };
  }

  /** Quita la nota; el movimiento no cambia. Si ya no tiene, es lo que se pedía. */
  async removeNote(companyId: string, resourceId: string, movementId: string): Promise<void> {
    await this.find(companyId, resourceId);
    const found =
      UUID.test(movementId) &&
      (await this.prisma.inventoryMovement.count({ where: { id: movementId, resourceId, companyId } })) > 0;
    if (!found) throw Problems.notFound();
    await this.prisma.movementNote.deleteMany({ where: { movementId } });
  }

  private async find(companyId: string, resourceId: string): Promise<void> {
    const found =
      UUID.test(resourceId) &&
      (await this.prisma.resource.count({ where: { id: resourceId, companyId, archivedAt: null } })) > 0;
    if (!found) throw Problems.notFound();
  }

  /** Los nombres se piden cada vez y no se guardan. Sin identidad, el historial sale sin ellos. */
  private async names(requesterUserId: string, userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) return new Map();
    try {
      const users = await this.identity.displayNames(requesterUserId, userIds);
      return new Map(users.flatMap((u) => (u.name ? [[u.userId, u.name] as const] : [])));
    } catch {
      this.logger.warn('historial de inventario sin nombres: identidad no los entregó');
      return new Map();
    }
  }
}
