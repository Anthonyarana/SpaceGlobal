// R2B T334 a T336: /reviews (organizations-api-r2b.yaml). Solo personal; a quien no tiene el permiso, 404 (FR-005).
// Los permisos salen de la base: un rol creado desde el panel vale igual que los de siempre.
import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import {
  type CompanyDecision,
  companyDecisionSchema,
  type DocumentReview,
  documentReviewSchema,
  type FinishReview,
  finishReviewSchema,
  type ReviewDetail,
  type ReviewList,
  type ReviewSummary,
  type VerificationStatus,
  verificationStatusSchema,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { InternalAccount, Problems, RequirePermission, ZodValidationPipe } from '@spaceglobal/service-kit';
import type { Response } from 'express';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { ReviewsService } from './reviews.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIME = { PDF: 'application/pdf', JPG: 'image/jpeg', PNG: 'image/png' } as const;

function uuid(value: string): string {
  if (!UUID.test(value)) throw Problems.notFound();
  return value;
}

@Controller('reviews')
@UseGuards(SessionGuard)
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @RequirePermission('NEGOCIOS_VER')
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentSession() session: VerifiedSession,
    @Query('status') status?: string,
    @Query('page') page?: string,
  ): Promise<ReviewList> {
    const parsed = verificationStatusSchema.safeParse(status ?? 'IN_REVIEW');
    const number = Number(page ?? 1);
    if (!parsed.success || !Number.isInteger(number) || number < 1 || number > 10_000) {
      throw Problems.validation([{ field: parsed.success ? 'page' : 'status', code: 'invalid' }]);
    }
    return this.reviews.list(session.userId, parsed.data satisfies VerificationStatus, number);
  }

  /** Solo cantidades: la ve quien ve negocios y el administrador general (FR-038). */
  @Get('summary')
  @InternalAccount()
  @Header('Cache-Control', 'no-store')
  summary(@CurrentSession() session: VerifiedSession): Promise<ReviewSummary> {
    if (!session.permissions.some((p) => p === 'NEGOCIOS_VER' || p === 'CUENTAS_ADMINISTRAR')) throw Problems.notFound();
    return this.reviews.summary();
  }

  @Get(':companyId')
  @RequirePermission('NEGOCIOS_VER')
  @Header('Cache-Control', 'no-store')
  detail(@CurrentSession() session: VerifiedSession, @Param('companyId') companyId: string): Promise<ReviewDetail> {
    return this.reviews.detail(session.userId, uuid(companyId));
  }

  @Get(':companyId/documents/:documentId')
  @RequirePermission('NEGOCIOS_VER')
  async document(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('documentId') documentId: string,
    @Res() res: Response,
  ): Promise<void> {
    const file = await this.reviews.document(session.userId, uuid(companyId), uuid(documentId));
    res.setHeader('Content-Type', MIME[file.format]);
    res.setHeader(
      'Content-Disposition',
      `${file.format === 'PDF' ? 'attachment' : 'inline'}; filename="documento-${file.type.toLowerCase()}.${file.format.toLowerCase()}"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.end(file.content);
  }

  @Post(':companyId/documents/:documentId/review')
  @RequirePermission('DOCUMENTOS_REVISAR')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  review(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('documentId') documentId: string,
    @Body(new ZodValidationPipe(documentReviewSchema)) body: DocumentReview,
  ): Promise<ReviewDetail> {
    return this.reviews.reviewDocument(session.userId, uuid(companyId), uuid(documentId), body);
  }

  @Post(':companyId/finish')
  @RequirePermission('DOCUMENTOS_REVISAR')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  finish(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Body(new ZodValidationPipe(finishReviewSchema)) body: FinishReview,
  ): Promise<ReviewDetail> {
    return this.reviews.finish(session.userId, uuid(companyId), body);
  }

  @Post(':companyId/decisions')
  @RequirePermission('NEGOCIOS_DECIDIR')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  decide(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Body(new ZodValidationPipe(companyDecisionSchema)) body: CompanyDecision,
  ): Promise<ReviewDetail> {
    return this.reviews.decide(session.userId, uuid(companyId), body);
  }
}
