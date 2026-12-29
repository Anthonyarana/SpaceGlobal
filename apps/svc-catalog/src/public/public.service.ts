// R3 T443: el catálogo sin cuenta (FR-030 a FR-032, SC-004 y SC-005). El catálogo no guarda quién está verificado: lo
// pregunta en cada consulta. Cada respuesta se arma campo por campo y se comprueba con un esquema estricto.
import { Inject, Injectable } from '@nestjs/common';
import {
  type CatalogEstablishment,
  hasUnits,
  type PhotoSize,
  PUBLIC_PAGE_SIZE,
  type PublicCard,
  publicCardSchema,
  type PublicList,
  type PublicListQuery,
  publicListSchema,
  type PublicOffer,
  publicOfferSchema,
  type PublicType,
  type ResourceKind,
} from '@spaceglobal/contracts';
import { LOGGER, Problems } from '@spaceglobal/service-kit';
import { toDiscount } from '../offers/offer.js';
import type { Logger } from 'pino';
import { Prisma } from '../generated/prisma/client.js';
import { PHOTO_STORE, type PhotoStore } from '../images/photo-store.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { OrganizationsClient, placeKey } from '../organizations-client/organizations-client.js';
import { ReservationsClient } from '../reservations-client/reservations-client.js';
import { photoOrder } from '../resources/resources.service.js';
import { stockOf } from '../resources/stock.js';
import { UUID } from '../resources/uuid.js';

/** Se leen 40 cada vez y se revisan 200 como mucho por consulta (plan.md). */
const BATCH = 40;
const REVIEWED_MAX = 200;
/** En estas clases la cantidad son las unidades que quedan en el establecimiento del recurso. */
const UNIT_KINDS: ResourceKind[] = ['EQUIPMENT', 'FURNITURE'];
/** Las relacionadas de un espacio salen de las 40 publicadas más recientes del negocio, y se muestran 8. */
const RELATED_READ = 40;
const RELATED_SHOWN = 8;

const TYPES: Record<PublicType, { kind?: ResourceKind; categoryCode?: { in: string[] } }> = {
  rooms: { categoryCode: { in: ['ROOM', 'EVENT_HALL', 'TERRACE', 'COURT'] } },
  offices: { categoryCode: { in: ['OFFICE'] } },
  auditoriums: { categoryCode: { in: ['AUDITORIUM'] } },
  equipment: { kind: 'EQUIPMENT' },
  furniture: { kind: 'FURNITURE' },
  staff: { kind: 'TECHNICAL_STAFF' },
  logistics: { kind: 'LOGISTICS' },
};

/** Lo que se lee de una oferta para mostrarla. */
const CARD = {
  id: true,
  title: true,
  price: true,
  publishedAt: true,
  resource: {
    select: {
      id: true,
      companyId: true,
      establishmentId: true,
      kind: true,
      categoryCode: true,
      photos: { orderBy: photoOrder(), take: 1, select: { id: true, altText: true } },
    },
  },
};

interface Row {
  id: string;
  title: string;
  price: { toFixed(places: number): string };
  publishedAt: Date | null;
  resource: {
    id: string;
    companyId: string;
    establishmentId: string;
    kind: string;
    categoryCode: string;
    photos: Array<{ id: string; altText: string }>;
  };
}

interface Cursor {
  at: Date;
  id: string;
}

const encode = (row: Row) => Buffer.from(`${row.publishedAt?.toISOString()}_${row.id}`).toString('base64url');

function decode(text: string): Cursor {
  const [at = '', id = ''] = Buffer.from(text, 'base64url').toString('utf8').split('_');
  const date = new Date(at);
  if (Number.isNaN(date.getTime()) || date.toISOString() !== at || !UUID.test(id)) {
    throw Problems.validation([{ field: 'cursor', code: 'CURSOR' }]);
  }
  return { at: date, id };
}

const NEWEST = [{ publishedAt: 'desc' as const }, { id: 'desc' as const }];

/** R4 (FR-001): los filtros, todos en SQL. */
function matching(
  { type, quantity, minPrice, maxPrice }: Omit<PublicListQuery, 'cursor'>,
  establishmentIds: string[] | null,
): Prisma.Sql {
  const all = [Prisma.sql`o.estado = 'PUBLISHED'`, Prisma.sql`r.archivado_en IS NULL`];
  if (type) {
    const { kind, categoryCode } = TYPES[type];
    if (kind) all.push(Prisma.sql`r.clase = ${kind}`);
    if (categoryCode) all.push(Prisma.sql`r.categoria_codigo IN (${Prisma.join(categoryCode.in)})`);
  }
  if (establishmentIds) all.push(Prisma.sql`r.establecimiento_id = ANY(${establishmentIds}::uuid[])`);
  if (minPrice !== undefined) all.push(Prisma.sql`o.precio >= ${minPrice}::numeric`);
  if (maxPrice !== undefined) all.push(Prisma.sql`o.precio <= ${maxPrice}::numeric`);
  if (quantity !== undefined) {
    // Aforo en un espacio; unidades no retiradas en su establecimiento; en lo demás, cuántos atienden a la vez.
    all.push(Prisma.sql`CASE
      WHEN r.clase = 'SPACE' THEN
        (SELECT e.aforo FROM catalogo.espacio_detalle e WHERE e.recurso_id = r.id) >= ${quantity}
      WHEN r.clase IN (${Prisma.join(UNIT_KINDS)}) THEN
        (SELECT count(*) FROM catalogo.unidad_inventario u
          WHERE u.recurso_id = r.id AND u.establecimiento_id = r.establecimiento_id AND u.retirado_en IS NULL)
          >= ${quantity}
      ELSE coalesce(r.cantidad, 1) >= ${quantity}
    END`);
  }
  return Prisma.join(all, ' AND ');
}

