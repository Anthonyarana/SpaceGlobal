// R3 T442: cliente de la API interna de svc-reservations. El catálogo no guarda horarios: los pide al publicar y en la
// página de una oferta.
import { Inject, Injectable } from '@nestjs/common';
import {
  type Availability,
  type AvailabilityQuery,
  availabilitySchema,
  type ScheduleSummary,
  scheduleSummarySchema,
} from '@spaceglobal/contracts';
import { LOGGER } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { postInternal, retryLater } from '../infrastructure/http/internal-call.js';

const PATH = '/internal/schedules/summary';
const AVAILABILITY = '/internal/availability';

@Injectable()
export class ReservationsClient {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async schedule(resourceId: string): Promise<ScheduleSummary> {
    const res = await postInternal(this.logger, 'reservas', this.config.reservations, PATH, { resourceId });
    const parsed = res.status === 200 ? scheduleSummarySchema.safeParse(await res.json().catch(() => undefined)) : null;
    if (parsed?.success) return parsed.data;
    this.logger.error({ path: PATH, status: res.status }, 'respuesta inesperada de reservas');
    throw retryLater();
  }

  /** R4: qué medias horas de un periodo se pueden usar y qué unidades están ocupadas. */
  async availability(query: AvailabilityQuery): Promise<Availability['resources']> {
    const res = await postInternal(this.logger, 'reservas', this.config.reservations, AVAILABILITY, query);
    const parsed = res.status === 200 ? availabilitySchema.safeParse(await res.json().catch(() => undefined)) : null;
    if (parsed?.success) return parsed.data.resources;
    this.logger.error({ path: AVAILABILITY, status: res.status }, 'respuesta inesperada de reservas');
    throw retryLater();
  }
}
