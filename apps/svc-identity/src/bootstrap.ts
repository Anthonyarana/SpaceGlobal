import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { AppConfig } from './config/config.js';
import { loadConfig } from './config/config.js';
import { createLogger, LOGGER, NestPinoLogger } from './infrastructure/logging/logger.js';

/** Crea la aplicación con la misma configuración en producción y en las pruebas de integración. */
export async function createApp(config: AppConfig = loadConfig()): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bufferLogs: true,
    // Las peticiones de esta API son JSON pequeños.
    bodyParser: false,
  });
  app.useLogger(new NestPinoLogger(app.get(LOGGER, { strict: false }) ?? createLogger(config.logLevel)));
  app.useBodyParser('json', { limit: '16kb' });
  // Solo el gateway está delante: X-Forwarded-For se acepta de ese único salto (research.md §8).
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  return app;
}
