// R4 T511 (FR-023): anticipación y tiempo libre, uno por negocio. Cambiar exige administrar un negocio verificado y
// llevar la versión que se abrió. Vale para las reservas nuevas.
import { Injectable } from '@nestjs/common';
import { type BookingSettings, NOTICE_HOURS_DEFAULT, ReservationProblemCode } from '@spaceglobal/contracts';
import { ProblemException, Problems } from '@spaceglobal/service-kit';
import { UUID } from '../access/resource-access.guard.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';

export const DEFAULT_SETTINGS: BookingSettings = { noticeHours: NOTICE_HOURS_DEFAULT, gapMinutes: 0, version: 0 };
const FIELDS = { noticeHours: true, gapMinutes: true, version: true } as const;

const forbidden = (code: string, title: string) => new ProblemException({ status: 403, code, title });
const conflict = () =>
  new ProblemException({ status: 409, code: ReservationProblemCode.VERSION_CONFLICT, title: 'Los datos cambiaron' });

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizations: OrganizationsClient,
  ) {}

  async get(companyId: string, userId: string): Promise<BookingSettings> {
    await this.member(companyId, userId);
    return (await this.stored(companyId)) ?? DEFAULT_SETTINGS;
  }

  async save(companyId: string, userId: string, input: BookingSettings): Promise<BookingSettings> {
    const { role, verified } = await this.member(companyId, userId);
    if (role !== 'ADMINISTRATOR') {
      throw forbidden(ReservationProblemCode.FORBIDDEN_ROLE, 'Solo quien administra puede hacerlo');
    }
    if (!verified) {
      throw forbidden(ReservationProblemCode.COMPANY_NOT_VERIFIED, 'El negocio todavía no está verificado');
    }
    const current = await this.stored(companyId);
    const { noticeHours, gapMinutes, version } = input;
    // Ya está así: también cuando se repite porque se perdió la respuesta.
    if (current && current.noticeHours === noticeHours && current.gapMinutes === gapMinutes) return current;
    if ((current?.version ?? 0) !== version) throw conflict();
    const data = { noticeHours, gapMinutes, updatedBy: userId };
    // La versión va en la misma escritura: si otra persona guardó entre medias, no se cambia nada.
    const written = current
      ? await this.prisma.businessSettings.updateMany({
          where: { companyId, version },
          data: { ...data, version: version + 1 },
        })
      : await this.prisma.businessSettings.createMany({
          data: [{ companyId, ...data, version: 1 }],
          skipDuplicates: true,
        });
    if (written.count === 0) throw conflict();
    return { noticeHours, gapMinutes, version: version + 1 };
  }

  private stored(companyId: string): Promise<BookingSettings | null> {
    return this.prisma.businessSettings.findUnique({ where: { companyId }, select: FIELDS });
  }

  /** Quien no es del negocio recibe 404. */
  private async member(companyId: string, userId: string) {
    const found = UUID.test(companyId) ? (await this.organizations.booker({ userId, offeringCompanyId: companyId })).offering : null;
    if (!found?.role) throw Problems.notFound();
    return found;
  }
}
