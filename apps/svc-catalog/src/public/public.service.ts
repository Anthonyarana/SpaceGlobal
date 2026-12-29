// R3 T443: el catálogo sin cuenta (FR-030 a FR-032, SC-004 y SC-005). El catálogo no guarda quién está verificado: lo
// pregunta en cada consulta. Cada respuesta se arma campo por campo y se comprueba con un esquema estricto.
// R4 T516 (FR-001): con fecha y horas, el total se calcula y se ordena en SQL, y solo sale lo que reservas y las
// unidades dejan reservar (plan.md, 1).
import { Inject, Injectable } from '@nestjs/common';
import {
  type CatalogEstablishment,
  DAY_MINUTES,
  hasUnits,
  minutesBetween,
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
  SLOT_MINUTES,
  weekMinute,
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
import { broken } from './rules.js';

/** Se leen 40 cada vez y se revisan 200 como mucho por consulta (plan.md). */
const BATCH = 40;
/** Con fecha se revisan de 100 en 100: una sola llamada a reservas por tanda. */
const DATED_BATCH = 100;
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
  minimumHours: true,
  resource: {
    select: {
      id: true,
      companyId: true,
      establishmentId: true,
      kind: true,
      categoryCode: true,
      quantity: true,
      space: { select: { capacity: true } },
      photos: { orderBy: photoOrder(), take: 1, select: { id: true, altText: true } },
    },
  },
};

interface Row {
  id: string;
  title: string;
  price: { toFixed(places: number): string };
  publishedAt: Date | null;
  minimumHours: number;
  resource: {
    id: string;
    companyId: string;
    establishmentId: string;
    kind: string;
    categoryCode: string;
    quantity: number | null;
    space: { capacity: number } | null;
    photos: Array<{ id: string; altText: string }>;
  };
}

/** Lo pedido con fecha: el periodo en hora del lugar y cuánto se quiere. */
interface Period {
  from: string;
  to: string;
  quantity: number | undefined;
}

/** Dónde quedó una búsqueda: sin fecha, por cuándo se publicó; con fecha, por total. El id desempata. */
type Cursor = { at: Date; id: string } | { cents: string; id: string };

interface Found {
  row: Row;
  /** El total en centavos, solo con fecha. */
  cents: string | null;
}

const positionOf = ({ row, cents }: Found): Cursor =>
  cents === null ? { at: row.publishedAt as Date, id: row.id } : { cents, id: row.id };

const encode = (cursor: Cursor) =>
  Buffer.from('at' in cursor ? `${cursor.at.toISOString()}_${cursor.id}` : `total_${cursor.cents}_${cursor.id}`).toString(
    'base64url',
  );

/** El «Ver más» de una búsqueda sin fecha no sirve con fecha, ni al revés. */
function decode(text: string, dated: boolean): Cursor {
  const parts = Buffer.from(text, 'base64url').toString('utf8').split('_');
  const id = parts.at(-1) ?? '';
  if (UUID.test(id)) {
    if (dated) {
      const [mark, cents = ''] = parts;
      if (parts.length === 3 && mark === 'total' && /^\d{1,18}$/.test(cents)) return { cents, id };
    } else {
      const at = parts[0] ?? '';
      const date = new Date(at);
      if (parts.length === 2 && !Number.isNaN(date.getTime()) && date.toISOString() === at) return { at: date, id };
    }
  }
  throw Problems.validation([{ field: 'cursor', code: 'CURSOR' }]);
}

const amountOf = (cents: string) => `${cents.slice(0, -2) || '0'}.${cents.slice(-2).padStart(2, '0')}`;

const WEEK_MINUTES = 7 * DAY_MINUTES;

/**
 * El total de cada oferta en centavos, con la misma cuenta que `priceOf`: el descuento en sus días y franja, por las
 * unidades, y un solo redondeo. En un espacio la cantidad son personas y no cambia el precio.
 *
 * Las medias horas con descuento salen de lo que se cruzan el periodo y la franja de cada día, no de mirarlas una por
 * una: con 5000 ofertas y 24 horas eso tardaba cinco veces más. Las franjas no se pisan (duran 24 horas como mucho); se
 * miran también las de la semana anterior y la siguiente, por si alguna pasa del domingo al lunes.
 */
