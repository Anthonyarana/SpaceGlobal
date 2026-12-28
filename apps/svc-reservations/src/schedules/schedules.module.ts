import { Module } from '@nestjs/common';
import { InternalListener } from '@spaceglobal/service-kit';
import { ResourceAccessGuard } from '../access/resource-access.guard.js';
import { CatalogClient } from '../catalog-client/catalog-client.js';
import { BlocksService } from './blocks.service.js';
import { CatalogTokenGuard } from './catalog-token.guard.js';
import { InternalSchedulesController } from './internal-schedules.controller.js';
import { SchedulesController } from './schedules.controller.js';
import { SchedulesService } from './schedules.service.js';

@Module({
  controllers: [SchedulesController, InternalSchedulesController],
  providers: [
    SchedulesService,
    BlocksService,
    ResourceAccessGuard,
    CatalogClient,
    CatalogTokenGuard,
    InternalListener,
  ],
})
export class SchedulesModule {}
