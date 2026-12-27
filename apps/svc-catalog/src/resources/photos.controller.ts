// R3 T419: /companies/{companyId}/resources/{resourceId}/photos (catalog-api.yaml). Por ahora las fotos solo las ve su
// negocio; el público las verá en lo publicado, con su propia ruta.
import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Put, Req, Res, UseGuards } from '@nestjs/common';
import { PHOTO_SIZES, type PhotoSize, type PhotoUpdate, photoUpdateSchema, type ResourcePhoto } from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';
import { ChangesCatalog, CompanyAccessGuard } from '../access/company-access.guard.js';
import { sendPhoto } from '../images/send-photo.js';
import { withUpload } from '../images/upload.js';
import { SessionGuard } from '../identity-client/session.guard.js';
import { ResourcePhotosService } from './photos.service.js';

const isSize = (value: string): value is PhotoSize => (PHOTO_SIZES as readonly string[]).includes(value);

@Controller('companies/:companyId/resources/:resourceId/photos/:photoId')
@UseGuards(SessionGuard, CompanyAccessGuard)
export class ResourcePhotosController {
  constructor(private readonly photos: ResourcePhotosService) {}

  @Put()
  @ChangesCatalog()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  put(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Param('photoId') photoId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ResourcePhoto> {
    return withUpload(req, res, (signal) => this.photos.put(companyId, resourceId, photoId, req, signal));
  }

  @Patch()
  @ChangesCatalog()
  @Header('Cache-Control', 'no-store')
  async change(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Param('photoId') photoId: string,
    @Body(new ZodValidationPipe(photoUpdateSchema)) body: PhotoUpdate,
  ): Promise<{ photos: ResourcePhoto[] }> {
    return { photos: await this.photos.change(companyId, resourceId, photoId, body) };
  }

  @Delete()
  @ChangesCatalog()
  @HttpCode(204)
  remove(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Param('photoId') photoId: string,
  ): Promise<void> {
    return this.photos.remove(companyId, resourceId, photoId);
  }

  @Get(':size')
  async view(
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Param('photoId') photoId: string,
    @Param('size') size: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    if (!isSize(size)) throw Problems.notFound();
    await sendPhoto(req, res, await this.photos.open(companyId, resourceId, photoId, size), size);
  }
}
