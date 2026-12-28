// R3 T442: /companies/{companyId}/resources/{resourceId}/offer (catalog-api.yaml).
import { Body, Controller, Header, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import {
  type CatalogAccess,
  type Offer,
  type OfferInput,
  offerInputSchema,
  type OfferPublish,
  offerPublishSchema,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { ZodValidationPipe } from '@spaceglobal/service-kit';
import { Access, ChangesCatalog, CompanyAccessGuard } from '../access/company-access.guard.js';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { OffersService } from './offers.service.js';

@Controller('companies/:companyId/resources/:resourceId/offer')
@UseGuards(SessionGuard, CompanyAccessGuard)
export class OffersController {
  constructor(private readonly offers: OffersService) {}

  @Put()
  @ChangesCatalog()
  @Header('Cache-Control', 'no-store')
  save(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Body(new ZodValidationPipe(offerInputSchema)) body: OfferInput,
  ): Promise<Offer> {
    return this.offers.save(companyId, resourceId, session.userId, body);
  }

  @Post('publish')
  @ChangesCatalog()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  publish(
    @CurrentSession() session: VerifiedSession,
    @Access() access: CatalogAccess,
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
    @Body(new ZodValidationPipe(offerPublishSchema)) body: OfferPublish,
  ): Promise<Offer> {
    return this.offers.publish(companyId, resourceId, session.userId, access, body.version);
  }

  @Post('pause')
  @ChangesCatalog()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  pause(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('resourceId') resourceId: string,
  ): Promise<Offer> {
    return this.offers.pause(companyId, resourceId, session.userId);
  }
}
