// R3 T412: /companies/{companyId}/logo (catalog-api.yaml). Por ahora el logo solo lo ve su negocio; el público lo verá
// en lo publicado, con su propia ruta.
import { Controller, Delete, Get, Header, HttpCode, Param, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { PHOTO_MAX_BYTES, PHOTO_SIZES, type PhotoSize, type Profile, versionQuerySchema } from '@spaceglobal/contracts';
import { discardBody, Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';
import { ChangesCatalog, CompanyAccessGuard } from '../access/company-access.guard.js';
import { SessionGuard } from '../identity-client/session.guard.js';
import { LogoService } from './logo.service.js';
import { sendPhoto } from './send-photo.js';

const isSize = (value: string): value is PhotoSize => (PHOTO_SIZES as readonly string[]).includes(value);

@Controller('companies/:companyId/logo')
@UseGuards(SessionGuard, CompanyAccessGuard)
export class LogoController {
  constructor(private readonly logos: LogoService) {}

  @Put()
  @ChangesCatalog()
  @Header('Cache-Control', 'no-store')
  async put(
    @Param('companyId') companyId: string,
    @Query(new ZodValidationPipe(versionQuerySchema)) query: { version: number },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Profile> {
    const gone = new AbortController();
    res.once('close', () => gone.abort());
    try {
      return await this.logos.put(companyId, query.version, req, gone.signal);
    } catch (error) {
      // Sin guardar nada en memoria: para que quien la envía reciba el motivo y no un corte.
      await discardBody(req, 2 * PHOTO_MAX_BYTES);
      throw error;
    }
  }

  @Delete()
  @ChangesCatalog()
  @HttpCode(204)
  remove(
    @Param('companyId') companyId: string,
    @Query(new ZodValidationPipe(versionQuerySchema)) query: { version: number },
  ): Promise<void> {
    return this.logos.remove(companyId, query.version);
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
