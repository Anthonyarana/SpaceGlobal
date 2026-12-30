// R3 T433: configuración de svc-reservations, validada con Zod al arrancar, como en los otros servicios. Los secretos se
// leen de archivos (secretos de Docker en /run/secrets); nunca de variables con el valor.
import { readFileSync } from 'node:fs';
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
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(3).default(1),
  /** API internas, solo en la red de Docker, con un token por cada par de servicios. */
  /** Puerto solo de la red de Docker, para el resumen de horarios que pide el catálogo. */
  INTERNAL_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CATALOG_CALLER_TOKEN_FILE: z.string().min(1),
  /** R4 fase 5: organizaciones pide permiso antes de desactivar un establecimiento o cambiar su zona. */
  ORGANIZATIONS_CALLER_TOKEN_FILE: z.string().min(1),
  IDENTITY_URL: z.url().default('http://svc-identity:3001'),
  IDENTITY_TOKEN_FILE: z.string().min(1),
  CATALOG_URL: z.url().default('http://svc-catalog:3001'),
  CATALOG_TOKEN_FILE: z.string().min(1),
  ORGANIZATIONS_URL: z.url().default('http://svc-organizations:3001'),
  ORGANIZATIONS_TOKEN_FILE: z.string().min(1),
  /** R4 6A: el cobro simulado. */
  FINANCE_URL: z.url().default('http://svc-finance:3001'),
  FINANCE_TOKEN_FILE: z.string().min(1),
  /** R4 fase 9: el Redis de los avisos entre servicios. */
  REDIS_URL: z.url().default('redis://redis-events:6379'),
  REDIS_PASSWORD_FILE: z.string().min(1),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().default(5432),
  DB_NAME: z.string().min(1).default('sg_reservations'),
  DB_USER: z.string().min(1),
  DB_PASSWORD_FILE: z.string().min(1),
  DB_SSL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  DB_SSL_CA_FILE: z.string().optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
});

interface Peer {
  url: string;
  token: string;
}

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  appEnv: 'local' | 'test' | 'production';
  port: number;
  logLevel: string;
  allowedOrigins: readonly string[];
  trustProxyHops: number;
  identity: Peer;
  catalog: Peer;
  organizations: Peer;
  finance: Peer;
  internalPort: number;
  /** El token con el que se presenta el catálogo al pedir el resumen de horarios. */
  catalogCallerToken: string;
  /** El de organizaciones, que solo sirve para pedir permiso antes de un cambio. */
  organizationsCallerToken: string;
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

  const peer = (url: string, file: string, name: string): Peer => {
    const token = read(file);
    if (token.length < 32) throw new Error(`El token de servicio ante ${name} es demasiado corto`);
    return { url: url.replace(/\/+$/, ''), token };
  };
  const identity = peer(e.IDENTITY_URL, e.IDENTITY_TOKEN_FILE, 'identidad');
  const catalog = peer(e.CATALOG_URL, e.CATALOG_TOKEN_FILE, 'el catálogo');
  const organizations = peer(e.ORGANIZATIONS_URL, e.ORGANIZATIONS_TOKEN_FILE, 'organizaciones');
  const finance = peer(e.FINANCE_URL, e.FINANCE_TOKEN_FILE, 'finanzas');
  const catalogCallerToken = read(e.CATALOG_CALLER_TOKEN_FILE);
  if (catalogCallerToken.length < 32) throw new Error('El token de servicio del catálogo es demasiado corto');
  const organizationsCallerToken = read(e.ORGANIZATIONS_CALLER_TOKEN_FILE);
  if (organizationsCallerToken.length < 32)
    throw new Error('El token de servicio de organizaciones es demasiado corto');
  const tokens = [identity, catalog, organizations, finance].map((p) => p.token);
  tokens.push(catalogCallerToken, organizationsCallerToken);
  if (new Set(tokens).size < tokens.length) {
    throw new Error('Cada par de servicios debe usar un token distinto');
  }
  if (e.INTERNAL_PORT === e.PORT) throw new Error('INTERNAL_PORT debe ser distinto de PORT');

  const redisPassword = read(e.REDIS_PASSWORD_FILE);
  if (redisPassword.length < 32) throw new Error('La contraseña de Redis es demasiado corta');

  return {
    env: e.NODE_ENV,
    appEnv: e.APP_ENV,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    allowedOrigins: e.ALLOWED_ORIGINS,
    trustProxyHops: e.TRUST_PROXY_HOPS,
    identity,
    catalog,
    organizations,
    finance,
    internalPort: e.INTERNAL_PORT,
    catalogCallerToken,
    organizationsCallerToken,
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
