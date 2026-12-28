// R3 T434: POST /internal/resources/access (internal-api.yaml). Lo que reservas necesita para decidir: el papel de la
// persona, si puede cambiar, la zona del lugar y las unidades. Se pregunta en cada petición.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type ResourceAccess, type ResourceAccessQuery, resourceAccessQuerySchema } from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { OrganizationsClient } from '../organizations-client/organizations-client.js';
import { ReservationsTokenGuard } from './reservations-token.guard.js';

@Controller('internal/resources')
@UseGuards(ReservationsTokenGuard)
export class InternalResourcesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizations: OrganizationsClient,
  ) {}

  @Post('access')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async access(@Body(new ZodValidationPipe(resourceAccessQuerySchema)) body: ResourceAccessQuery): Promise<ResourceAccess> {
    const resource = await this.prisma.resource.findFirst({
      where: { id: body.resourceId, archivedAt: null },
      select: {
        companyId: true,
        establishmentId: true,
        timeZone: true,
        offer: { select: { status: true, minimumHours: true } },
        units: { where: { removedAt: null }, select: { id: true } },
      },
    });
    if (!resource) throw Problems.notFound();
    const access = await this.organizations.access(body.userId, resource.companyId);
    if (!access) throw Problems.notFound();
    const place = access.establishments.find((e) => e.establishmentId === resource.establishmentId);
    return {
      role: access.role,
      canEdit: access.role === 'ADMINISTRATOR' && access.verified,
      timeZone: place?.timeZone ?? resource.timeZone,
      published: resource.offer?.status === 'PUBLISHED',
      // Reservas lo usa para no dejar un horario donde ya no quepa (FR-012).
      minimumHours: resource.offer?.minimumHours ?? null,
      unitIds: resource.units.map((u) => u.id),
    };
  }
}
