// R4 T541: configuración de svc-finance, validada con Zod al arrancar, como en los otros servicios. Los secretos se leen de
// archivos (secretos de Docker en /run/secrets); nunca de variables con el valor.
import { readFileSync } from 'node:fs';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  APP_ENV: z.enum(['local', 'test', 'production']).default('production'),
  /** Solo /health. */
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /** El de los cobros, solo para la red interna de Docker. */
  INTERNAL_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  RESERVATIONS_CALLER_TOKEN_FILE: z.string().min(1),
  /** R4 fase 9B: el Redis de los avisos entre servicios. */
  REDIS_URL: z.url().default('redis://redis-events:6379'),
  REDIS_PASSWORD_FILE: z.string().min(1),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().default(5432),
  DB_NAME: z.string().min(1).default('sg_finance'),
  DB_USER: z.string().min(1),
  DB_PASSWORD_FILE: z.string().min(1),
  DB_SSL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  DB_SSL_CA_FILE: z.string().optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
});

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  appEnv: 'local' | 'test' | 'production';
  port: number;
  internalPort: number;
  logLevel: string;
  /** El token con el que se presenta reservas, el único que puede llamar. */
  reservationsCallerToken: string;
  /** Sin él (solo en las pruebas), no se escucha por Redis. */
  events?: { url: string; password: string };
  database: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    ssl: false | { ca?: string; rejectUnauthorized: true };
    max: number;
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');

type ReadFile = (path: string) => string;
const readSecret: ReadFile = (path) => readFileSync(path, 'utf8').trim();

/** Lee y valida la configuración. Lanza un error sin valores secretos si algo falta o no es válido. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, read: ReadFile = readSecret): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Configuración no válida en: ${fields}`);
  }
  const e = parsed.data;
  const reservationsCallerToken = read(e.RESERVATIONS_CALLER_TOKEN_FILE);
  if (reservationsCallerToken.length < 32) throw new Error('El token de servicio de reservas es demasiado corto');
  if (e.INTERNAL_PORT === e.PORT) throw new Error('INTERNAL_PORT debe ser distinto de PORT');

  const redisPassword = read(e.REDIS_PASSWORD_FILE);
  if (redisPassword.length < 32) throw new Error('La contraseña de Redis es demasiado corta');

  return {
    env: e.NODE_ENV,
    appEnv: e.APP_ENV,
    port: e.PORT,
    internalPort: e.INTERNAL_PORT,
    logLevel: e.LOG_LEVEL,
    reservationsCallerToken,
    events: { url: e.REDIS_URL, password: redisPassword },
    database: {
      host: e.DB_HOST,
      port: e.DB_PORT,
      database: e.DB_NAME,
      user: e.DB_USER,
      password: read(e.DB_PASSWORD_FILE),
      ssl: e.DB_SSL
        ? { rejectUnauthorized: true, ...(e.DB_SSL_CA_FILE ? { ca: read(e.DB_SSL_CA_FILE) } : {}) }
        : false,
      max: e.DB_POOL_MAX,
    },
  };
}
