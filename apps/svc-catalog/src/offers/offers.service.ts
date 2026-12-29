// R3 T442: guardar, publicar y pausar la oferta de un recurso (FR-020 a FR-025 y FR-042). Se guarda y se publica sobre
// la versión que la persona abrió. Los cambios de un recurso (oferta, fotos y movimientos) van de uno en uno.
import { Injectable } from '@nestjs/common';
import {
  type CatalogAccess,
  CatalogProblemCode,
  minutesOf,
  hasUnits,
  isService,
  type Offer,
  type OfferInput,
  OfferProblemCode,
  type PublishRequirement,
  type ResourceKind,
} from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { ReservationsClient } from '../reservations-client/reservations-client.js';
import { stockOf } from '../resources/stock.js';
import { UUID } from '../resources/uuid.js';
import { logChange, toOffer } from './offer.js';

const unfit = () =>
  new ProblemException({
    status: 422,
    code: OfferProblemCode.MINIMUM_DOES_NOT_FIT,
    title: 'El mínimo de horas no cabe en el horario',
  });

const notPublishable = (missing: PublishRequirement[]) =>
  new ProblemException({
    status: 422,
    code: OfferProblemCode.NOT_PUBLISHABLE,
    title: 'Falta algo para publicar',
    errors: missing.map((field) => ({ field, code: field })),
  });

