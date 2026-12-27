// R3 T418: registrar, ver, cambiar, mover y archivar recursos (FR-001, FR-002, FR-006). Todo se busca por negocio y
// recurso a la vez: un id de otro negocio no existe. Se guarda sobre la versión que la persona abrió; las fotos no la
// cambian.
import { Injectable } from '@nestjs/common';
import {
  type CatalogAccess,
  type CatalogEstablishment,
  CatalogProblemCode,
  type Category,
  type Resource,
  type ResourceInput,
  type ResourceKind,
  type ResourcePhoto,
  type ResourceSummary,
  type ResourceUpdate,
  type Space,
} from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ASC = 'asc' as const;
/** El orden de las fotos; el id desempata. */
export const photoOrder = () => [{ order: ASC }, { id: ASC }];
const INCLUDE = { space: true, features: { orderBy: { order: ASC } }, photos: { orderBy: photoOrder() } };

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
  if (!found.active) throw unprocessable(CatalogProblemCode.ESTABLISHMENT_INACTIVE, 'El establecimiento está desactivado');
  return found;
}

const spaceData = ({ capacity, areaM2, floor }: Space) => ({ capacity, areaM2: areaM2 ?? null, floor: floor ?? null });
const featureRows = (resourceId: string, space: Space) =>
  space.features.map((f, i) => ({ resourceId, order: i + 1, name: f.name, value: f.value ?? null }));

@Injectable()
export class ResourcesService {
  constructor(private readonly prisma: PrismaService) {}

  async categories(): Promise<Category[]> {
    const rows = await this.prisma.category.findMany({ orderBy: { order: 'asc' } });
    return rows.map((c) => ({ code: c.code, kind: c.kind as ResourceKind, name: c.name }));
  }

  async list(companyId: string, access: CatalogAccess): Promise<ResourceSummary[]> {
    const rows = await this.prisma.resource.findMany({
      where: { companyId, archivedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { photos: { orderBy: photoOrder() } },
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
      space: {
        capacity: space?.capacity ?? 1,
        ...(space?.areaM2 != null ? { areaM2: Number(space.areaM2) } : {}),
        ...(space?.floor != null ? { floor: space.floor } : {}),
        features: row.features.map((f) => ({ name: f.name, ...(f.value != null ? { value: f.value } : {}) })),
      },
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
    };
  }

  /** Con un id que ya se registró, no crea otro: si algo se corrigió antes de reintentar, lo guarda en el mismo. */
  async create(companyId: string, access: CatalogAccess, input: ResourceInput): Promise<Resource> {
    const { id, kind: _, ...data } = input;
    if (!(await this.prisma.resource.count({ where: { id } }))) {
      try {
        await this.insert(companyId, access, input);
        return await this.get(companyId, id, access);
      } catch (error) {
        // Dos iguales a la vez: gana uno.
        if ((error as { code?: unknown }).code !== 'P2002') throw error;
      }
    }
    // El id de otro negocio no existe.
    return this.update(companyId, id, access, { ...data, version: 1 });
  }

  private async insert(companyId: string, access: CatalogAccess, input: ResourceInput): Promise<void> {
    const place = usableEstablishment(access, input.establishmentId);
    await this.checkCategory(input.categoryCode, input.kind);
    const { space, ...data } = input;
    await this.prisma.$transaction(async (tx) => {
      await tx.resource.create({ data: { ...data, companyId, country: place.country, timeZone: place.timeZone } });
      await tx.spaceDetail.create({ data: { resourceId: input.id, ...spaceData(space) } });
      await tx.resourceFeature.createMany({ data: featureRows(input.id, space) });
    });
  }

  async update(companyId: string, resourceId: string, access: CatalogAccess, input: ResourceUpdate): Promise<Resource> {
    const current = await this.get(companyId, resourceId, access);
    const row = await this.find(companyId, resourceId);
    const { version, space, establishmentId, ...fields } = input;
    const moves = establishmentId !== undefined && establishmentId !== row.establishmentId;
    const changes =
      moves ||
      (fields.name !== undefined && fields.name !== row.name) ||
      (fields.description !== undefined && fields.description !== row.description) ||
      (fields.categoryCode !== undefined && fields.categoryCode !== row.categoryCode) ||
      (space !== undefined && !sameSpace(current.space, space));
    // Ya está así: también cuando se repite porque se perdió la respuesta.
    if (!changes) return current;
    if (version !== row.version) throw await this.conflict(companyId, resourceId, access);
    const place = moves ? usableEstablishment(access, establishmentId) : null;
    if (fields.categoryCode !== undefined) await this.checkCategory(fields.categoryCode, row.kind);
    const data = {
      ...(fields.name !== undefined ? { name: fields.name } : {}),
      ...(fields.description !== undefined ? { description: fields.description } : {}),
      ...(fields.categoryCode !== undefined ? { categoryCode: fields.categoryCode } : {}),
      ...(place ? { establishmentId: place.establishmentId, country: place.country, timeZone: place.timeZone } : {}),
      version: { increment: 1 },
    };
    const saved = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.resource.updateMany({
        where: { id: resourceId, companyId, version, archivedAt: null },
        data,
      });
      if (count === 0) return false;
      if (space) await this.replaceSpace(tx, resourceId, space);
      return true;
    });
    if (!saved) throw await this.conflict(companyId, resourceId, access);
    return this.get(companyId, resourceId, access);
  }

  async archive(companyId: string, resourceId: string): Promise<void> {
    if (!UUID.test(resourceId)) throw Problems.notFound();
    const row = await this.prisma.resource.findFirst({
      where: { id: resourceId, companyId },
      select: { archivedAt: true },
    });
    if (!row) throw Problems.notFound();
    if (row.archivedAt) return;
    await this.prisma.resource.updateMany({
      where: { id: resourceId, companyId, archivedAt: null },
      data: { archivedAt: new Date(), version: { increment: 1 } },
    });
  }

  private async find(companyId: string, resourceId: string) {
    const row = UUID.test(resourceId)
      ? await this.prisma.resource.findFirst({ where: { id: resourceId, companyId, archivedAt: null }, include: INCLUDE })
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

function sameSpace(a: Resource['space'], b: Space): boolean {
  return (
    a.capacity === b.capacity &&
    a.areaM2 === b.areaM2 &&
    a.floor === b.floor &&
    a.features.length === b.features.length &&
    a.features.every((f, i) => f.name === b.features[i]?.name && f.value === b.features[i]?.value)
  );
}
