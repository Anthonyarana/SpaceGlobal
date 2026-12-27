// R3 T405: POST /internal/catalog/access (specs/004-catalog/contracts/internal-api.yaml). Lo que el catálogo necesita
// para decidir: el papel de la persona, si el negocio está verificado y dónde están sus establecimientos. Sin razón
// social, RUC ni direcciones.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type CatalogAccess, type CatalogAccessQuery, catalogAccessQuerySchema } from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import { PrismaService } from '../infrastructure/persistence/prisma.service.js';
import { CatalogTokenGuard } from './service-token.guard.js';

@Controller('internal/catalog')
@UseGuards(CatalogTokenGuard)
export class InternalCatalogController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('access')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async access(@Body(new ZodValidationPipe(catalogAccessQuerySchema)) body: CatalogAccessQuery): Promise<CatalogAccess> {
    const { userId, companyId } = body;
    const member = await this.prisma.member.findFirst({
      where: { companyId, userId, until: null },
      select: { role: true },
    });
    if (!member) throw Problems.notFound();
    const [file, establishments] = await Promise.all([
      this.prisma.verificationFile.findUnique({ where: { companyId }, select: { status: true } }),
      this.prisma.establishment.findMany({ where: { companyId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    ]);
    return {
      role: member.role === 'ADMINISTRADORA' ? 'ADMINISTRATOR' : 'MEMBER',
      verified: file?.status === 'VERIFICADA',
      establishments: establishments.map((e) => ({
        companyId,
        establishmentId: e.id,
        name: e.name,
        active: e.active,
        country: e.countryCode,
        division: e.divisionCode,
        city: e.cityCode,
        timeZone: e.timeZone,
      })),
    };
  }
}
