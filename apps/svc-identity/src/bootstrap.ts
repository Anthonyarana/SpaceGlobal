import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { AppConfig } from './config/config.js';
import { loadConfig } from './config/config.js';
import { separatePorts } from './internal/internal-listener.js';
import { LOGGER, NestPinoLogger } from './infrastructure/logging/logger.js';

/**
 * Configuración HTTP común a producción y a las pruebas de integración: registros, cuerpo JSON pequeño y
 * dirección real del cliente desde el gateway.
 */
export function configureApp(app: NestExpressApplication, config: AppConfig): NestExpressApplication {
  app.useLogger(new NestPinoLogger(app.get(LOGGER)));
  // Las peticiones de esta API son JSON pequeños.
  // Salvo el borrador de un texto legal (spec 003, US8): hasta 20 000 letras. Va primero; lo ya leído no se vuelve a leer.
  app.useBodyParser('json', {
    limit: '64kb',
    type: (req) => (req.url ?? '').startsWith('/legal-texts/') && /^application\/json\b/i.test(req.headers['content-type'] ?? ''),
  });
  app.useBodyParser('json', { limit: '16kb' });
  // Solo el gateway está delante: X-Forwarded-For se acepta de ese único salto (research.md §8).
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  // R2: /internal/* solo por el puerto interno, y ese puerto no sirve nada más.
  app.use(separatePorts);
  return app;
}

/** Crea la aplicación de producción. */
export async function createApp(config: AppConfig = loadConfig()): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bufferLogs: true,
    bodyParser: false,
  });
  return configureApp(app, config);
}
