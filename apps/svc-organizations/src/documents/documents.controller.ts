// R2B T327: rutas de organizations-api-r2b.yaml. Solo quien administra el negocio (spec 003, FR-017): un miembro
// recibe 403 y cualquier otra persona 404.
import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import {
  type CompanyDocuments,
  DOCUMENT_MAX_BYTES,
  type DocumentType,
  documentTypeSchema,
  type SubmitVerification,
  submitVerificationSchema,
  type VerifiedSession,
} from '@spaceglobal/contracts';
import { Problems, ZodValidationPipe } from '@spaceglobal/service-kit';
import type { Request, Response } from 'express';
import { CurrentSession, SessionGuard } from '../identity-client/session.guard.js';
import { AdministratorOnly, MembershipGuard } from '../team/membership.guard.js';
import { DocumentsService } from './documents.service.js';
import { discardBody } from './request-body.js';
import { sendDocument } from './send-document.js';

function documentType(value: string): DocumentType {
  const parsed = documentTypeSchema.safeParse(value);
  if (!parsed.success) throw Problems.notFound();
  return parsed.data;
}

@Controller('companies/:companyId')
@UseGuards(SessionGuard, MembershipGuard)
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get('documents')
  @AdministratorOnly()
  @Header('Cache-Control', 'no-store')
  list(@Param('companyId') companyId: string): Promise<CompanyDocuments> {
    return this.documents.list(companyId);
  }

  @Get('documents/:type')
  @AdministratorOnly()
  async view(@Param('companyId') companyId: string, @Param('type') type: string, @Res() res: Response): Promise<void> {
    await sendDocument(res, await this.documents.view(companyId, documentType(type)));
  }

  @Put('documents/:type')
  @AdministratorOnly()
  @Header('Cache-Control', 'no-store')
  async upload(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Param('type') type: string,
    @Req() req: Request,
  ): Promise<CompanyDocuments> {
    try {
      return await this.documents.upload(session.userId, companyId, documentType(type), req);
    } catch (error) {
      // Nginx no deja pasar más de 5 MB; el doble es solo un tope por si algo llegara sin ese límite.
      await discardBody(req, 2 * DOCUMENT_MAX_BYTES);
      throw error;
    }
  }

  @Post('verification/submit')
  @AdministratorOnly()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  submit(
    @CurrentSession() session: VerifiedSession,
    @Param('companyId') companyId: string,
    @Body(new ZodValidationPipe(submitVerificationSchema)) body: SubmitVerification,
  ): Promise<CompanyDocuments> {
    return this.documents.submit(session.userId, companyId, body.version);
  }
}
