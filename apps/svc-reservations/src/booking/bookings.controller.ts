// R4 T524: POST /bookings (reservations-api.yaml). Guarda un horario 15 minutos.
import { Body, Controller, Header, HttpCode, Post, UseGuards } from '@nestjs/common';
import { type Booking, type BookingInput, bookingInputSchema, type VerifiedSession } from '@spaceglobal/contracts';
import { AnyAccount, ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { HoldsService } from './holds.service.js';

@Controller('bookings')
@UseGuards(SessionGuard)
export class BookingsController {
  constructor(private readonly holds: HoldsService) {}

  @Post()
  // Una cuenta interna recibe un 403 que se lo dice, no un 404.
  @AnyAccount()
  @HttpCode(201)
  @Header('Cache-Control', 'no-store')
  hold(
    @CurrentSession() session: VerifiedSession,
    @Body(new ZodValidationPipe(bookingInputSchema)) body: BookingInput,
  ): Promise<Booking> {
    return this.holds.hold(session, body);
  }
}
