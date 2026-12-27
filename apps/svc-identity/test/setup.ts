// T032: PostgreSQL real para las pruebas de integración (constitución, principio VI: nada simulado).
// 1. Arranca postgres:17.12-trixie con Testcontainers (la misma versión que compose.yaml y la VM 3).
// 2. Ejecuta infrastructure/postgres/init-identity.sh, igual que en el entorno local: base y roles.
// 3. Aplica las migraciones con sg_identity_migrator y comprueba que coinciden con schema.prisma.
// 4. Entrega a las pruebas las credenciales de sg_identity_app, el rol con permisos mínimos.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

export const POSTGRES_IMAGE = 'postgres:17.12-trixie';

export interface IntegrationDb {
  host: string;
  port: number;
  database: string;
  appUser: string;
  appPassword: string;
  migratorUrl: string;
  superuserUrl: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    db: IntegrationDb;
  }
}

const serviceRoot = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(serviceRoot, '../..');
const prismaCli = path.join(serviceRoot, 'node_modules/prisma/build/index.js');

function prisma(args: string[], databaseUrl: string): string {
  return execFileSync(process.execPath, [prismaCli, ...args], {
    cwd: serviceRoot,
    env: { ...process.env, DATABASE_URL: databaseUrl, NO_COLOR: '1' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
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
  const migratorPassword = randomBytes(24).toString('base64url');
  const appPassword = randomBytes(24).toString('base64url');

  container = await startPatiently(() =>
    new PostgreSqlContainer(POSTGRES_IMAGE)
      .withUsername('postgres')
      .withPassword(randomBytes(24).toString('base64url'))
      .withDatabase('postgres')
      .withCopyContentToContainer([
        { content: migratorPassword, target: '/run/secrets/identity-migrator-password', mode: 0o444 },
        { content: appPassword, target: '/run/secrets/identity-app-password', mode: 0o444 },
        {
          content: readFileSync(path.join(repoRoot, 'infrastructure/postgres/init-identity.sh'), 'utf8'),
          target: '/docker-entrypoint-initdb.d/10-init-identity.sh',
          mode: 0o755,
        },
      ]),
  );

  const host = container.getHost();
  const port = container.getPort();
  const url = (user: string, password: string, db = 'sg_identity') => {
    const u = new URL(`postgresql://${host}:${port}/${db}`);
    u.username = user;
    u.password = password;
    return u.toString();
  };
  const migratorUrl = url('sg_identity_migrator', migratorPassword);

  prisma(['migrate', 'deploy'], migratorUrl);
  // Las migraciones escritas a mano deben dejar la base igual que schema.prisma (sin deriva).
  try {
    prisma(
      ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code'],
      migratorUrl,
    );
  } catch (error) {
    const out = (error as { stdout?: string }).stdout ?? '';
    throw new Error(`Las migraciones no coinciden con schema.prisma:\n${out}`, { cause: error });
  }

  // Una copia recién migrada para las pruebas que publican textos (R2B fase 6B): así lo publicado no cambia el texto
  // vigente que usan los demás archivos, en cualquier orden.
  const admin = new pg.Client({ connectionString: url(container.getUsername(), container.getPassword(), 'postgres') });
  await admin.connect();
  await admin.query('CREATE DATABASE sg_identity_textos TEMPLATE sg_identity OWNER sg_identity_migrator');
  await admin.query('REVOKE ALL ON DATABASE sg_identity_textos FROM PUBLIC');
  await admin.query('GRANT CONNECT ON DATABASE sg_identity_textos TO sg_identity_app');
  await admin.end();

  project.provide('db', {
    host,
    port,
    database: 'sg_identity',
    appUser: 'sg_identity_app',
    appPassword,
    migratorUrl,
    superuserUrl: url(container.getUsername(), container.getPassword()),
  });
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
