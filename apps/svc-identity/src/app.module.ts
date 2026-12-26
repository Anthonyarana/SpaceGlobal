import { type DynamicModule, type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ActivationsModule } from './activations/activations.module.js';
import { AccountsModule } from './accounts/accounts.module.js';
import { ActivityModule } from './activity/activity.module.js';
import type { AppConfig } from './config/config.js';
import { ConfigModule } from './config/config.module.js';
import { InternalModule } from './internal/internal.module.js';
import { HealthModule } from './health/health.module.js';
import { CorrelationIdMiddleware } from './infrastructure/http/correlation-id.middleware.js';
import { OriginGuard } from './infrastructure/http/origin.guard.js';
import { ProblemFilter } from './infrastructure/http/problem.filter.js';
import { LoggingModule } from './infrastructure/logging/logging.module.js';
import { PersistenceModule } from './infrastructure/persistence/persistence.module.js';
import { LoginModule } from './sessions/login.module.js';
import { SessionsModule } from './sessions/sessions.module.js';
import { StaffModule } from './staff/staff.module.js';

@Module({})
export class AppModule implements NestModule {
  /** `config` se pasa en las pruebas; en producción se lee del entorno y de /run/secrets. */
  static forRoot(config?: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(config),
        LoggingModule,
        PersistenceModule,
        ActivityModule,
        SessionsModule,
        AccountsModule,
        LoginModule,
        HealthModule,
        InternalModule,
        ActivationsModule,
        StaffModule,
      ],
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
