import { Module } from '@nestjs/common';
import { ConsentsRepository } from './consents.repository.js';
import { LegalDocumentsService } from './legal-documents.service.js';

@Module({
  providers: [LegalDocumentsService, ConsentsRepository],
  exports: [LegalDocumentsService, ConsentsRepository],
})
export class ConsentsModule {}
