import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { LOGGER, NestPinoLogger, separatePorts } from '@spaceglobal/service-kit';
import { AppModule } from './app.module.js';
import type { AppConfig } from './config/config.js';
import { loadConfig } from './config/config.js';

/**
 * Configuración HTTP común a producción y a las pruebas, igual que en los otros servicios: registros, cuerpo JSON pequeño
 * y dirección real del cliente desde el gateway.
 */
export function configureApp(app: NestExpressApplication, config: AppConfig): NestExpressApplication {
  app.useLogger(new NestPinoLogger(app.get(LOGGER)));
  // 128 KB: un bloqueo puede elegir 1000 unidades (unos 40 KB) y el catálogo, al quitarlas, manda las que se van y las que
  // quedan (unos 80 KB). Lo que llega de fuera lo corta antes el gateway, en 64 KB.
  app.useBodyParser('json', { limit: '128kb' });
  // Solo el gateway está delante: X-Forwarded-For se acepta de ese único salto (R1 research.md §8).
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  // /internal/* solo por el puerto interno, y ese puerto no sirve nada más.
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