@Injectable()
export class PublicService {
  /** Varias fotos pedidas a la vez comparten la consulta en curso (plan.md). La respuesta no se guarda. */
  private readonly asking = new Map<string, Promise<boolean>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly organizations: OrganizationsClient,
    private readonly reservations: ReservationsClient,
    @Inject(PHOTO_STORE) private readonly store: PhotoStore,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async list({ cursor, ...filters }: PublicListQuery): Promise<PublicList> {
    const { country, division, city } = filters;
    const establishmentIds =
      country && division && city ? await this.organizations.places({ country, division, city }) : null;
    if (establishmentIds?.length === 0) return publicListSchema.parse({ items: [], next: null });
    const where = matching(filters, establishmentIds);
    let position = cursor ? decode(cursor) : null;
    let last: Row | null = null;
    let reviewed = 0;
    const shown: Array<{ row: Row; place: CatalogEstablishment }> = [];
    while (shown.length < PUBLIC_PAGE_SIZE && reviewed < REVIEWED_MAX) {
      const rows = await this.read(where, position, Math.min(BATCH, REVIEWED_MAX - reviewed));
      if (rows.length === 0) {
        last = null;
        break;
      }
      const places = await this.organizations.visible(rows.map((r) => r.resource));
      for (const row of rows) {
        reviewed += 1;
        last = row;
        position = { at: row.publishedAt as Date, id: row.id };
        const place = places.get(placeKey(row.resource));
        if (place) shown.push({ row, place });
        if (shown.length === PUBLIC_PAGE_SIZE) break;
      }
    }
    const more = last ? (await this.matchingIds(where, position, 1)).length > 0 : false;
    return publicListSchema.parse({ items: await this.cards(shown), next: more && last ? encode(last) : null });
  }

