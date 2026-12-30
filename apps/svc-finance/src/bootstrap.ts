import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { LOGGER, NestPinoLogger, separatePorts } from '@spaceglobal/service-kit';
import { AppModule } from './app.module.js';
import type { AppConfig } from './config/config.js';
import { loadConfig } from './config/config.js';

/** Configuración HTTP común a producción y a las pruebas. */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  app.useLogger(new NestPinoLogger(app.get(LOGGER)));
  app.useBodyParser('json', { limit: '4kb' });
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  // /internal/* solo por el puerto interno, y ese puerto no sirve nada más. El público solo tiene /health.
  app.use(separatePorts);
  return app;
}

/** Crea la aplicación de producción. */
export async function createApp(config: AppConfig = loadConfig()): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bufferLogs: true,
    bodyParser: false,
  });
  return configureApp(app);
}