function totalOf({ from, to, quantity }: Period): Prisma.Sql {
  const start = weekMinute(from);
  const minutes = minutesBetween(from, to);
  const reduced = Prisma.sql`(SELECT coalesce(sum(greatest(0,
      least(${start + minutes}::int, f.inicio + o.descuento_duracion) - greatest(${start}::int, f.inicio))), 0)
    FROM (SELECT (d.dia - 1) * ${DAY_MINUTES}::int + o.descuento_inicio + s.semana AS inicio
      FROM unnest(o.descuento_dias) AS d(dia), unnest(${[-WEEK_MINUTES, 0, WEEK_MINUTES]}::int[]) AS s(semana)) f)
    / ${SLOT_MINUTES}::int`;
  return Prisma.sql`((round(o.precio * 100)::bigint
    * (CASE WHEN r.clase = 'SPACE' THEN 1 ELSE ${quantity ?? 1}::int END)
    * (100 * ${minutes / SLOT_MINUTES}::int - coalesce(o.descuento_porcentaje, 0) * (${reduced})) + 100) / 200)`;
}

/** Una oferta que se puede mostrar, con dónde está. */
interface Shown {
  row: Row;
  place: CatalogEstablishment;
  cents?: string | null;
}

const NEWEST = [{ publishedAt: 'desc' as const }, { id: 'desc' as const }];

