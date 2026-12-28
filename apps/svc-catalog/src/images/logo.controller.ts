// R3 T412: /companies/{companyId}/logo (catalog-api.yaml). Por ahora el logo solo lo ve su negocio; el público lo verá
// en lo publicado, con su propia ruta.
import { Controller, Delete, Get, Header, HttpCode, Param, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import {
  PHOTO_SIZES,
  type PhotoSize,
  type Profile,
  type VerifiedSession,
  versionQuerySchema,
} from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';
import { ChangesCatalog, CompanyAccessGuard } from '../access/company-access.guard.js';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { LogoService } from './logo.service.js';
import { sendPhoto } from './send-photo.js';
import { withUpload } from './upload.js';

const isSize = (value: string): value is PhotoSize => (PHOTO_SIZES as readonly string[]).includes(value);

@Controller('companies/:companyId/logo')
@UseGuards(SessionGuard, CompanyAccessGuard)
export class LogoController {
  constructor(private readonly logos: LogoService) {}

  @Put()
  @ChangesCatalog()
  @Header('Cache-Control', 'no-store')
  put(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Query(new ZodValidationPipe(versionQuerySchema)) query: { version: number },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Profile> {
    return withUpload(req, res, (signal) => this.logos.put(companyId, session.userId, query.version, req, signal));
  }

  @Delete()
  @ChangesCatalog()
  @HttpCode(204)
  remove(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Query(new ZodValidationPipe(versionQuerySchema)) query: { version: number },
  ): Promise<void> {
    return this.logos.remove(companyId, session.userId, query.version);
  }

  @Get(':size')
  async view(
    @Param('companyId') companyId: string,
    @Param('size') size: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    if (!isSize(size)) throw Problems.notFound();
    await sendPhoto(req, res, await this.logos.open(companyId, size), size);
  }
}
