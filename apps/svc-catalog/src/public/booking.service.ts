// R4 T512 (FR-002 a FR-006): la cuadrícula y el total de una oferta publicada. El catálogo comprueba que se ve y
// descuenta las unidades; reservas dice qué medias horas se pueden usar; el precio es la función de contracts.
import { Injectable } from '@nestjs/common';
import {
  addMinutes,
  type AvailabilityRequest,
  type BookableOffer,
  broken,
  DAY_MINUTES,
  freeUnits,
  hasUnits,
  isDiscounted,
  placeIds,
  priceOf,
  type PublicAvailability,
  type Quote,
  type QuoteRequest,
  type ResourceKind,
  type ResourceSchedule,
  SLOT_MINUTES,
  type SlotState,
} from '@spaceglobal/contracts';
import { Problems } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { toDiscount } from '../offers/offer.js';
import { OrganizationsClient, placeKey } from '../organizations-client/organizations-client.js';
import { ReservationsClient } from '../reservations-client/reservations-client.js';
import { UUID } from '../resources/uuid.js';

@Injectable()
export class BookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizations: OrganizationsClient,
    private readonly reservations: ReservationsClient,
  ) {}

  async availability(offerId: string, { date, quantity }: AvailabilityRequest): Promise<PublicAvailability> {
    const offer = await this.published(offerId);
    const from = `${date}T00:00`;
    // Dos días, para elegir un horario que pasa de la medianoche.
    const found = await this.ask(offer, from, addMinutes(from, 2 * DAY_MINUTES));
    const wanted = offer.isSpace ? 1 : (quantity ?? 1);
    return {
      timeZone: offer.timeZone,
      minimumHours: offer.minimumHours,
      slots: found.slots.map(({ start, reason }) => {
        const state: SlotState =
          reason || freeUnits(found, offer, start, addMinutes(start, SLOT_MINUTES)).length < (offer.isSpace ? 1 : wanted)
            ? 'TAKEN'
            : isDiscounted(offer.discount, start)
              ? 'OFF_PEAK'
              : 'FREE';
        return { start, state };
      }),
    };
  }

  async quote(offerId: string, { from, to, quantity }: QuoteRequest): Promise<Quote> {
    const offer = await this.published(offerId);
    const found = await this.ask(offer, from, to);
    const wanted = quantity ?? 1;
    // Un espacio se reserva entero: la cantidad son las personas y no cambia el precio.
    const units = offer.isSpace ? 1 : wanted;
    const price = priceOf({ price: offer.price, discount: offer.discount, units, from, to });
    const reason = broken(offer, found, from, to, wanted);
    return { ...price, currency: 'USD', available: !reason, ...(reason ? { reason } : {}) };
  }

  /** R4: lo que reservas necesita para guardar un horario de esta oferta. Lo que no se ve no existe. */
  async bookable(offerId: string): Promise<BookableOffer> {
    const { unitIds, ...offer } = await this.published(offerId);
    return { ...offer, unitIds: [...unitIds] };
  }

  private async ask(
    offer: { resourceId: string; companyId: string; timeZone: string },
    from: string,
    to: string,
  ): Promise<ResourceSchedule> {
    const { resourceId, companyId, timeZone } = offer;
    const [found] = await this.reservations.availability({ resources: [{ resourceId, companyId, timeZone }], from, to });
    return found ?? { resourceId, slots: [], busy: [] };
  }

  /** Publicada, de un recurso sin archivar y visible; lo demás no existe. */
  private async published(offerId: string) {
    const found = UUID.test(offerId)
      ? await this.prisma.offer.findFirst({
          where: { id: offerId, status: 'PUBLISHED', resource: { archivedAt: null } },
          include: { resource: { include: { space: true } } },
        })
      : null;
    if (!found) throw Problems.notFound();
    const resource = found.resource;
    const place = (await this.organizations.visible([resource])).get(placeKey(resource));
    if (!place) throw Problems.notFound();
    const kind = resource.kind as ResourceKind;
    const isSpace = !!resource.space;
    // En orden de número: reservas toma las primeras libres.
    const unitIds = new Set(
      hasUnits(kind)
        ? (
            await this.prisma.inventoryUnit.findMany({
              where: { resourceId: resource.id, establishmentId: resource.establishmentId, removedAt: null },
              orderBy: { number: 'asc' },
              select: { id: true },
            })
          ).map((u) => u.id)
        : placeIds(resource.id, isSpace ? 1 : (resource.quantity ?? 1)),
    );
    return {
      offerId: found.id,
      establishmentId: resource.establishmentId,
      title: found.title,
      cancellation: found.cancellation as BookableOffer['cancellation'],
      conditions: found.conditions,
      country: place.country,
      resourceId: resource.id,
      companyId: resource.companyId,
      timeZone: place.timeZone,
      minimumHours: found.minimumHours,
      price: found.price.toFixed(2),
      discount: toDiscount(found),
      isSpace,
      unitIds,
      /** Personas en un espacio; unidades ofrecidas o quienes atienden a la vez en lo demás. */
      total: isSpace ? resource.space!.capacity : unitIds.size,
    };
  }
}
