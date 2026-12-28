// Configuración del servicio, validada con Zod al arrancar (constitución, principio VII).
// Los secretos se leen de archivos (secretos de Docker en /run/secrets); nunca de variables con el valor.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { KeyRing } from '../infrastructure/crypto/personal-data-cipher.js';

/**
 * Límites por origen por defecto (FR-017): 10 registros por hora y 20 accesos fallidos cada 15 minutos.
 * En producción solo se pueden hacer más estrictos; valores más permisivos se aceptan únicamente con
 * APP_ENV=local o APP_ENV=test.
 */
export const DEFAULT_ORIGIN_LIMITS = {
  registration: { max: 10, windowSeconds: 60 * 60 },
  failedLogin: { max: 20, windowSeconds: 15 * 60 },
  /** R2B: consultar y usar un enlace de activación. */
  activation: { max: 30, windowSeconds: 15 * 60 },
} as const;

export interface OriginLimitRule {
  max: number;
  windowSeconds: number;
}

const positiveInt = (max: number) => z.coerce.number().int().min(1).max(max).optional();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  /** Entorno de despliegue: solo "local" y "test" admiten límites por origen más permisivos. */
  APP_ENV: z.enum(['local', 'test', 'production']).default('production'),
  ORIGIN_LIMIT_REGISTRATION_MAX: positiveInt(1_000_000),
  ORIGIN_LIMIT_REGISTRATION_WINDOW_SECONDS: positiveInt(7 * 24 * 3600),
  ORIGIN_LIMIT_FAILED_LOGIN_MAX: positiveInt(1_000_000),
  ORIGIN_LIMIT_FAILED_LOGIN_WINDOW_SECONDS: positiveInt(7 * 24 * 3600),
  ORIGIN_LIMIT_ACTIVATION_MAX: positiveInt(1_000_000),
  ORIGIN_LIMIT_ACTIVATION_WINDOW_SECONDS: positiveInt(7 * 24 * 3600),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /** R2: API interna, solo en la red de Docker. */
  INTERNAL_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  ORGANIZATIONS_TOKEN_FILE: z.string().min(1),
  CATALOG_TOKEN_FILE: z.string().min(1),
  RESERVATIONS_TOKEN_FILE: z.string().min(1),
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
  appEnv: 'local' | 'test' | 'production';
  originLimits: { registration: OriginLimitRule; failedLogin: OriginLimitRule; activation: OriginLimitRule };
  port: number;
  internalPort: number;
  /** Token que presenta svc-organizations. */
  organizationsToken: string;
  /** R3: token de svc-catalog, limitado a la sesión y a los nombres. */
  catalogToken: string;
  /** R3 fase 6: token de svc-reservations, limitado a la sesión. */
  reservationsToken: string;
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

/** En producción un límite solo puede ser igual o más estricto: menos intentos o una ventana más larga. */
function assertNotLooser(limits: AppConfig['originLimits']): void {
  const rules = [
    ['ORIGIN_LIMIT_REGISTRATION', limits.registration, DEFAULT_ORIGIN_LIMITS.registration],
    ['ORIGIN_LIMIT_FAILED_LOGIN', limits.failedLogin, DEFAULT_ORIGIN_LIMITS.failedLogin],
    ['ORIGIN_LIMIT_ACTIVATION', limits.activation, DEFAULT_ORIGIN_LIMITS.activation],
  ] as const;
  for (const [name, actual, allowed] of rules) {
    if (actual.max > allowed.max) {
      throw new Error(`${name}_MAX supera ${allowed.max}: solo se permite con APP_ENV=local o APP_ENV=test`);
    }
    if (actual.windowSeconds < allowed.windowSeconds) {
      throw new Error(
        `${name}_WINDOW_SECONDS es menor que ${allowed.windowSeconds}: solo se permite con APP_ENV=local o APP_ENV=test`,
      );
    }
  }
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

  const originLimits = {
    registration: {
      max: e.ORIGIN_LIMIT_REGISTRATION_MAX ?? DEFAULT_ORIGIN_LIMITS.registration.max,
      windowSeconds: e.ORIGIN_LIMIT_REGISTRATION_WINDOW_SECONDS ?? DEFAULT_ORIGIN_LIMITS.registration.windowSeconds,
    },
    failedLogin: {
      max: e.ORIGIN_LIMIT_FAILED_LOGIN_MAX ?? DEFAULT_ORIGIN_LIMITS.failedLogin.max,
      windowSeconds: e.ORIGIN_LIMIT_FAILED_LOGIN_WINDOW_SECONDS ?? DEFAULT_ORIGIN_LIMITS.failedLogin.windowSeconds,
    },
    activation: {
      max: e.ORIGIN_LIMIT_ACTIVATION_MAX ?? DEFAULT_ORIGIN_LIMITS.activation.max,
      windowSeconds: e.ORIGIN_LIMIT_ACTIVATION_WINDOW_SECONDS ?? DEFAULT_ORIGIN_LIMITS.activation.windowSeconds,
    },
  };
  if (e.APP_ENV === 'production') assertNotLooser(originLimits);

  const organizationsToken = read(e.ORGANIZATIONS_TOKEN_FILE);
  if (organizationsToken.length < 32) throw new Error('El token de servicio de organizaciones es demasiado corto');
  const catalogToken = read(e.CATALOG_TOKEN_FILE);
  if (catalogToken.length < 32) throw new Error('El token de servicio del catálogo es demasiado corto');
  const reservationsToken = read(e.RESERVATIONS_TOKEN_FILE);
  if (reservationsToken.length < 32) throw new Error('El token de servicio de reservas es demasiado corto');
  if (new Set([organizationsToken, catalogToken, reservationsToken]).size < 3) {
    throw new Error('Cada par de servicios debe usar un token distinto');
  }
  if (e.INTERNAL_PORT === e.PORT) throw new Error('INTERNAL_PORT debe ser distinto de PORT');

  return {
    env: e.NODE_ENV,
    appEnv: e.APP_ENV,
    originLimits,
    port: e.PORT,
    internalPort: e.INTERNAL_PORT,
    organizationsToken,
    catalogToken,
    reservationsToken,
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
