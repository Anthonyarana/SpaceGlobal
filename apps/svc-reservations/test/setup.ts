// R3 T433: PostgreSQL real para las pruebas de integración de svc-reservations (constitución, principio VI).
// 1. Arranca postgres:17.12-trixie con Testcontainers (la misma versión que compose.yaml y la VM 3).
// 2. Ejecuta los guiones de identidad, organizaciones, catálogo y reservas, igual que el entorno local, para probar también que
//    cada servicio entra solo a su base.
// 3. Aplica las migraciones de sg_reservations con sg_reservations_migrator y comprueba que coinciden con schema.prisma.
// 4. Entrega a las pruebas las credenciales de los roles.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

export const POSTGRES_IMAGE = 'postgres:17.12-trixie';
export const INIT_RESERVATIONS = '/docker-entrypoint-initdb.d/40-init-reservations.sh';

export interface RoleCredentials {
  user: string;
  password: string;
}

export interface IntegrationDb {
  host: string;
  port: number;
  /** Rol del servicio en sg_reservations (permisos mínimos). */
  app: RoleCredentials;
  migrator: RoleCredentials;
  identityApp: RoleCredentials;
  organizationsApp: RoleCredentials;
  catalogApp: RoleCredentials;
  superuser: RoleCredentials;
  containerId: string;
  /** URL de sg_reservations como sg_reservations_migrator, para volver a aplicar las migraciones en las pruebas. */
  migratorUrl: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    db: IntegrationDb;
  }
}

const serviceRoot = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(serviceRoot, '../..');
const prismaCli = path.join(serviceRoot, 'node_modules/prisma/build/index.js');
const script = (name: string) => readFileSync(path.join(repoRoot, 'infrastructure/postgres', name), 'utf8');
const secret = () => randomBytes(24).toString('base64url');

/** Ejecuta la CLI de Prisma contra una base (migrate deploy, migrate diff). */
export function prisma(args: string[], databaseUrl: string): string {
  return execFileSync(process.execPath, [prismaCli, ...args], {
    cwd: serviceRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl, NO_COLOR: '1' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

/** Las migraciones escritas a mano deben dejar la base igual que schema.prisma. */
export function assertNoDrift(migratorUrl: string): void {
  try {
    prisma(['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code'], migratorUrl);
  } catch (error) {
    const out = (error as { stdout?: string }).stdout ?? '';
    throw new Error(`Las migraciones no coinciden con schema.prisma:\n${out}`, { cause: error });
  }
}

// Docker en Windows a veces tarda más de 30 s en publicar el puerto de la base y Testcontainers corta ahí (plazo fijo de
// la librería). Si pasa, se vuelve a intentar hasta completar 2 minutos; cualquier otro fallo se muestra enseguida.
async function startPatiently(create: () => PostgreSqlContainer): Promise<StartedPostgreSqlContainer> {
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      return await create().withStartupTimeout(120_000).start();
    } catch (error) {
      if (!(error instanceof Error && /timed out/i.test(error.message)) || Date.now() >= deadline) throw error;
    }
  }
}

let container: StartedPostgreSqlContainer | undefined;

export async function setup(project: TestProject): Promise<void> {
  const passwords = {
    identityMigrator: secret(),
    identityApp: secret(),
    migrator: secret(),
    app: secret(),
    organizationsMigrator: secret(),
    organizationsApp: secret(),
    catalogMigrator: secret(),
    catalogApp: secret(),
  };

  container = await startPatiently(() =>
    new PostgreSqlContainer(POSTGRES_IMAGE)
      .withUsername('postgres')
      .withPassword(secret())
      .withDatabase('postgres')
      .withCopyContentToContainer([
        { content: passwords.identityMigrator, target: '/run/secrets/identity-migrator-password', mode: 0o444 },
        { content: passwords.identityApp, target: '/run/secrets/identity-app-password', mode: 0o444 },
        { content: passwords.organizationsMigrator, target: '/run/secrets/organizations-migrator-password', mode: 0o444 },
        { content: passwords.organizationsApp, target: '/run/secrets/organizations-app-password', mode: 0o444 },
        { content: passwords.catalogMigrator, target: '/run/secrets/catalog-migrator-password', mode: 0o444 },
        { content: passwords.catalogApp, target: '/run/secrets/catalog-app-password', mode: 0o444 },
        { content: passwords.migrator, target: '/run/secrets/reservations-migrator-password', mode: 0o444 },
        { content: passwords.app, target: '/run/secrets/reservations-app-password', mode: 0o444 },
        { content: script('init-identity.sh'), target: '/docker-entrypoint-initdb.d/10-init-identity.sh', mode: 0o755 },
        { content: script('init-organizations.sh'), target: '/docker-entrypoint-initdb.d/20-init-organizations.sh', mode: 0o755 },
        { content: script('init-catalog.sh'), target: '/docker-entrypoint-initdb.d/30-init-catalog.sh', mode: 0o755 },
        { content: script('init-reservations.sh'), target: INIT_RESERVATIONS, mode: 0o755 },
      ]),
  );

  const host = container.getHost();
  const port = container.getPort();
  const migratorUrl = new URL(`postgresql://${host}:${port}/sg_reservations`);
  migratorUrl.username = 'sg_reservations_migrator';
  migratorUrl.password = passwords.migrator;

  // Solo en este PostgreSQL de Testcontainers: ninguna base local recibe migraciones desde las pruebas.
  prisma(['migrate', 'deploy'], migratorUrl.toString());
  assertNoDrift(migratorUrl.toString());

  project.provide('db', {
    host,
    port,
    migratorUrl: migratorUrl.toString(),
    app: { user: 'sg_reservations_app', password: passwords.app },
    migrator: { user: 'sg_reservations_migrator', password: passwords.migrator },
    identityApp: { user: 'sg_identity_app', password: passwords.identityApp },
    organizationsApp: { user: 'sg_organizations_app', password: passwords.organizationsApp },
    catalogApp: { user: 'sg_catalog_app', password: passwords.catalogApp },
    superuser: { user: container.getUsername(), password: container.getPassword() },
    containerId: container.getId(),
  });
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