@Injectable()
export class OffersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reservations: ReservationsClient,
  ) {}

  async save(companyId: string, resourceId: string, userId: string, input: OfferInput): Promise<Offer> {
    const resource = await this.resource(companyId, resourceId);
    const current = resource.offer ? toOffer(resource.offer) : null;
    const fields = {
      title: input.title,
      conditions: input.conditions ?? null,
      price: input.price.amount,
      currency: input.price.currency,
      minimumHours: input.minimumHours,
      cancellation: input.cancellation,
      discountPercent: input.discount?.percent ?? null,
      discountDays: input.discount ? [...input.discount.days].sort((a, b) => a - b) : [],
      discountStart: input.discount ? minutesOf(input.discount.start) : null,
      discountDuration: input.discount?.durationMinutes ?? null,
    };
    // Ya está así: también cuando se repite porque se perdió la respuesta.
    if (current && same(current, input)) return current;
    if ((current?.version ?? 0) !== input.version) throw this.conflict(current);
    // Publicada: el mínimo nuevo tiene que caber en el horario (FR-012).
    if (current?.status === 'PUBLISHED' && current.minimumHours !== input.minimumHours) {
      const { longestMinutes } = await this.reservations.schedule(resourceId);
      if (longestMinutes < input.minimumHours * 60) throw unfit();
    }
    const saved = await this.locked(companyId, resourceId, async (tx) => {
      const row = await tx.offer.findUnique({ where: { resourceId } });
      if ((row?.version ?? 0) !== input.version) return null;
      // La publicaron mientras tanto: el mínimo no se comprobó con el horario.
      if (row?.status === 'PUBLISHED' && current?.status !== 'PUBLISHED') return null;
      const offer = row
        ? await tx.offer.update({ where: { resourceId }, data: { ...fields, version: { increment: 1 } } })
        : await tx.offer.create({ data: { resourceId, ...fields } });
      const price = offer.price.toFixed(2);
      const before = row?.price.toFixed(2);
      await logChange(tx, {
        companyId,
        resourceId,
        userId,
        ...(before !== undefined && before !== price
          ? { action: 'PRICE_CHANGED', detail: { from: before, to: price } }
          : { action: 'OFFER_SAVED', detail: { price } }),
      });
      return toOffer(offer);
    });
    if (!saved) throw this.conflict(await this.current(resourceId));
    return saved;
  }

  /** Publicar exige todo (FR-022 y FR-024). Si falta algo, dice qué. */
  async publish(
    companyId: string,
    resourceId: string,
    userId: string,
    access: CatalogAccess,
    version: number,
  ): Promise<Offer> {
    const resource = await this.resource(companyId, resourceId);
    if (!resource.offer) throw notPublishable(['OFFER']);
    if (resource.offer.status === 'PUBLISHED') return toOffer(resource.offer);
    if (resource.offer.version !== version) throw this.conflict(toOffer(resource.offer));
    const { ranges, longestMinutes } = await this.reservations.schedule(resourceId);

    const result = await this.locked(companyId, resourceId, async (tx, locked) => {
      const offer = await tx.offer.findUnique({ where: { resourceId } });
      if (!offer || offer.version !== version) return null;
      const kind = locked.kind as ResourceKind;
      const missing: PublishRequirement[] = [];
      if (!isService(kind) && (await tx.resourcePhoto.count({ where: { resourceId } })) === 0) missing.push('PHOTO');
      if (ranges.length === 0) missing.push('SCHEDULE');
      else if (longestMinutes < offer.minimumHours * 60) missing.push('MINIMUM_DOES_NOT_FIT');
      if (hasUnits(kind) && (await stockOf(tx, resourceId, locked.establishmentId)).offered === 0) {
        missing.push('STOCK');
      }
      const profile = await tx.publicProfile.findUnique({ where: { companyId }, select: { publicName: true } });
      if (!profile?.publicName) missing.push('PUBLIC_NAME');
      if (!access.establishments.find((e) => e.establishmentId === locked.establishmentId)?.active) {
        missing.push('ESTABLISHMENT');
      }
      if (missing.length > 0) return { missing };
      const saved = await tx.offer.update({
        where: { resourceId },
        data: { status: 'PUBLISHED', publishedAt: offer.publishedAt ?? new Date() },
      });
      await logChange(tx, { companyId, resourceId, userId, action: 'PUBLISHED' });
      return { offer: toOffer(saved) };
    });
    if (!result) throw this.conflict(await this.current(resourceId));
    if ('missing' in result) throw notPublishable(result.missing);
    return result.offer;
  }

  /** Pausar la deja de mostrar; repetirlo no es un error. No cambia la versión: los datos son los mismos. */
  async pause(companyId: string, resourceId: string, userId: string): Promise<Offer> {
    if (!UUID.test(resourceId)) throw Problems.notFound();
    return this.locked(companyId, resourceId, async (tx) => {
      const offer = await tx.offer.findUnique({ where: { resourceId } });
      if (!offer) throw Problems.notFound();
      if (offer.status !== 'PUBLISHED') return toOffer(offer);
      const saved = await tx.offer.update({ where: { resourceId }, data: { status: 'PAUSED' } });
      await logChange(tx, { companyId, resourceId, userId, action: 'PAUSED' });
      return toOffer(saved);
    });
  }

  private async resource(companyId: string, resourceId: string) {
    const row = UUID.test(resourceId)
      ? await this.prisma.resource.findFirst({
          where: { id: resourceId, companyId, archivedAt: null },
          select: { offer: true },
        })
      : null;
    if (!row) throw Problems.notFound();
    return row;
  }

  private async current(resourceId: string): Promise<Offer | null> {
    const row = await this.prisma.offer.findUnique({ where: { resourceId } });
    return row ? toOffer(row) : null;
  }

  private conflict(current: Offer | null): ProblemException {
    return new ProblemException({
      status: 409,
      code: CatalogProblemCode.VERSION_CONFLICT,
      title: 'Los datos cambiaron',
      ...(current ? { current } : {}),
    });
  }

  private locked<T>(
    companyId: string,
    resourceId: string,
    work: (tx: PrismaTx, resource: { kind: string; establishmentId: string }) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ kind: string; establishmentId: string }>>`
        SELECT clase AS kind, establecimiento_id AS "establishmentId" FROM catalogo.recurso
        WHERE id = ${resourceId}::uuid AND empresa_id = ${companyId}::uuid AND archivado_en IS NULL
        FOR UPDATE`;
      if (!rows[0]) throw Problems.notFound();
      return work(tx, rows[0]);
    });
  }
}

function sameDiscount(current: Offer['discount'], input: OfferInput['discount']): boolean {
  if (!current || !input) return !current && !input;
  return (
    current.percent === input.percent &&
    current.start === input.start &&
    current.durationMinutes === input.durationMinutes &&
    current.days.join() === [...input.days].sort((a, b) => a - b).join()
  );
}

function same(current: Offer, input: OfferInput): boolean {
  return (
    current.title === input.title &&
    current.conditions === input.conditions &&
    Number(current.price.amount) === Number(input.price.amount) &&
    current.minimumHours === input.minimumHours &&
    current.cancellation === input.cancellation &&
    sameDiscount(current.discount, input.discount)
  );
}
