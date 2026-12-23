// Configuración del servicio, validada con Zod al arrancar (constitución, principio VII).
// Los secretos se leen de archivos (secretos de Docker en /run/secrets); nunca de variables con el valor.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { KeyRing } from '../infrastructure/crypto/personal-data-cipher.js';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Orígenes aceptados en el encabezado Origin de las operaciones que cambian datos, separados por comas. */
  ALLOWED_ORIGINS: z
    .string()
    .min(1)
    .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean))
    .pipe(z.array(z.url()).min(1)),
  /** Saltos de proxy de confianza para conocer la dirección real del cliente (solo el gateway). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(3).default(1),
  PASSWORD_HASH_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(4),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().default(5432),
  DB_NAME: z.string().min(1).default('sg_identity'),
  DB_USER: z.string().min(1),
  DB_PASSWORD_FILE: z.string().min(1),
  DB_SSL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  DB_SSL_CA_FILE: z.string().optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  PII_KEYS_FILE: z.string().min(1),
  EMAIL_INDEX_KEY_FILE: z.string().min(1),
  ORIGIN_KEY_FILE: z.string().min(1),
});

const keyRingFileSchema = z.strictObject({
  current: z.int().min(1).max(255),
  keys: z.record(z.string().regex(/^\d+$/), z.base64()),
});

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  port: number;
  logLevel: string;
  allowedOrigins: readonly string[];
  trustProxyHops: number;
  passwordHashConcurrency: number;
  database: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    ssl: false | { ca?: string; rejectUnauthorized: true };
    max: number;
  };
  piiKeys: KeyRing;
  emailIndexKey: Buffer;
  originKey: Buffer;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

type ReadFile = (path: string) => string;
const readSecret: ReadFile = (path) => readFileSync(path, 'utf8').trim();

function decodeKey(value: string, label: string): Buffer {
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error(`La clave ${label} debe medir 32 bytes en base64`);
  return key;
}

/** Lee y valida la configuración. Lanza un error sin valores secretos si algo falta o no es válido. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, read: ReadFile = readSecret): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`Configuración no válida en: ${fields}`);
  }
  const e = parsed.data;

  const ringFile = keyRingFileSchema.safeParse(JSON.parse(read(e.PII_KEYS_FILE)));
  if (!ringFile.success) throw new Error('El archivo de claves de datos personales no es válido');
  const keys = new Map<number, Buffer>();
  for (const [version, value] of Object.entries(ringFile.data.keys)) {
    keys.set(Number(version), decodeKey(value, `de datos personales v${version}`));
  }

  return {
    env: e.NODE_ENV,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    allowedOrigins: e.ALLOWED_ORIGINS,
    trustProxyHops: e.TRUST_PROXY_HOPS,
    passwordHashConcurrency: e.PASSWORD_HASH_CONCURRENCY,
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
    piiKeys: { current: ringFile.data.current, keys },
    emailIndexKey: decodeKey(read(e.EMAIL_INDEX_KEY_FILE), 'de la huella del correo'),
    originKey: decodeKey(read(e.ORIGIN_KEY_FILE), 'de la huella del origen'),
  };
}
