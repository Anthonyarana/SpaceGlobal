// R3 T443: /public/* (catalog-api.yaml). Sin sesión ni cookies: lo ve cualquiera.
import { Controller, Get, Header, Param, Query, Req, Res } from '@nestjs/common';
import {
  type AvailabilityRequest,
  availabilityRequestSchema,
  PHOTO_SIZES,
  type PhotoSize,
  type PublicAvailability,
  type PublicList,
  type PublicListQuery,
  publicListQuerySchema,
  type PublicOffer,
  type Quote,
  type QuoteRequest,
  quoteRequestSchema,
} from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';
import { sendPhoto } from '../images/send-photo.js';
import { BookingService } from './booking.service.js';
import { PublicService } from './public.service.js';

const isSize = (value: string): value is PhotoSize => (PHOTO_SIZES as readonly string[]).includes(value);

@Controller('public')
export class PublicController {
  constructor(
    private readonly catalog: PublicService,
    private readonly booking: BookingService,
  ) {}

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

  @Get('offers/:offerId/availability')
  @Header('Cache-Control', 'no-store')
  availability(
    @Param('offerId') offerId: string,
    @Query(new ZodValidationPipe(availabilityRequestSchema)) query: AvailabilityRequest,
  ): Promise<PublicAvailability> {
    return this.booking.availability(offerId, query);
  }

  @Get('offers/:offerId/quote')
  @Header('Cache-Control', 'no-store')
  quote(
    @Param('offerId') offerId: string,
    @Query(new ZodValidationPipe(quoteRequestSchema)) query: QuoteRequest,
  ): Promise<Quote> {
    return this.booking.quote(offerId, query);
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
