// T070: operaciones de /me del contrato identity-api.yaml: updateMe, changeEmail, changePassword y listConsents.
// getMe sigue en AccountsController (T046). Todas exigen una sesión vigente y actúan solo sobre su cuenta (FR-023);
// las que cambian datos exigen además un Origin permitido (OriginGuard global, research.md §5).
// R2B: una cuenta interna solo cambia su contraseña aquí; lo demás le responde 404 (spec 003, FR-006).
import { Body, Controller, Get, Header, HttpCode, Patch, Post, Put, UseGuards } from '@nestjs/common';
import {
  type AcknowledgePrivacy,
  acknowledgePrivacySchema,
  type ChangeEmail,
  type LegalAcceptance,
  legalAcceptanceSchema,
  changeEmailSchema,
  type ChangePassword,
  changePasswordSchema,
  type Consent,
  type Me,
  type UpdateMe,
  updateMeSchema,
  type UpdateMyLocation,
  updateMyLocationSchema,
} from '@spaceglobal/contracts';
import { AnyAccount } from '@spaceglobal/service-kit';
import { ConsentsService } from '../consents/consents.service.js';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { AllowWithPendingLegal, CurrentSession, SessionGuard } from '../sessions/session.guard.js';
import type { ActiveSession } from '../sessions/session.service.js';
import { AllowWithoutCountry, CountryRequiredGuard } from './country-required.guard.js';
import { CredentialsService } from './credentials.service.js';
import { MeService } from './me.service.js';

@Controller('me')
@UseGuards(SessionGuard, CountryRequiredGuard)
export class MeController {
  constructor(
    private readonly me: MeService,
    private readonly credentials: CredentialsService,
    private readonly consents: ConsentsService,
  ) {}

  /** operationId: updateMe (FR-019). 409 si los datos cambiaron desde que se leyeron. */
  @Patch()
  @Header('Cache-Control', 'no-store')
  updateMe(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(updateMeSchema)) body: UpdateMe,
  ): Promise<Me> {
    return this.me.update(session.userId, body);
  }

  /** operationId: updateMyLocation (R2 FR-007, FR-008, FR-045). */
  @Put('location')
  @AllowWithoutCountry()
  @Header('Cache-Control', 'no-store')
  updateLocation(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(updateMyLocationSchema)) body: UpdateMyLocation,
  ): Promise<Me> {
    return this.me.updateLocation(session.userId, body);
  }

  /** operationId: changeEmail (FR-002, FR-019, FR-020). */
  @Put('email')
  @Header('Cache-Control', 'no-store')
  changeEmail(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(changeEmailSchema)) body: ChangeEmail,
  ): Promise<Me> {
    return this.credentials.changeEmail(session, body);
  }

  /** operationId: changePassword (FR-020, FR-021). 204; se cierran las demás sesiones. */
  @Put('password')
  @AnyAccount()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  changePassword(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(changePasswordSchema)) body: ChangePassword,
  ): Promise<void> {
    return this.credentials.changePassword(session, body);
  }

  /** operationId: acceptLegalTexts (spec 003, FR-041): la persona leyó los textos vigentes. */
  @Post('legal-acceptance')
  @AllowWithPendingLegal()
  @AllowWithoutCountry()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  acceptLegal(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(legalAcceptanceSchema)) body: LegalAcceptance,
  ): Promise<void> {
    return this.consents.accept(session.userId, body);
  }

  /** operationId: acknowledgePrivacyNotice (spec 003, FR-019): se le mostró el aviso vigente. */
  @Post('privacy-notice')
  @AllowWithPendingLegal()
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  acknowledgePrivacy(
    @CurrentSession() session: ActiveSession,
    @Body(new ZodValidationPipe(acknowledgePrivacySchema)) body: AcknowledgePrivacy,
  ): Promise<void> {
    return this.consents.acknowledgePrivacyNotice(session.userId, body.privacyDocumentId);
  }

  /** operationId: listConsents (FR-018, FR-026). */
  @Get('consents')
  @AllowWithoutCountry()
  @Header('Cache-Control', 'no-store')
  listConsents(@CurrentSession() session: ActiveSession): Promise<Consent[]> {
    return this.consents.listOwn(session.userId);
  }
}