  /** Las ofertas que cumplen los filtros, de la más reciente a la más antigua, desde el cursor. */
  private async matchingIds(where: Prisma.Sql, cursor: Cursor | null, take: number): Promise<string[]> {
    const from = cursor
      ? Prisma.sql`AND (o.publicada_en < ${cursor.at.toISOString()}::timestamptz
          OR (o.publicada_en = ${cursor.at.toISOString()}::timestamptz AND o.id < ${cursor.id}::uuid))`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT o.id FROM catalogo.oferta_recurso o JOIN catalogo.recurso r ON r.id = o.recurso_id
       WHERE ${where} ${from}
       ORDER BY o.publicada_en DESC, o.id DESC
       LIMIT ${take}`;
    return rows.map((r) => r.id);
  }

  private async read(where: Prisma.Sql, cursor: Cursor | null, take: number): Promise<Row[]> {
    const ids = await this.matchingIds(where, cursor, take);
    if (ids.length === 0) return [];
    const rows: Row[] = await this.prisma.offer.findMany({
      where: { id: { in: ids } },
      orderBy: NEWEST,
      select: CARD,
    });
    return rows;
  }

  async offer(offerId: string): Promise<PublicOffer> {
    const found = UUID.test(offerId)
      ? await this.prisma.offer.findFirst({
          where: { id: offerId, status: 'PUBLISHED', resource: { archivedAt: null } },
          select: {
            ...CARD,
            conditions: true,
            minimumHours: true,
            cancellation: true,
            discountPercent: true,
            discountDays: true,
            discountStart: true,
            discountDuration: true,
            resource: {
              select: {
                ...CARD.resource.select,
                description: true,
                quantity: true,
                space: true,
                features: { orderBy: { order: 'asc' } },
                photos: { orderBy: photoOrder(), select: { id: true, altText: true } },
              },
            },
          },
        })
      : null;
    if (!found) throw Problems.notFound();
    const resource = found.resource;
    const place = (await this.organizations.visible([resource])).get(placeKey(resource));
    if (!place) throw Problems.notFound();
    const [card] = await this.cards([{ row: found, place }]);
    const space = resource.space;
    const quantity = hasUnits(resource.kind as ResourceKind)
      ? (await stockOf(this.prisma, resource.id, resource.establishmentId)).offered
      : (resource.quantity ?? 1);
    const discount = toDiscount(found);
    return publicOfferSchema.parse({
      card,
      description: resource.description,
      ...(found.conditions != null ? { conditions: found.conditions } : {}),
      minimumHours: found.minimumHours,
      cancellation: found.cancellation,
      ...(discount ? { discount } : {}),
      timeZone: place.timeZone,
      quantity,
      ...(space
        ? {
            space: {
              capacity: space.capacity,
              ...(space.areaM2 != null ? { areaM2: Number(space.areaM2) } : {}),
              ...(space.floor != null ? { floor: space.floor } : {}),
              features: resource.features.map((f) => ({
                name: f.name,
                ...(f.value != null ? { value: f.value } : {}),
              })),
            },
          }
        : {}),
      photos: resource.photos.map((p) => ({ id: p.id, altText: p.altText })),
      weeklyHours: await this.hours(resource.id),
      related: space ? await this.related(found.id, resource.companyId, place) : [],
    });
  }

  /** Una foto o un logo de algo publicado y visible; lo demás no existe. */
  async photo(photoId: string, size: PhotoSize) {
    if (!UUID.test(photoId)) throw Problems.notFound();
    const photo = await this.prisma.resourcePhoto.findFirst({
      where: { id: photoId, resource: { archivedAt: null, offer: { is: { status: 'PUBLISHED' } } } },
      select: { fileId: true, resource: { select: { companyId: true, establishmentId: true } } },
    });
    let fileId = photo?.fileId;
    let places = photo ? [photo.resource] : [];
    if (!photo) {
      // Un logo: se ve si el negocio tiene algo publicado y visible.
      const owner = await this.prisma.publicProfile.findFirst({
        where: { logoId: photoId },
        select: { companyId: true },
      });
      if (owner) {
        fileId = photoId;
        places = await this.prisma.resource.findMany({
          where: { companyId: owner.companyId, archivedAt: null, offer: { is: { status: 'PUBLISHED' } } },
          distinct: ['establishmentId'],
          select: { companyId: true, establishmentId: true },
        });
      }
    }
    if (!fileId || places.length === 0 || !(await this.anyVisible(places))) throw Problems.notFound();
    const id = fileId;
    return { id, read: () => this.store.open(id, size) };
  }

  private anyVisible(places: Array<{ companyId: string; establishmentId: string }>): Promise<boolean> {
    const key = places.map(placeKey).sort().join();
    let asked = this.asking.get(key);
    if (!asked) {
      asked = this.organizations
        .visible(places)
        .then((found) => found.size > 0)
        .finally(() => this.asking.delete(key));
      this.asking.set(key, asked);
    }
    return asked;
  }

  private async hours(resourceId: string) {
    try {
      return (await this.reservations.schedule(resourceId)).ranges;
    } catch {
      this.logger.warn('oferta sin horario: reservas no lo entregó');
      return null;
    }
  }

  /** Las otras ofertas del mismo negocio en la misma ciudad. */
  private async related(offerId: string, companyId: string, city: CatalogEstablishment): Promise<PublicCard[]> {
    const rows: Row[] = await this.prisma.offer.findMany({
      where: { id: { not: offerId }, status: 'PUBLISHED', resource: { archivedAt: null, companyId } },
      orderBy: NEWEST,
      take: RELATED_READ,
      select: CARD,
    });
    if (rows.length === 0) return [];
    const places = await this.organizations.visible(rows.map((r) => r.resource));
    const shown = rows.flatMap((row) => {
      const place = places.get(placeKey(row.resource));
      const here =
        place && place.country === city.country && place.division === city.division && place.city === city.city;
      return here ? [{ row, place }] : [];
    });
    return this.cards(shown.slice(0, RELATED_SHOWN));
  }

  /** La tarjeta, campo por campo: del establecimiento solo salen país, provincia y ciudad. */
  private async cards(shown: Array<{ row: Row; place: CatalogEstablishment }>): Promise<PublicCard[]> {
    const profiles = await this.prisma.publicProfile.findMany({
      where: { companyId: { in: [...new Set(shown.map((s) => s.row.resource.companyId))] } },
      select: { companyId: true, publicName: true, logoId: true },
    });
    return shown.flatMap(({ row, place }) => {
      const profile = profiles.find((p) => p.companyId === row.resource.companyId);
      // Sin nombre público no se publica; si faltara, la oferta no se muestra.
      if (!profile?.publicName) return [];
      const photo = row.resource.photos[0];
      return [
        publicCardSchema.parse({
          id: row.id,
          kind: row.resource.kind,
          categoryCode: row.resource.categoryCode,
          title: row.title,
          country: place.country,
          division: place.division,
          city: place.city,
          price: { amount: row.price.toFixed(2), currency: 'USD' },
          businessName: profile.publicName,
          logoId: profile.logoId,
          photo: photo ? { id: photo.id, altText: photo.altText } : null,
        }),
      ];
    });
  }
}
