import { Global, Module } from '@nestjs/common';
import { CleanupService } from './cleanup.service.js';
import { PrismaService } from './prisma.service.js';

@Global()
@Module({
  providers: [PrismaService, CleanupService],
  exports: [PrismaService, CleanupService],
})
export class PersistenceModule {}
