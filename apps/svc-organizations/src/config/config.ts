// R2 T119: configuración de svc-organizations, validada con Zod al arrancar (constitución, principio VII).
// Los secretos se leen de archivos (secretos de Docker en /run/secrets); nunca de variables con el valor.
// Las claves son propias de este servicio (research.md §5): cada servicio descifra solo sus datos.
import { readFileSync } from 'node:fs';
import type { KeyRing } from '@spaceglobal/service-kit';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
  APP_ENV: z.enum(['local', 'test', 'production']).default('production'),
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
  /** API interna de svc-identity, solo en la red de Docker (research.md §6). */
  IDENTITY_URL: z.url().default('http://svc-identity:3001'),
  IDENTITY_TOKEN_FILE: z.string().min(1),
  /** R3: API interna para svc-catalog, solo en la red de Docker. */
  INTERNAL_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CATALOG_TOKEN_FILE: z.string().min(1),
  RESERVATIONS_TOKEN_FILE: z.string().min(1),
  /** R4 fase 5: antes de desactivar un establecimiento o cambiar su zona se pide permiso a reservas. */
  RESERVATIONS_URL: z.url().default('http://svc-reservations:3001'),
  RESERVATIONS_CALL_TOKEN_FILE: z.string().min(1),
  /** R4 fase 9: el Redis de los avisos entre servicios. */
  REDIS_URL: z.url().default('redis://redis-events:6379'),
  REDIS_PASSWORD_FILE: z.string().min(1),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().default(5432),
  DB_NAME: z.string().min(1).default('sg_organizations'),
  DB_USER: z.string().min(1),
  DB_PASSWORD_FILE: z.string().min(1),
  DB_SSL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  DB_SSL_CA_FILE: z.string().optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  /** Consultas de enlaces de invitación cada 15 minutos por origen (FR-024). */
  ORIGIN_LIMIT_INVITATION_MAX: z.coerce.number().int().min(1).max(100_000).optional(),
  PII_KEYS_FILE: z.string().min(1),
  RUC_INDEX_KEY_FILE: z.string().min(1),
  ORIGIN_KEY_FILE: z.string().min(1),
  /** Cifrado de los documentos de los negocios (spec 003, FR-017). */
  FILES_KEY_FILE: z.string().min(1),
  /** Carpeta del volumen propio donde se guardan cifrados. */
  DOCUMENTS_DIR: z.string().min(1).default('/data/documents'),
});

const keyRingFileSchema = z.strictObject({
  current: z.int().min(1).max(255),
  keys: z.record(z.string().regex(/^\d+$/), z.base64()),
});

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  appEnv: 'local' | 'test' | 'production';
  port: number;
  logLevel: string;
  allowedOrigins: readonly string[];
  trustProxyHops: number;
  internalPort: number;
  /** Token que presenta svc-catalog. */
  catalogToken: string;
  /** Token que presenta svc-reservations. */
  reservationsToken: string;
  identity: { url: string; token: string };
  /** Con este token organizaciones pide permiso a reservas. */
  reservations: { url: string; token: string };
  /** Sin él (solo en las pruebas), no se publica ni se escucha por Redis. */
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
  /** Cifrado de razón social, RUC y direcciones (research.md §5). */
  piiKeys: KeyRing;
  /** HMAC de `pais:ruc` para la unicidad (data-model.md: empresa.identificacion_indice). */
  rucIndexKey: Buffer;
  /** HMAC de la dirección de red para el límite por origen. */
  originKey: Buffer;
  /** AES-256-GCM de los documentos. */
  filesKey: Buffer;
  documentsDir: string;
  /** Solo para probar desde un mismo equipo; sin él, 30. */
  invitationLimitMax?: number;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export const INVITATION_LIMIT = { max: 30, windowSeconds: 15 * 60 };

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
  if (!ringFile.success) throw new Error('El archivo de claves de datos de la empresa no es válido');
  const keys = new Map<number, Buffer>();
  for (const [version, value] of Object.entries(ringFile.data.keys)) {
    keys.set(Number(version), decodeKey(value, `de datos de la empresa v${version}`));
  }
  if (!keys.has(ringFile.data.current)) throw new Error('Falta la clave de la versión actual de datos de la empresa');

  const rucIndexKey = decodeKey(read(e.RUC_INDEX_KEY_FILE), 'de la huella del RUC');
  const originKey = decodeKey(read(e.ORIGIN_KEY_FILE), 'de la huella del origen');
  if (rucIndexKey.equals(originKey)) throw new Error('La huella del RUC y la del origen deben usar claves distintas');

  const filesKey = decodeKey(read(e.FILES_KEY_FILE), 'de los documentos');
  if ([rucIndexKey, originKey, ...keys.values()].some((k) => k.equals(filesKey))) {
    throw new Error('Los documentos deben usar una clave propia');
  }

  const identityToken = read(e.IDENTITY_TOKEN_FILE);
  if (identityToken.length < 32) throw new Error('El token de servicio ante identidad es demasiado corto');

  const catalogToken = read(e.CATALOG_TOKEN_FILE);
  if (catalogToken.length < 32) throw new Error('El token de servicio del catálogo es demasiado corto');
  const reservationsToken = read(e.RESERVATIONS_TOKEN_FILE);
  if (reservationsToken.length < 32) throw new Error('El token de servicio de reservas es demasiado corto');
  const callToken = read(e.RESERVATIONS_CALL_TOKEN_FILE);
  if (callToken.length < 32) throw new Error('El token de servicio ante reservas es demasiado corto');
  if (new Set([identityToken, catalogToken, reservationsToken, callToken]).size < 4) {
    throw new Error('Cada par de servicios debe usar un token distinto');
  }

  // Como en identidad: en producción un límite solo puede ser igual o más estricto.
  if (e.APP_ENV === 'production' && (e.ORIGIN_LIMIT_INVITATION_MAX ?? 0) > INVITATION_LIMIT.max) {
    throw new Error(`ORIGIN_LIMIT_INVITATION_MAX supera ${INVITATION_LIMIT.max}: solo se permite con APP_ENV=local o APP_ENV=test`);
  }

  const redisPassword = read(e.REDIS_PASSWORD_FILE);
  if (redisPassword.length < 32) throw new Error('La contraseña de Redis es demasiado corta');

  return {
    env: e.NODE_ENV,
    appEnv: e.APP_ENV,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    allowedOrigins: e.ALLOWED_ORIGINS,
    trustProxyHops: e.TRUST_PROXY_HOPS,
    internalPort: e.INTERNAL_PORT,
    catalogToken,
    reservationsToken,
    identity: { url: e.IDENTITY_URL.replace(/\/+$/, ''), token: identityToken },
    reservations: { url: e.RESERVATIONS_URL.replace(/\/+$/, ''), token: callToken },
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
    piiKeys: { current: ringFile.data.current, keys },
    rucIndexKey,
    originKey,
    filesKey,
    documentsDir: e.DOCUMENTS_DIR,
    ...(e.ORIGIN_LIMIT_INVITATION_MAX ? { invitationLimitMax: e.ORIGIN_LIMIT_INVITATION_MAX } : {}),
  };
}
