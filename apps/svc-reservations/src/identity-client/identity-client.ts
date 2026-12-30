// R3 T433: cliente de la API interna de svc-identity. El token de reservas sirve para verificar sesiones y, desde R4
// fase 7, para pedir el nombre de quien reservó por un negocio; desde la fase 8, nombre y correo para quien ofrece.
import { Inject, Injectable } from '@nestjs/common';
import {
  type DisplayedUser,
  displayedUsersSchema,
  type DisplayPurpose,
  type DisplayUsers,
  type VerifiedSession,
  verifiedSessionSchema,
} from '@spaceglobal/contracts';
import { LOGGER, Problems } from '@spaceglobal/service-kit';
import type { Logger } from 'pino';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { postInternal } from '../infrastructure/http/internal-call.js';

const SESSION_TOKEN_MAX = 64;
const PATH = '/internal/sessions/verify';
const DISPLAY = '/internal/users/display';

@Injectable()
export class IdentityClient {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** `null` si la sesión no vale. */
  async verifySession(sessionToken: string): Promise<VerifiedSession | null> {
    if (sessionToken.length > SESSION_TOKEN_MAX) return null;
    const res = await postInternal(this.logger, 'identidad', this.config.identity, PATH, { sessionToken });
    if (res.status === 401) return null;
    if (res.status === 200) {
      const parsed = verifiedSessionSchema.safeParse(await res.json().catch(() => undefined));
      if (parsed.success) return parsed.data;
    }
    // Solo el estado: el cuerpo puede traer datos personales.
    this.logger.error({ path: PATH, status: res.status }, 'respuesta inesperada de identidad');
    throw Problems.unavailable();
  }

  /** Los nombres, o ninguno si identidad no responde: la lista se muestra igual. Identidad registra cada consulta. */
  async names(requesterUserId: string, userIds: string[]): Promise<Map<string, string>> {
    const people = await this.display(requesterUserId, 'COMPANY_BOOKINGS', ['name'], userIds);
    return new Map((people ?? []).flatMap(({ userId, name }) => (name ? [[userId, name]] : [])));
  }

  /**
   * R4 fase 8 (FR-031): nombre y correo de quienes reservaron, para quien administra el negocio que ofrece. `null` si
   * identidad no responde. No se guardan.
   */
  async contacts(requesterUserId: string, userIds: string[]): Promise<Map<string, DisplayedUser> | null> {
    const people = await this.display(requesterUserId, 'RESERVATION_RECEIVED', ['name', 'email'], userIds);
    return people && new Map(people.map((person) => [person.userId, person]));
  }

  private async display(
    requesterUserId: string,
    purpose: DisplayPurpose,
    fields: DisplayUsers['fields'],
    userIds: string[],
  ): Promise<DisplayedUser[] | null> {
    try {
      const body = { requesterUserId, purpose, fields, userIds };
      const res = await postInternal(this.logger, 'identidad', this.config.identity, DISPLAY, body);
      const parsed =
        res.status === 200 ? displayedUsersSchema.safeParse(await res.json().catch(() => undefined)) : null;
      if (parsed?.success) return parsed.data;
      this.logger.error({ path: DISPLAY, status: res.status }, 'respuesta inesperada de identidad');
    } catch {
      // Ya quedó en el registro que no responde.
    }
    return null;
  }
}
