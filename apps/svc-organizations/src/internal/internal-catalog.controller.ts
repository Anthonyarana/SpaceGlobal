// R3 T405: POST /internal/catalog/access (specs/004-catalog/contracts/internal-api.yaml). Lo que el catálogo necesita
// para decidir: el papel de la persona, si el negocio está verificado y dónde están sus establecimientos. Sin razón
// social, RUC ni direcciones.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import {
  type CatalogAccess,
  type CatalogAccessQuery,
  catalogAccessQuerySchema,
  type CatalogPlaces,
  type CatalogPlacesQuery,
  catalogPlacesQuerySchema,
  type CatalogVisibility,
  type CatalogVisibilityQuery,
  catalogVisibilityQuerySchema,
} from '@spaceglobal/contracts';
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
      suspended: file?.status === 'SUSPENDIDA',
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

  /**
   * R4 T502: los establecimientos que se pueden mostrar en una ciudad, para filtrar el catálogo. La ciudad solo la sabe
   * este servicio.
   */
  @Post('places')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async places(
    @Body(new ZodValidationPipe(catalogPlacesQuerySchema)) { country, division, city }: CatalogPlacesQuery,
  ): Promise<CatalogPlaces> {
    const here = await this.prisma.establishment.findMany({
      where: { active: true, countryCode: country, divisionCode: division, cityCode: city },
      select: { id: true, companyId: true },
    });
    if (here.length === 0) return { establishmentIds: [] };
    const verified = await this.prisma.verificationFile.findMany({
      where: { companyId: { in: here.map((e) => e.companyId) }, status: 'VERIFICADA' },
      select: { companyId: true },
    });
    const ids = new Set(verified.map((v) => v.companyId));
    return { establishmentIds: here.filter((e) => ids.has(e.companyId)).map((e) => e.id) };
  }

  /**
   * R3 T443: de esos lugares, cuáles se pueden mostrar al público: negocio verificado y establecimiento activo. El
   * catálogo pregunta en cada consulta, así una suspensión rige en la siguiente (SC-005).
   */
  @Post('visibility')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async visibility(
    @Body(new ZodValidationPipe(catalogVisibilityQuerySchema)) { pairs }: CatalogVisibilityQuery,
  ): Promise<CatalogVisibility> {
    if (pairs.length === 0) return { visible: [] };
    const verified = await this.prisma.verificationFile.findMany({
      where: { companyId: { in: pairs.map((p) => p.companyId) }, status: 'VERIFICADA' },
      select: { companyId: true },
    });
    const ids = new Set(verified.map((v) => v.companyId));
    const wanted = pairs.filter((p) => ids.has(p.companyId));
    if (wanted.length === 0) return { visible: [] };
    const establishments = await this.prisma.establishment.findMany({
      where: { active: true, OR: wanted.map((p) => ({ id: p.establishmentId, companyId: p.companyId })) },
    });
    return {
      visible: establishments.map((e) => ({
        companyId: e.companyId,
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
