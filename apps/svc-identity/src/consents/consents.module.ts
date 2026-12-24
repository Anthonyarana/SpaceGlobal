import { Module } from '@nestjs/common';
import { ConsentsRepository } from './consents.repository.js';
import { ConsentsService } from './consents.service.js';
import { LegalDocumentsService } from './legal-documents.service.js';

@Module({
  providers: [LegalDocumentsService, ConsentsRepository, ConsentsService],
  exports: [LegalDocumentsService, ConsentsRepository, ConsentsService],
})
export class ConsentsModule {}
