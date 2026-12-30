import { type DynamicModule, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { CorrelationIdMiddleware, ProblemFilter } from '@spaceglobal/service-kit';
import { ChargesModule } from './charges/charges.module.js';
import type { AppConfig } from './config/config.js';
import { ConfigModule } from './config/config.module.js';
import { HealthModule } from './health/health.module.js';
import { PersistenceModule } from './infrastructure/persistence/persistence.module.js';
import { RefundsModule } from './refunds/refunds.module.js';

@Module({})
export class AppModule implements NestModule {
  /** `config` se pasa en las pruebas; en producción se lee del entorno y de /run/secrets. */
  static forRoot(config?: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [ConfigModule.forRoot(config), PersistenceModule, HealthModule, ChargesModule, RefundsModule],
      providers: [{ provide: APP_FILTER, useClass: ProblemFilter }],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*path');
  }
}