/** R4 (FR-001): los filtros, todos en SQL. */
function matching(
  { type, quantity, minPrice, maxPrice }: Omit<PublicListQuery, 'cursor' | 'from' | 'to'>,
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

  async list({ cursor, from, to, ...filters }: PublicListQuery): Promise<PublicList> {
    const period: Period | null = from && to ? { from, to, quantity: filters.quantity } : null;
    const { country, division, city } = filters;
    const establishmentIds =
      country && division && city ? await this.organizations.places({ country, division, city }) : null;
    if (establishmentIds?.length === 0) return publicListSchema.parse({ items: [], next: null });
    let where = matching(filters, establishmentIds);
    if (period) {
      // Lo que pide más horas que las buscadas no se puede reservar: no hace falta ni revisarlo.
      const hours = minutesBetween(period.from, period.to) / 60;
      where = Prisma.sql`${where} AND o.minimo_horas <= ${hours}::numeric`;
    }
    const batch = period ? DATED_BATCH : BATCH;
    let position = cursor ? decode(cursor, !!period) : null;
    let last: Cursor | null = null;
    let reviewed = 0;
    const shown: Shown[] = [];
    while (shown.length < PUBLIC_PAGE_SIZE && reviewed < REVIEWED_MAX) {
      const rows = await this.read(where, period, position, Math.min(batch, REVIEWED_MAX - reviewed));
      if (rows.length === 0) {
        last = null;
        break;
      }
      const places = await this.organizations.visible(rows.map(({ row }) => row.resource));
      const visible = rows.flatMap((found) => {
        const place = places.get(placeKey(found.row.resource));
        return place ? [{ ...found, place }] : [];
      });
      const free = period ? await this.free(visible, period) : visible;
      const listed = new Map(free.map((one) => [one.row.id, one]));
      for (const found of rows) {
        reviewed += 1;
        last = position = positionOf(found);
        const one = listed.get(found.row.id);
        if (one) shown.push(one);
        if (shown.length === PUBLIC_PAGE_SIZE) break;
      }
    }
    const more = last ? (await this.matchingIds(where, period, position, 1)).length > 0 : false;
    return publicListSchema.parse({ items: await this.cards(shown), next: more && last ? encode(last) : null });
  }

  /** De una tanda, las que se pueden reservar en ese periodo: una sola llamada a reservas. */
  private async free(visible: Shown[], { from, to, quantity }: Period): Promise<Shown[]> {
    if (visible.length === 0) return [];
    const withUnits = visible.filter(({ row }) => hasUnits(row.resource.kind as ResourceKind));
    const [schedules, units] = await Promise.all([
      this.reservations.availability({
        resources: visible.map(({ row, place }) => ({
          resourceId: row.resource.id,
          companyId: row.resource.companyId,
          timeZone: place.timeZone,
        })),
        from,
        to,
      }),
      withUnits.length === 0
        ? []
        : this.prisma.inventoryUnit.findMany({
            where: { resourceId: { in: withUnits.map(({ row }) => row.resource.id) }, removedAt: null },
            select: { id: true, resourceId: true, establishmentId: true },
          }),
    ]);
    const bySchedule = new Map(schedules.map((s) => [s.resourceId, s]));
    return visible.filter(({ row }) => {
      const { id, establishmentId, kind, space, quantity: simultaneous } = row.resource;
      const found = bySchedule.get(id);
      if (!found) return false;
      // Las que se ofrecen hoy: las de su establecimiento.
      const unitIds = hasUnits(kind as ResourceKind)
        ? new Set(
            units.filter((u) => u.resourceId === id && u.establishmentId === establishmentId).map((u) => u.id),
          )
        : null;
      const offer = {
        minimumHours: row.minimumHours,
        isSpace: !!space,
        unitIds,
        total: space ? space.capacity : (unitIds?.size ?? simultaneous ?? 1),
      };
      return !broken(offer, found, from, to, quantity ?? 1);
    });
  }

  /**
   * Las ofertas que cumplen los filtros, desde el cursor: sin fecha, de la más reciente a la más antigua; con fecha, del
   * total más bajo al más alto.
   */
  private async matchingIds(
    where: Prisma.Sql,
    period: Period | null,
    cursor: Cursor | null,
    take: number,
  ): Promise<Array<{ id: string; cents: string | null }>> {
    const tables = Prisma.sql`catalogo.oferta_recurso o JOIN catalogo.recurso r ON r.id = o.recurso_id`;
    if (period) {
      const after =
        cursor && 'cents' in cursor
          ? Prisma.sql`WHERE (t.centavos, t.id) > (${cursor.cents}::bigint, ${cursor.id}::uuid)`
          : Prisma.empty;
      return this.prisma.$queryRaw`
        SELECT t.id, t.centavos::text AS cents
          FROM (SELECT o.id, ${totalOf(period)} AS centavos FROM ${tables} WHERE ${where}) t
         ${after}
         ORDER BY t.centavos, t.id
         LIMIT ${take}`;
    }
    const from =
      cursor && 'at' in cursor
        ? Prisma.sql`AND (o.publicada_en < ${cursor.at.toISOString()}::timestamptz
            OR (o.publicada_en = ${cursor.at.toISOString()}::timestamptz AND o.id < ${cursor.id}::uuid))`
        : Prisma.empty;
    return this.prisma.$queryRaw`
      SELECT o.id, NULL AS cents FROM ${tables}
       WHERE ${where} ${from}
       ORDER BY o.publicada_en DESC, o.id DESC
       LIMIT ${take}`;
  }

  /** En el orden en que las eligió la consulta. */
  private async read(where: Prisma.Sql, period: Period | null, cursor: Cursor | null, take: number): Promise<Found[]> {
    const ids = await this.matchingIds(where, period, cursor, take);
    if (ids.length === 0) return [];
    const rows: Row[] = await this.prisma.offer.findMany({
      where: { id: { in: ids.map((one) => one.id) } },
      select: CARD,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap(({ id, cents }) => {
      const row = byId.get(id);
      return row ? [{ row, cents }] : [];
    });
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
  private async cards(shown: Shown[]): Promise<PublicCard[]> {
    const profiles = await this.prisma.publicProfile.findMany({
      where: { companyId: { in: [...new Set(shown.map((s) => s.row.resource.companyId))] } },
      select: { companyId: true, publicName: true, logoId: true },
    });
    return shown.flatMap(({ row, place, cents }) => {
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
          ...(cents ? { total: { amount: amountOf(cents), currency: 'USD' } } : {}),
          businessName: profile.publicName,
          logoId: profile.logoId,
          photo: photo ? { id: photo.id, altText: photo.altText } : null,
        }),
      ];
    });
  }
}
