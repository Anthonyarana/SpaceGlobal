import { type DynamicModule, Global, Module } from '@nestjs/common';
import { Fingerprinter, PersonalDataCipher } from '../infrastructure/crypto/personal-data-cipher.js';
import { PasswordHasher } from '../infrastructure/crypto/password-hasher.js';
import { SystemClock, CLOCK } from '../infrastructure/clock.js';
import { APP_CONFIG, type AppConfig, loadConfig } from './config.js';

/** Configuración y piezas criptográficas compartidas por todo el servicio. */
@Global()
@Module({})
export class ConfigModule {
  static forRoot(config: AppConfig = loadConfig()): DynamicModule {
    return {
      module: ConfigModule,
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: CLOCK, useClass: SystemClock },
        {
          // Fábrica asíncrona: NestJS espera a que el hash ficticio esté calculado antes de aceptar peticiones.
          provide: PasswordHasher,
          useFactory: () => PasswordHasher.create({ concurrency: config.passwordHashConcurrency }),
        },
        { provide: PersonalDataCipher, useValue: new PersonalDataCipher(config.piiKeys) },
        {
          provide: Fingerprinter,
          useValue: new Fingerprinter({ emailKey: config.emailIndexKey, originKey: config.originKey }),
        },
      ],
      exports: [APP_CONFIG, CLOCK, PasswordHasher, PersonalDataCipher, Fingerprinter],
    };
  }
}
