// R3 T418: registrar, ver, cambiar, mover y archivar recursos (FR-001, FR-002, FR-006). Todo se busca por negocio y
// recurso a la vez: un id de otro negocio no existe. Se guarda sobre la versión que la persona abrió; las fotos no la
// cambian. Las unidades de equipos y mobiliario se crean con el recurso, todas o ninguna (FR-004).
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  type CatalogAccess,
  type CatalogEstablishment,
  CatalogProblemCode,
  type ChangeRequest,
  type Category,
  hasUnits,
  isService,
  type OfferStatus,
  type Resource,
  type ResourceInput,
  type ResourceKind,
  type ResourcePhoto,
  type ResourceSummary,
  type ResourceUpdate,
  type Space,
} from '@spaceglobal/contracts';
import { ChangePermission, ProblemException, Problems } from '@spaceglobal/service-kit';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { toOffer } from '../offers/offer.js';
import { stockOf } from './stock.js';
import { createUnits, lockCodes, LONG_TRANSACTION } from './unit-codes.js';
import { UUID } from './uuid.js';

export { UUID };

const ASC = 'asc' as const;
/** El orden de las fotos; el id desempata. */
export const photoOrder = () => [{ order: ASC }, { id: ASC }];
const INCLUDE = {
  space: true,
  features: { orderBy: { order: ASC } },
  photos: { orderBy: photoOrder() },
  _count: { select: { units: { where: { removedAt: null } } } },
  offer: true,
};

/** Unidades (equipo y mobiliario) o atención simultánea (servicio y personal). Un espacio no tiene. */
const quantityOf = (row: { kind: string; quantity: number | null; _count: { units: number } }) => {
  if (hasUnits(row.kind as ResourceKind)) return { quantity: row._count.units };
  return row.quantity === null ? {} : { quantity: row.quantity };
};

export const toPhoto = (p: { id: string; altText: string; width: number; height: number }): ResourcePhoto => ({
  id: p.id,
  altText: p.altText,
  width: p.width,
  height: p.height,
});

const unprocessable = (code: string, title: string) => new ProblemException({ status: 422, code, title });

/** El establecimiento tiene que ser de este negocio (si no, no existe) y estar activo. */
function usableEstablishment(access: CatalogAccess, establishmentId: string): CatalogEstablishment {
  const found = access.establishments.find((e) => e.establishmentId === establishmentId);
  if (!found) throw Problems.notFound();
  if (!found.active)
    throw unprocessable(CatalogProblemCode.ESTABLISHMENT_INACTIVE, 'El establecimiento está desactivado');
  return found;
}

const spaceData = ({ capacity, areaM2, floor }: Space) => ({ capacity, areaM2: areaM2 ?? null, floor: floor ?? null });
const featureRows = (resourceId: string, space: Space) =>
  space.features.map((f, i) => ({ resourceId, order: i + 1, name: f.name, value: f.value ?? null }));

