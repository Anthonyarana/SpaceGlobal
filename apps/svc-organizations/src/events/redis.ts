// R4 fase 9: conexión con `redis-events`. Si no está, nada se detiene: los comandos fallan enseguida, se vuelve a
// conectar solo y quien lo usa lo intenta más tarde.
import { Redis } from 'ioredis';
import type { Logger } from 'pino';

export function connectEvents(events: { url: string; password: string }, logger: Logger): Redis {
  const redis = new Redis(events.url, {
    password: events.password,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    connectTimeout: 3000,
    retryStrategy: (times) => Math.min(times * 200, 2000),
  });
  // Un aviso por caída, no uno por reintento.
  let warned = false;
  redis.on('error', (error: Error) => {
    if (!warned) logger.warn({ reason: error.name }, 'redis-events no responde');
    warned = true;
  });
  redis.on('ready', () => {
    warned = false;
  });
  return redis;
}
