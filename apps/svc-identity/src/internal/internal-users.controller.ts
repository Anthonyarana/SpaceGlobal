// R2 T158: operationId displayUsersInternal. Entrega solo lo pedido, nunca el teléfono (FR-039), y cada llamada
// queda registrada sin valores legibles (constitución, principio IX, regla 6). Si no se puede registrar, no entrega.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  type DisplayedUser,
  type DisplayPurpose,
  type DisplayUsers,
  displayUsersSchema,
  type PrivacyNoticeQuery,
  privacyNoticeQuerySchema,
  type PrivacyNoticeStatus,
  type StaffRole,
} from '@spaceglobal/contracts';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { ConsentsService } from '../consents/consents.service.js';
import { PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { StaffRolesService } from '../staff/staff-roles.service.js';
import { AllowServices, forbiddenService, ServiceCaller, type ServiceName, ServiceTokenGuard } from './service-token.guard.js';

const PURPOSE_CODE: Record<DisplayPurpose, string> = {
  TEAM: 'EQUIPO',
  INVITATION_PREVIEW: 'VISTA_PREVIA_INVITACION',
  INVITATION_LIST: 'LISTA_INVITACIONES',
  VERIFICATION_HISTORY: 'HISTORIAL_VERIFICACION',
  STAFF_ACTIVITY: 'HISTORIAL_DE_NEGOCIOS',
  INVENTORY_HISTORY: 'HISTORIAL_DE_INVENTARIO',
  COMPANY_BOOKINGS: 'RESERVAS_DEL_NEGOCIO',
  RESERVATION_RECEIVED: 'RESERVAS_RECIBIDAS',
};

/** Las finalidades propias de un servicio: solo él las usa, no usa otras y pide solo los campos de cada una. */
const OWN_PURPOSES: Partial<Record<ServiceName, Partial<Record<DisplayPurpose, readonly string[]>>>> = {
  catalog: { INVENTORY_HISTORY: ['name'] },
  // R4: el nombre de quien reservó por un negocio; y nombre y correo para el negocio que ofrece (FR-031).
  reservations: { COMPANY_BOOKINGS: ['name'], RESERVATION_RECEIVED: ['name', 'email'] },
};
const RESERVED = new Set(Object.values(OWN_PURPOSES).flatMap((purposes) => Object.keys(purposes)));

@Controller('internal/users')
@UseGuards(ServiceTokenGuard)
export class InternalUsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: PersonalDataCipher,
    private readonly activity: ActivityService,
    private readonly consents: ConsentsService,
    private readonly staffRoles: StaffRolesService,
  ) {}

  /** operationId: privacyNoticeStatusInternal (spec 003, FR-019). Solo responde sí o no. */
  @Post('privacy-notice')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async privacyNotice(
    @Body(new ZodValidationPipe(privacyNoticeQuerySchema))
    body: PrivacyNoticeQuery,
  ): Promise<PrivacyNoticeStatus> {
    return { shown: await this.consents.hasCurrentPrivacyNotice(body.userId) };
  }

  /** operationId: staffRolesInternal (spec 003, FR-027). Solo identificadores y fechas: no hay datos que registrar. */
  @Post('staff-roles')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  staffRolesList(): Promise<StaffRole[]> {
    return this.staffRoles.list();
  }

  @Post('display')
  @AllowServices('organizations', 'catalog', 'reservations')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async display(
    @Body(new ZodValidationPipe(displayUsersSchema)) body: DisplayUsers,
    @ServiceCaller() caller: ServiceName,
  ): Promise<DisplayedUser[]> {
    // Catálogo (FR-042) y reservas (R4) solo piden lo de sus finalidades.
    const own = OWN_PURPOSES[caller];
    const allowed = own?.[body.purpose];
    if (own ? !allowed || body.fields.some((f) => !allowed.includes(f)) : RESERVED.has(body.purpose)) {
      throw forbiddenService();
    }
    const withName = body.fields.includes('name');
    const withEmail = body.fields.includes('email');
    const users = await this.prisma.user.findMany({
      where: { id: { in: body.userIds } },
      select: { id: true, nameEncrypted: true, emailEncrypted: true },
    });
    await this.activity.record({
      action: ActivityAction.PERSONAL_DATA_READ,
      actorId: body.requesterUserId ?? null,
      reason: PURPOSE_CODE[body.purpose],
      fields: [...(withName ? (['nombre'] as const) : []), ...(withEmail ? (['correo'] as const) : [])],
      detail: { servicio: `svc-${caller}`, cantidad: users.length },
    });
    return users.map((u) => ({
      userId: u.id,
      ...(withName ? { name: this.cipher.decrypt(u.nameEncrypted, 'usuario.nombre') } : {}),
      ...(withEmail ? { email: this.cipher.decrypt(u.emailEncrypted, 'usuario.correo') } : {}),
    }));
  }
}
