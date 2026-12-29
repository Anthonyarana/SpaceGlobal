// R4 T511: /companies/{companyId}/booking-settings (specs/005-reservations/contracts/reservations-api.yaml).
import { Body, Controller, Get, Header, Param, Put, UseGuards } from '@nestjs/common';
import { type BookingSettings, bookingSettingsInputSchema, type VerifiedSession } from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { SettingsService } from './settings.service.js';

@Controller('companies/:companyId/booking-settings')
@UseGuards(SessionGuard)
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  get(@Param('companyId') companyId: string, @CurrentSession() session: VerifiedSession): Promise<BookingSettings> {
    return this.settings.get(companyId, session.userId);
  }

  @Put()
  @Header('Cache-Control', 'no-store')
  save(
    @Param('companyId') companyId: string,
    @CurrentSession() session: VerifiedSession,
    @Body(new ZodValidationPipe(bookingSettingsInputSchema)) body: BookingSettings,
  ): Promise<BookingSettings> {
    return this.settings.save(companyId, session.userId, body);
  }
}
