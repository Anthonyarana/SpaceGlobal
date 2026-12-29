// R4 T523: POST /internal/offers/bookable (internal-api.yaml). Reservas lo pide antes de guardar un horario.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type BookableOffer, type BookableOfferQuery, bookableOfferQuerySchema } from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { ReservationsTokenGuard } from '../resources/reservations-token.guard.js';
import { BookingService } from './booking.service.js';

@Controller('internal/offers')
@UseGuards(ReservationsTokenGuard)
export class InternalOffersController {
  constructor(private readonly booking: BookingService) {}

  @Post('bookable')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  bookable(@Body(new ZodValidationPipe(bookableOfferQuerySchema)) body: BookableOfferQuery): Promise<BookableOffer> {
    return this.booking.bookable(body.offerId);
  }
}