@Injectable()
export class ResourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permission: ChangePermission,
  ) {}

  async categories(): Promise<Category[]> {
    const rows = await this.prisma.category.findMany({ orderBy: { order: 'asc' } });
    return rows.map((c) => ({ code: c.code, kind: c.kind as ResourceKind, name: c.name }));
  }

  async list(companyId: string, access: CatalogAccess): Promise<ResourceSummary[]> {
    const rows = await this.prisma.resource.findMany({
      where: { companyId, archivedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { photos: { orderBy: photoOrder() }, _count: INCLUDE._count, offer: { select: { status: true } } },
    });
    return rows.map((r) => {
      const place = access.establishments.find((e) => e.establishmentId === r.establishmentId);
      const first = r.photos[0];
      return {
        id: r.id,
        kind: r.kind as ResourceKind,
        categoryCode: r.categoryCode,
        name: r.name,
        establishmentName: place?.name ?? null,
        establishmentActive: place?.active ?? false,
        photo: first ? toPhoto(first) : null,
        photoCount: r.photos.length,
        ...(r.offer ? { offerStatus: r.offer.status as OfferStatus } : {}),
        ...quantityOf(r),
      };
    });
  }

  async get(companyId: string, resourceId: string, access: CatalogAccess): Promise<Resource> {
    const row = await this.find(companyId, resourceId);
    const place = access.establishments.find((e) => e.establishmentId === row.establishmentId);
    const space = row.space;
    return {
      id: row.id,
      kind: row.kind as ResourceKind,
      categoryCode: row.categoryCode,
      name: row.name,
      description: row.description,
      version: row.version,
      ...(space
        ? {
            space: {
              capacity: space.capacity,
              ...(space.areaM2 != null ? { areaM2: Number(space.areaM2) } : {}),
              ...(space.floor != null ? { floor: space.floor } : {}),
              features: row.features.map((f) => ({ name: f.name, ...(f.value != null ? { value: f.value } : {}) })),
            },
          }
        : {}),
      ...quantityOf(row),
      ...(hasUnits(row.kind as ResourceKind)
        ? { stock: await stockOf(this.prisma, row.id, row.establishmentId) }
        : {}),
      establishment: place
        ? {
            id: place.establishmentId,
            name: place.name,
            active: place.active,
            country: place.country,
            division: place.division,
            city: place.city,
            timeZone: place.timeZone,
          }
        : null,
      photos: row.photos.map(toPhoto),
      ...(row.offer ? { offer: toOffer(row.offer) } : {}),
    };
  }

  /**
   * Con un id que ya se registró, no crea otro: si algo se corrigió antes de reintentar, lo guarda en el mismo. La clase
   * y las unidades no se corrigen así: se avisa, para que no quede una cantidad distinta sin que nadie lo sepa.
   */
  async create(companyId: string, userId: string, access: CatalogAccess, input: ResourceInput): Promise<Resource> {
    const exists = async () => (await this.prisma.resource.count({ where: { id: input.id } })) > 0;
    if (!(await exists())) {
      try {
        await this.insert(companyId, access, input);
        return await this.get(companyId, input.id, access);
      } catch (error) {
        // Dos iguales a la vez: gana uno.
        if ((error as { code?: unknown }).code !== 'P2002' || !(await exists())) throw error;
      }
    }
    // El id de otro negocio no existe.
    const current = await this.get(companyId, input.id, access);
    const units = hasUnits(input.kind);
    if (current.kind !== input.kind || (input.kind !== 'SPACE' && units && current.quantity !== input.quantity)) {
      throw new ProblemException({
        status: 409,
        code: CatalogProblemCode.ALREADY_REGISTERED,
        title: 'Ya estaba registrado',
        current,
      });
    }
    const { categoryCode, establishmentId, name, description } = input;
    const extra = input.kind === 'SPACE' ? { space: input.space } : units ? {} : { quantity: input.quantity };
    return this.update(companyId, input.id, userId, access, {
      version: 1,
      categoryCode,
      establishmentId,
      name,
      description,
      ...extra,
    });
  }

  private async insert(companyId: string, access: CatalogAccess, input: ResourceInput): Promise<void> {
    const place = usableEstablishment(access, input.establishmentId);
    await this.checkCategory(input.categoryCode, input.kind);
    const { id, kind, categoryCode, establishmentId, name, description } = input;
    const data = {
      id,
      kind,
      categoryCode,
      establishmentId,
      name,
      description,
      companyId,
      country: place.country,
      timeZone: place.timeZone,
    };
    await this.prisma.$transaction(async (tx) => {
      if (input.kind === 'SPACE') {
        await tx.resource.create({ data });
        await tx.spaceDetail.create({ data: { resourceId: id, ...spaceData(input.space) } });
        await tx.resourceFeature.createMany({ data: featureRows(id, input.space) });
      } else if (isService(input.kind)) {
        await tx.resource.create({ data: { ...data, quantity: input.quantity } });
      } else {
        await lockCodes(tx, companyId);
        await tx.resource.create({ data });
        await createUnits(tx, { resourceId: id, companyId, establishmentId, categoryCode }, input.quantity);
      }
    }, LONG_TRANSACTION);
  }

  async update(
    companyId: string,
    resourceId: string,
    userId: string,
    access: CatalogAccess,
    input: ResourceUpdate,
  ): Promise<Resource> {
    const current = await this.get(companyId, resourceId, access);
    const row = await this.find(companyId, resourceId);
    const { version, space, establishmentId, ...fields } = input;
    const kind = row.kind as ResourceKind;
    if (fields.quantity !== undefined && hasUnits(kind)) {
      throw unprocessable(CatalogProblemCode.QUANTITY_NOT_EDITABLE, 'La cantidad cambia con movimientos de inventario');
    }
    if ((space !== undefined && kind !== 'SPACE') || (fields.quantity !== undefined && kind === 'SPACE')) {
      throw unprocessable(CatalogProblemCode.FIELD_NOT_ALLOWED, 'Ese dato no corresponde a este recurso');
    }
    const moves = establishmentId !== undefined && establishmentId !== row.establishmentId;
    const changes =
      moves ||
      (fields.name !== undefined && fields.name !== row.name) ||
      (fields.description !== undefined && fields.description !== row.description) ||
      (fields.categoryCode !== undefined && fields.categoryCode !== row.categoryCode) ||
      (fields.quantity !== undefined && fields.quantity !== row.quantity) ||
      (space !== undefined && (current.space === undefined || !sameSpace(current.space, space)));
    // Ya está así: también cuando se repite porque se perdió la respuesta.
    if (!changes) return current;
    if (version !== row.version) throw await this.conflict(companyId, resourceId, access);
    const place = moves ? usableEstablishment(access, establishmentId) : null;
    if (fields.categoryCode !== undefined) await this.checkCategory(fields.categoryCode, row.kind);
    const data = {
      ...(fields.name !== undefined ? { name: fields.name } : {}),
      ...(fields.description !== undefined ? { description: fields.description } : {}),
      ...(fields.categoryCode !== undefined ? { categoryCode: fields.categoryCode } : {}),
      ...(fields.quantity !== undefined ? { quantity: fields.quantity } : {}),
      ...(place ? { establishmentId: place.establishmentId, country: place.country, timeZone: place.timeZone } : {}),
      version: { increment: 1 },
    };
    const save = (inTime: () => void) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.resource.updateMany({
          where: { id: resourceId, companyId, version, archivedAt: null },
          data,
        });
        if (count === 0) return false;
        if (space) await this.replaceSpace(tx, resourceId, space);
        if (place) await this.moveUnits(tx, { companyId, resourceId, userId }, place.establishmentId);
        inTime();
        return true;
      }, LONG_TRANSACTION);
    // R4 (FR-024): lo que puede estorbar a una reserva pide permiso antes. Mover ya exige que no quede ninguna.
    const scope = { resourceId };
    const change = async (): Promise<ChangeRequest | null> => {
      if (place) return { scope, kind: 'MOVE' };
      if (space && current.space && space.capacity < current.space.capacity) {
        return { scope, kind: 'CAPACITY', value: space.capacity };
      }
      if (fields.quantity === undefined || row.quantity === null || fields.quantity >= row.quantity) return null;
      // Reservas mira lo que había; si mientras tanto pasó otro cambio, se ve aquí y no se pide nada.
      const seenVersion = await this.permission.version(resourceId);
      if ((await this.find(companyId, resourceId)).version !== version) {
        throw await this.conflict(companyId, resourceId, access);
      }
      return { scope, kind: 'QUANTITY', value: fields.quantity, seenVersion };
    };
    const saved = await this.permission.during(change, save);
    if (!saved) throw await this.conflict(companyId, resourceId, access);
    return this.get(companyId, resourceId, access);
  }

  /**
   * Mover el recurso entero mueve sus unidades y queda en el historial como un traslado. La fila del recurso ya está
   * bloqueada por su cambio.
   */
  private async moveUnits(
    tx: PrismaTx,
    owner: { companyId: string; resourceId: string; userId: string },
    toId: string,
  ): Promise<void> {
    const units = await tx.inventoryUnit.findMany({
      where: { resourceId: owner.resourceId, removedAt: null, establishmentId: { not: toId } },
      select: { id: true, establishmentId: true },
    });
    if (units.length === 0) return;
    const movementId = randomUUID();
    await tx.inventoryMovement.create({
      data: {
        id: movementId,
        ...owner,
        type: 'TRANSFER',
        reason: 'RELOCATION',
        quantity: units.length,
        chosen: false,
        toId,
        hasNote: false,
      },
    });
    await tx.movementUnit.createMany({
      data: units.map((u) => ({ movementId, unitId: u.id, fromId: u.establishmentId })),
    });
    await tx.inventoryUnit.updateMany({
      where: { id: { in: units.map((u) => u.id) } },
      data: { establishmentId: toId },
    });
  }

  async archive(companyId: string, resourceId: string): Promise<void> {
    if (!UUID.test(resourceId)) throw Problems.notFound();
    const row = await this.prisma.resource.findFirst({
      where: { id: resourceId, companyId },
      select: { archivedAt: true },
    });
    if (!row) throw Problems.notFound();
    if (row.archivedAt) return;
    const change = () => ({ scope: { resourceId }, kind: 'ARCHIVE' as const });
    await this.permission.during(change, (inTime) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.resource.updateMany({
          where: { id: resourceId, companyId, archivedAt: null },
          data: { archivedAt: new Date(), version: { increment: 1 } },
        });
        if (count > 0) await tx.offer.updateMany({ where: { resourceId }, data: { status: 'ARCHIVED' } });
        inTime();
      }),
    );
  }

  private async find(companyId: string, resourceId: string) {
    const row = UUID.test(resourceId)
      ? await this.prisma.resource.findFirst({
          where: { id: resourceId, companyId, archivedAt: null },
          include: INCLUDE,
        })
      : null;
    if (!row) throw Problems.notFound();
    return row;
  }

  private async replaceSpace(tx: PrismaTx, resourceId: string, space: Space): Promise<void> {
    await tx.spaceDetail.update({ where: { resourceId }, data: spaceData(space) });
    await tx.resourceFeature.deleteMany({ where: { resourceId } });
    await tx.resourceFeature.createMany({ data: featureRows(resourceId, space) });
  }

  private async checkCategory(code: string, kind: string): Promise<void> {
    const category = await this.prisma.category.findUnique({ where: { code }, select: { kind: true } });
    if (category?.kind !== kind) throw unprocessable(CatalogProblemCode.CATEGORY_INVALID, 'Esa categoría no existe');
  }

  private async conflict(companyId: string, resourceId: string, access: CatalogAccess): Promise<ProblemException> {
    return new ProblemException({
      status: 409,
      code: CatalogProblemCode.VERSION_CONFLICT,
      title: 'Los datos cambiaron',
      current: await this.get(companyId, resourceId, access),
    });
  }
}

function sameSpace(a: NonNullable<Resource['space']>, b: Space): boolean {
  return (
    a.capacity === b.capacity &&
    a.areaM2 === b.areaM2 &&
    a.floor === b.floor &&
    a.features.length === b.features.length &&
    a.features.every((f, i) => f.name === b.features[i]?.name && f.value === b.features[i]?.value)
  );
}
