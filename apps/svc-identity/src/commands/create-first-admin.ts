// R2B T311: comando del primer administrador general. Se ejecuta dentro del contenedor del servicio:
//   docker compose exec svc-identity node dist/commands/create-first-admin.js --nombre "…" --correo …
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ActivationService } from '../activations/activation.service.js';
import { ActivationsModule } from '../activations/activations.module.js';
import { type AppConfig, loadConfig } from '../config/config.js';
import { ConfigModule } from '../config/config.module.js';
import { LoggingModule } from '../infrastructure/logging/logging.module.js';
import { PersistenceModule } from '../infrastructure/persistence/persistence.module.js';
import { firstAdmin } from './first-admin.js';

@Module({})
class CommandModule {
  static forRoot(config: AppConfig) {
    return {
      module: CommandModule,
      imports: [ConfigModule.forRoot(config), LoggingModule, PersistenceModule, ActivationsModule],
    };
  }
}

async function main(): Promise<number> {
  const config = loadConfig();
  const app = await NestFactory.createApplicationContext(CommandModule.forRoot(config), { logger: false });
  try {
    return await firstAdmin(process.argv.slice(2), app.get(ActivationService), config.allowedOrigins[0] as string, {
      out: (line) => process.stdout.write(`${line}\n`),
      error: (line) => process.stderr.write(`${line}\n`),
    });
  } finally {
    await app.close();
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    // Sin detalles: un error de la base podría arrastrar datos de la cuenta.
    process.stderr.write('No se pudo crear la cuenta. Revisa que la base esté en marcha y las migraciones aplicadas.\n');
    process.exitCode = 1;
  },
);
