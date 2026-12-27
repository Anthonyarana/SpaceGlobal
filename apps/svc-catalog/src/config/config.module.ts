import { type DynamicModule, Global, Module } from '@nestjs/common';
import { CLOCK, LOGGER, SystemClock } from '@spaceglobal/service-kit';
import { APP_CONFIG, type AppConfig, loadConfig } from './config.js';
import { createLogger } from './logging.js';

/** Configuración, reloj y registrador compartidos por todo el servicio. */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: AppConfig = loadConfig()): DynamicModule {
    return {
      module: ConfigModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: CLOCK, useClass: SystemClock },
        // El registrador enmascara desde el primer arranque (T207).
        { provide: LOGGER, useValue: createLogger(config.logLevel) },
      ],
      exports: [APP_CONFIG, CLOCK, LOGGER],
    };
  }
}
