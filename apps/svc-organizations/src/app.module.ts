import { type DynamicModule, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { CorrelationIdMiddleware, ProblemFilter } from '@spaceglobal/service-kit';
import type { AppConfig } from './config/config.js';
import { ConfigModule } from './config/config.module.js';
import { ActivityModule } from './activity/activity.module.js';
import { HealthModule } from './health/health.module.js';
import { OriginGuard } from './infrastructure/http/origin.guard.js';
import { CompaniesModule } from './companies/companies.module.js';
import { InternalModule } from './internal/internal.module.js';
import { IdentityClientModule } from './identity-client/identity-client.module.js';
import { PersistenceModule } from './infrastructure/persistence/persistence.module.js';

@Module({})
export class AppModule implements NestModule {
  /** `config` se pasa en las pruebas; en producción se lee del entorno y de /run/secrets. */
  static forRoot(config?: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [ConfigModule.forRoot(config), PersistenceModule, ActivityModule, HealthModule, IdentityClientModule, CompaniesModule, InternalModule],
      providers: [
        { provide: APP_FILTER, useClass: ProblemFilter },
        { provide: APP_GUARD, useClass: OriginGuard },
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*path');
  }
}
