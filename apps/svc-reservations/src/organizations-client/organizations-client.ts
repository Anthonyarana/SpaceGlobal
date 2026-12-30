// R4 T511: cliente de la API interna de svc-organizations. Reservas no guarda quién es de cada negocio: lo pregunta.
import { Inject, Injectable } from '@nestjs/common';
import { type PlaceAddressQuery, placeAddressSchema, type Booker, bookerSchema } from '@spaceglobal/contracts';
import { LOGGER, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { postInternal } from '../infrastructure/http/internal-call.js';

const PATH = '/internal/reservations/booker';
const ADDRESS = '/internal/reservations/address';

@Injectable()
export class OrganizationsClient {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async booker(userId: string, offeringCompanyId: string): Promise<Booker> {
    const body = { userId, offeringCompanyId };
    const res = await postInternal(this.logger, 'organizaciones', this.config.organizations, PATH, body);
    const parsed = res.status === 200 ? bookerSchema.safeParse(await res.json().catch(() => undefined)) : null;
    if (parsed?.success) return parsed.data;
    this.logger.error({ path: PATH, status: res.status }, 'respuesta inesperada de organizaciones');
    throw Problems.unavailable();
  }

  /** La dirección exacta del lugar, o `null` si ahora no se pudo consultar: el resto de la reserva se muestra igual. */
  async address(query: PlaceAddressQuery): Promise<string | null> {
    try {
      const res = await postInternal(this.logger, 'organizaciones', this.config.organizations, ADDRESS, query);
      const parsed = res.status === 200 ? placeAddressSchema.safeParse(await res.json().catch(() => undefined)) : null;
      if (parsed?.success) return parsed.data.address;
      this.logger.error({ path: ADDRESS, status: res.status }, 'respuesta inesperada de organizaciones');
    } catch {
      // Ya quedó en el registro que no responde.
    }
    return null;
  }
}
