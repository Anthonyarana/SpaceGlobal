// R2 T124: PostgreSQL real para las pruebas de integración de svc-organizations (constitución, principio VI).
// 1. Arranca postgres:17.12-trixie con Testcontainers (la misma versión que compose.yaml y la VM 3).
// 2. Ejecuta init-identity.sh y init-organizations.sh, igual que el entorno local, para probar también que cada
//    servicio entra solo a su base.
// 3. Entrega a las pruebas las credenciales de los cuatro roles. Las migraciones de sg_organizations llegan en la
//    Fase 5 (T125 a T134): en esta fase la base existe sin tablas.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

export const POSTGRES_IMAGE = 'postgres:17.12-trixie';
export const INIT_ORGANIZATIONS = '/docker-entrypoint-initdb.d/20-init-organizations.sh';

export interface RoleCredentials {
  user: string;
  password: string;
}

export interface IntegrationDb {
  host: string;
  port: number;
  /** Rol del servicio en sg_organizations (permisos mínimos). */
  app: RoleCredentials;
  migrator: RoleCredentials;
  identityApp: RoleCredentials;
  identityMigrator: RoleCredentials;
  superuser: RoleCredentials;
  containerId: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    db: IntegrationDb;
  }
}

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const script = (name: string) => readFileSync(path.join(repoRoot, 'infrastructure/postgres', name), 'utf8');
const secret = () => randomBytes(24).toString('base64url');

let container: StartedPostgreSqlContainer | undefined;

export async function setup(project: TestProject): Promise<void> {
  const passwords = {
    identityMigrator: secret(),
    identityApp: secret(),
    migrator: secret(),
    app: secret(),
  };

  container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withUsername('postgres')
    .withPassword(secret())
    .withDatabase('postgres')
    .withCopyContentToContainer([
      { content: passwords.identityMigrator, target: '/run/secrets/identity-migrator-password', mode: 0o444 },
      { content: passwords.identityApp, target: '/run/secrets/identity-app-password', mode: 0o444 },
      { content: passwords.migrator, target: '/run/secrets/organizations-migrator-password', mode: 0o444 },
      { content: passwords.app, target: '/run/secrets/organizations-app-password', mode: 0o444 },
      { content: script('init-identity.sh'), target: '/docker-entrypoint-initdb.d/10-init-identity.sh', mode: 0o755 },
      { content: script('init-organizations.sh'), target: INIT_ORGANIZATIONS, mode: 0o755 },
    ])
    .start();

  project.provide('db', {
    host: container.getHost(),
    port: container.getPort(),
    app: { user: 'sg_organizations_app', password: passwords.app },
    migrator: { user: 'sg_organizations_migrator', password: passwords.migrator },
    identityApp: { user: 'sg_identity_app', password: passwords.identityApp },
    identityMigrator: { user: 'sg_identity_migrator', password: passwords.identityMigrator },
    superuser: { user: container.getUsername(), password: container.getPassword() },
    containerId: container.getId(),
  });
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
