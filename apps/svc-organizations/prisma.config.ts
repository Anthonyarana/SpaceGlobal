import { readFileSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

/**
 * URL de conexión para las órdenes de Prisma (migrate deploy, migrate diff), como en svc-identity.
 * La contraseña se lee de un archivo secreto (DB_PASSWORD_FILE); nunca se escribe en el repositorio.
 * `prisma generate` no necesita conexión, así que sin variables no se define la URL.
 */
function databaseUrl(env: NodeJS.ProcessEnv): string | undefined {
  if (env['DATABASE_URL']) return env['DATABASE_URL'];
  const host = env['DB_HOST'];
  const user = env['DB_USER'];
  const passwordFile = env['DB_PASSWORD_FILE'];
  if (!host || !user || !passwordFile) return undefined;

  const url = new URL(`postgresql://${host}:${env['DB_PORT'] ?? '5432'}/${env['DB_NAME'] ?? 'sg_organizations'}`);
  url.username = user;
  url.password = readFileSync(passwordFile, 'utf8').trim();
  if (env['DB_SSL'] === 'true') url.searchParams.set('sslmode', 'verify-full');
  return url.toString();
}

const url = databaseUrl(process.env);
const shadowDatabaseUrl = process.env['SHADOW_DATABASE_URL'];

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    ...(url ? { url } : {}),
    ...(shadowDatabaseUrl ? { shadowDatabaseUrl } : {}),
  },
});
