// R2 T119: la configuración falla al arrancar, sin mostrar secretos, si falta algo o una clave no es válida.
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const key = () => randomBytes(32).toString('base64');

function files(overrides: Record<string, string> = {}) {
  const content: Record<string, string> = {
    '/run/secrets/organizations-app-password': 'contrasena-de-prueba',
    '/run/secrets/organizations-pii-keys.json': JSON.stringify({ current: 1, keys: { 1: key() } }),
    '/run/secrets/organizations-ruc-index-key': key(),
    '/run/secrets/organizations-origin-key': key(),
    '/run/secrets/organizations-to-identity-token': key(),
    '/run/secrets/catalog-to-organizations-token': randomBytes(32).toString('base64url'),
    '/run/secrets/organizations-files-key': key(),
    '/run/secrets/organizations-to-reservations-token': randomBytes(32).toString('base64url'),
    '/run/secrets/reservations-to-organizations-token': randomBytes(32).toString('base64url'),
    '/run/secrets/redis-events-password': randomBytes(32).toString('base64url'),
    ...overrides,
  };
  return (path: string) => {
    const value = content[path];
    if (value === undefined) throw new Error(`no existe ${path}`);
    return value;
  };
}

const env = {
  ALLOWED_ORIGINS: 'https://localhost',
  DB_HOST: 'postgres',
  DB_USER: 'sg_organizations_app',
  DB_PASSWORD_FILE: '/run/secrets/organizations-app-password',
  PII_KEYS_FILE: '/run/secrets/organizations-pii-keys.json',
  RUC_INDEX_KEY_FILE: '/run/secrets/organizations-ruc-index-key',
  ORIGIN_KEY_FILE: '/run/secrets/organizations-origin-key',
  IDENTITY_TOKEN_FILE: '/run/secrets/organizations-to-identity-token',
  CATALOG_TOKEN_FILE: '/run/secrets/catalog-to-organizations-token',
  RESERVATIONS_TOKEN_FILE: '/run/secrets/reservations-to-organizations-token',
  FILES_KEY_FILE: '/run/secrets/organizations-files-key',
  RESERVATIONS_CALL_TOKEN_FILE: '/run/secrets/organizations-to-reservations-token',
  REDIS_PASSWORD_FILE: '/run/secrets/redis-events-password',
};

describe('loadConfig de svc-organizations', () => {
  it('usa la base sg_organizations por defecto y lee las claves de los archivos', () => {
    const config = loadConfig(env, files());
    expect(config.database).toMatchObject({ database: 'sg_organizations', user: 'sg_organizations_app' });
    expect(config.rucIndexKey).toHaveLength(32);
    expect(config.piiKeys.keys.get(1)).toHaveLength(32);
  });

  it('informa los nombres de las variables que faltan, sin valores', () => {
    expect(() => loadConfig({ ALLOWED_ORIGINS: 'https://localhost' }, files())).toThrow(/DB_HOST.*DB_USER/);
  });

  it('en producción no admite un límite de invitaciones más permisivo que 30', () => {
    expect(() => loadConfig({ ...env, ORIGIN_LIMIT_INVITATION_MAX: '31' }, files())).toThrow(/ORIGIN_LIMIT_INVITATION_MAX/);
    const local = loadConfig({ ...env, APP_ENV: 'local', ORIGIN_LIMIT_INVITATION_MAX: '1000' }, files());
    expect(local.invitationLimitMax).toBe(1000);
    expect(loadConfig(env, files()).invitationLimitMax).toBeUndefined();
  });

  it('pide permiso a reservas con un token propio, distinto del que reservas presenta', () => {
    expect(loadConfig(env, files()).reservations.url).toBe('http://svc-reservations:3001');
    const same = { ...env, RESERVATIONS_CALL_TOKEN_FILE: env.RESERVATIONS_TOKEN_FILE };
    expect(() => loadConfig(same, files())).toThrow(/distinto/);
  });

  it('lee la contraseña de redis-events y rechaza una corta', () => {
    expect(loadConfig(env, files()).events?.url).toBe('redis://redis-events:6379');
    const short = files({ '/run/secrets/redis-events-password': 'corta' });
    expect(() => loadConfig(env, short)).toThrow(/Redis es demasiado corta/);
  });

  it('rechaza claves que no miden 32 bytes', () => {
    const short = randomBytes(16).toString('base64');
    expect(() => loadConfig(env, files({ '/run/secrets/organizations-ruc-index-key': short }))).toThrow(/32 bytes/);
  });

  it('rechaza usar la misma clave para la huella del RUC y la del origen', () => {
    const same = key();
    const read = files({
      '/run/secrets/organizations-ruc-index-key': same,
      '/run/secrets/organizations-origin-key': same,
    });
    expect(() => loadConfig(env, read)).toThrow(/distintas/);
  });

  it('los documentos usan una clave propia y la carpeta del volumen', () => {
    expect(loadConfig(env, files()).documentsDir).toBe('/data/documents');
    const same = key();
    const read = files({
      '/run/secrets/organizations-origin-key': same,
      '/run/secrets/organizations-files-key': same,
    });
    expect(() => loadConfig(env, read)).toThrow(/clave propia/);
  });

  it('el mensaje de error no contiene la contraseña ni las claves', () => {
    const secret = 'contrasena-que-no-debe-aparecer';
    try {
      loadConfig({ ...env, DB_PORT: 'no-es-un-numero' }, files({ '/run/secrets/organizations-app-password': secret }));
      throw new Error('se esperaba un error');
    } catch (error) {
      expect((error as Error).message).not.toContain(secret);
    }
  });
});
