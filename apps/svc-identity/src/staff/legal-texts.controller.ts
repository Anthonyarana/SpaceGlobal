// R2B fase 6B: /legal-texts (identity-api-r2b.yaml). A quien no tiene el permiso, 404 (FR-005).
import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import {
  type LegalTexts,
  type LegalTextType,
  legalTextTypeSchema,
  type PublishLegalText,
  publishLegalTextSchema,
  type SaveLegalDraft,
  saveLegalDraftSchema,
} from '@spaceglobal/contracts';
import { RequirePermission } from '@spaceglobal/service-kit';
import { Problems } from '../infrastructure/http/problem.js';
import { ZodValidationPipe } from '../infrastructure/http/zod-validation.pipe.js';
import { CurrentSession, SessionGuard } from '../sessions/session.guard.js';
import type { ActiveSession } from '../sessions/session.service.js';
import { LegalTextsService } from './legal-texts.service.js';

function textType(value: string): LegalTextType {
  const parsed = legalTextTypeSchema.safeParse(value);
  if (!parsed.success) throw Problems.notFound();
  return parsed.data;
}

@Controller('legal-texts')
@UseGuards(SessionGuard)
@RequirePermission('TEXTOS_LEGALES_ADMINISTRAR')
export class LegalTextsController {
  constructor(private readonly texts: LegalTextsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  list(): Promise<LegalTexts> {
    return this.texts.list();
  }

  @Put(':type/draft')
  @Header('Cache-Control', 'no-store')
  save(
    @CurrentSession() session: ActiveSession,
    @Param('type') type: string,
    @Body(new ZodValidationPipe(saveLegalDraftSchema)) body: SaveLegalDraft,
  ): Promise<{ draftVersion: number }> {
    return this.texts.save(session.userId, textType(type), body);
  }

  @Post(':type/publish')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  publish(
    @CurrentSession() session: ActiveSession,
    @Param('type') type: string,
    @Body(new ZodValidationPipe(publishLegalTextSchema)) body: PublishLegalText,
  ): Promise<{ version: string }> {
    return this.texts.publish(session.userId, textType(type), body.draftVersion);
  }
}
