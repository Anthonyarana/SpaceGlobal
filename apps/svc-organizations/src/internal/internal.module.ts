import { Module } from '@nestjs/common';
import { InternalListener } from '@spaceglobal/service-kit';
import { InternalCatalogController } from './internal-catalog.controller.js';
import { CatalogTokenGuard } from './service-token.guard.js';

@Module({
  controllers: [InternalCatalogController],
  providers: [InternalListener, CatalogTokenGuard],
})
export class InternalModule {}
