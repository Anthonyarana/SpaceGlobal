// R3 T443: /public/* (catalog-api.yaml). Sin sesión ni cookies: lo ve cualquiera.
import { Controller, Get, Header, Param, Query, Req, Res } from '@nestjs/common';
import {
  PHOTO_SIZES,
  type PhotoSize,
  type PublicList,
  type PublicListQuery,
  publicListQuerySchema,
  type PublicOffer,
} from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';
import { sendPhoto } from '../images/send-photo.js';
import { PublicService } from './public.service.js';

const isSize = (value: string): value is PhotoSize => (PHOTO_SIZES as readonly string[]).includes(value);

@Controller('public')
export class PublicController {
  constructor(private readonly catalog: PublicService) {}

  @Get('offers')
  @Header('Cache-Control', 'no-store')
  list(@Query(new ZodValidationPipe(publicListQuerySchema)) query: PublicListQuery): Promise<PublicList> {
    return this.catalog.list(query);
  }

  @Get('offers/:offerId')
  @Header('Cache-Control', 'no-store')
  offer(@Param('offerId') offerId: string): Promise<PublicOffer> {
    return this.catalog.offer(offerId);
  }

  @Get('photos/:photoId/:size')
  async photo(
    @Param('photoId') photoId: string,
    @Param('size') size: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    if (!isSize(size)) throw Problems.notFound();
    await sendPhoto(req, res, await this.catalog.photo(photoId, size), size);
  }
}
