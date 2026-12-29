// R4 T512 (FR-002 a FR-006): la cuadrícula y el total de una oferta publicada. El catálogo comprueba que se ve y
// descuenta las unidades; reservas dice qué medias horas se pueden usar; el precio es la función de contracts.
import { Injectable } from '@nestjs/common';
import {
  addMinutes,
  type AvailabilityRequest,
  DAY_MINUTES,
  hasUnits,
  isDiscounted,
  priceOf,
  type PublicAvailability,
  type Quote,
  type QuoteRequest,
  type ResourceKind,
  SLOT_MINUTES,
  type SlotState,
} from '@spaceglobal/contracts';
import { Problems } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { toDiscount } from '../offers/offer.js';
import { OrganizationsClient, placeKey } from '../organizations-client/organizations-client.js';
import { ReservationsClient } from '../reservations-client/reservations-client.js';
import { UUID } from '../resources/uuid.js';
import { broken, freeBetween, type Schedule } from './rules.js';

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
          reason || freeBetween(found, offer, start, addMinutes(start, SLOT_MINUTES)) < wanted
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

  private async ask(
    offer: { resourceId: string; companyId: string; timeZone: string },
    from: string,
    to: string,
  ): Promise<Schedule> {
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
    const unitIds = hasUnits(kind)
      ? new Set(
          (
            await this.prisma.inventoryUnit.findMany({
              where: { resourceId: resource.id, establishmentId: resource.establishmentId, removedAt: null },
              select: { id: true },
            })
          ).map((u) => u.id),
        )
      : null;
    const isSpace = !!resource.space;
    return {
      resourceId: resource.id,
      companyId: resource.companyId,
      timeZone: place.timeZone,
      minimumHours: found.minimumHours,
      price: found.price.toFixed(2),
      discount: toDiscount(found),
      isSpace,
      unitIds,
      /** Personas en un espacio; unidades ofrecidas o quienes atienden a la vez en lo demás. */
      total: isSpace ? resource.space!.capacity : (unitIds?.size ?? resource.quantity ?? 1),
    };
  }
}
