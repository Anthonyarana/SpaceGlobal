// R4 (reservations-api.yaml): guardar un horario 15 minutos, pagarlo y ver lo propio.
import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  type Booking,
  type BookingDetail,
  type BookingInput,
  bookingInputSchema,
  type BookingList,
  type BookingListQuery,
  bookingListQuerySchema,
  type CurrentBooking,
  type PaymentInput,
  paymentInputSchema,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { AnyAccount, ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { HoldsService } from './holds.service.js';
import { MyBookingsService } from './my-bookings.service.js';
import { PaymentsService } from './payments.service.js';

@Controller('bookings')
@UseGuards(SessionGuard)
export class BookingsController {
  constructor(
    private readonly holds: HoldsService,
    private readonly mine: MyBookingsService,
    private readonly payments: PaymentsService,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentSession() session: VerifiedSession,
    @Query(new ZodValidationPipe(bookingListQuerySchema)) query: BookingListQuery,
  ): Promise<BookingList> {
    return this.mine.list(session.userId, query);
  }

  // Antes que la del id: «current» no es una reserva.
  @Get('current')
  @Header('Cache-Control', 'no-store')
  current(@CurrentSession() session: VerifiedSession): Promise<CurrentBooking> {
    return this.mine.current(session.userId);
  }

  @Get(':bookingId')
  @Header('Cache-Control', 'no-store')
  detail(@CurrentSession() session: VerifiedSession, @Param('bookingId') bookingId: string): Promise<BookingDetail> {
    return this.mine.detail(session.userId, bookingId);
  }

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

  // El pago es simulado: no llega ningún dato de pago y el monto lo pone el servidor.
  @Post(':bookingId/payment')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  pay(
    @CurrentSession() session: VerifiedSession,
    @Param('bookingId') bookingId: string,
    @Body(new ZodValidationPipe(paymentInputSchema)) body: PaymentInput,
  ): Promise<Booking> {
    return this.payments.pay(session.userId, bookingId, body);
  }
}
