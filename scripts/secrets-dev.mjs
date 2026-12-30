#!/usr/bin/env node
// Genera las claves, contraseñas y el certificado TLS del entorno LOCAL en .secrets/ (ignorada por Git).
// Constitución, principio V: los secretos nunca entran en Git, en las imágenes ni en instrucciones a agentes.
//
// Uso:  pnpm secrets:dev            crea solo lo que falta
//       pnpm secrets:dev --check       no crea nada: dice qué falta y termina con error si falta algo
//       pnpm secrets:dev --rotate-tls  regenera el certificado local (las claves de datos NUNCA se regeneran)
//
// IMPORTANTE: identity-pii-keys.json cifra los datos personales. Si se pierde o se reemplaza, los datos cifrados
// con esa clave no se pueden recuperar (research.md §6). Por eso este script nunca sobrescribe claves existentes.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from 'selfsigned';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, '.secrets');
const rotateTls = process.argv.includes('--rotate-tls');

const b64 = (bytes) => randomBytes(bytes).toString('base64');
// Contraseñas sin caracteres que haya que escapar en URL o en shell.
const password = () => randomBytes(32).toString('base64url');

/** @type {Array<{ name: string, create: () => string | Promise<string>, description: string }>} */
const secrets = [
  { name: 'postgres-superuser-password', create: password, description: 'superusuario de PostgreSQL (solo local)' },
  { name: 'identity-migrator-password', create: password, description: 'rol sg_identity_migrator' },
  { name: 'identity-app-password', create: password, description: 'rol sg_identity_app' },
  {
    name: 'identity-pii-keys.json',
    description: 'claves AES-256-GCM de datos personales, con versión',
    create: () => `${JSON.stringify({ current: 1, keys: { 1: b64(32) } }, null, 2)}\n`,
  },
  { name: 'identity-email-index-key', create: () => b64(32), description: 'clave HMAC-SHA-256 de la huella del correo' },
  { name: 'identity-origin-key', create: () => b64(32), description: 'clave HMAC-SHA-256 de la huella del origen' },
  // R2 T118: svc-organizations (research.md §5 y §6). Claves propias: cada servicio descifra solo sus datos.
  { name: 'organizations-migrator-password', create: password, description: 'rol sg_organizations_migrator' },
  { name: 'organizations-app-password', create: password, description: 'rol sg_organizations_app' },
  {
    name: 'organizations-pii-keys.json',
    description: 'claves AES-256-GCM de razón social, RUC y direcciones, con versión',
    create: () => `${JSON.stringify({ current: 1, keys: { 1: b64(32) } }, null, 2)}\n`,
  },
  { name: 'organizations-ruc-index-key', create: () => b64(32), description: 'clave HMAC-SHA-256 de la huella del RUC' },
  { name: 'organizations-origin-key', create: () => b64(32), description: 'clave HMAC-SHA-256 de la huella del origen' },
  // R2B fase 4: sin esta clave los documentos guardados no se pueden abrir.
  { name: 'organizations-files-key', create: () => b64(32), description: 'clave AES-256-GCM de los documentos' },
  {
    name: 'organizations-to-identity-token',
    create: password,
    description: 'token de servicio de svc-organizations ante la API interna de svc-identity',
  },
  // R3 T403: svc-catalog. Un token distinto por cada par de servicios.
  { name: 'catalog-migrator-password', create: password, description: 'rol sg_catalog_migrator' },
  { name: 'catalog-app-password', create: password, description: 'rol sg_catalog_app' },
  { name: 'catalog-to-identity-token', create: password, description: 'token de svc-catalog ante svc-identity' },
  { name: 'catalog-to-organizations-token', create: password, description: 'token de svc-catalog ante svc-organizations' },
  // R3 T433: svc-reservations.
  { name: 'reservations-migrator-password', create: password, description: 'rol sg_reservations_migrator' },
  { name: 'reservations-app-password', create: password, description: 'rol sg_reservations_app' },
  { name: 'reservations-to-identity-token', create: password, description: 'token de svc-reservations ante svc-identity' },
  { name: 'reservations-to-catalog-token', create: password, description: 'token de svc-reservations ante svc-catalog' },
  { name: 'catalog-to-reservations-token', create: password, description: 'token de svc-catalog ante svc-reservations' },
  // R4: reservas pregunta el papel de una persona en un negocio.
  {
    name: 'reservations-to-organizations-token',
    create: password,
    description: 'token de svc-reservations ante svc-organizations',
  },
  // R4 fase 5: organizaciones pide permiso a reservas antes de cambiar un establecimiento.
  {
    name: 'organizations-to-reservations-token',
    create: password,
    description: 'token de svc-organizations ante svc-reservations',
  },
  // R4 6A: svc-finance, el cobro simulado.
  { name: 'finance-migrator-password', create: password, description: 'rol sg_finance_migrator' },
  { name: 'finance-app-password', create: password, description: 'rol sg_finance_app' },
  { name: 'reservations-to-finance-token', create: password, description: 'token de svc-reservations ante svc-finance' },
  // R4 fase 9: los avisos entre servicios.
  { name: 'redis-events-password', create: password, description: 'contraseña de redis-events' },
];

/** Un archivo. Si Docker arrancó cuando faltaba, dejó en su lugar una carpeta vacía: eso no es una clave. */
const present = (file) => existsSync(file) && statSync(file).isFile();

if (process.argv.includes('--check')) {
  const files = [...secrets.map((s) => s.name), 'tls/localhost.crt', 'tls/localhost.key'];
  const missing = files.filter((name) => !present(path.join(dir, name)));
  if (missing.length) console.error(`Falta en .secrets/: ${missing.join(', ')}. Ejecuta: pnpm secrets:dev`);
  else console.log('No falta ninguna clave.');
  process.exit(missing.length ? 1 : 0);
}

function write(file, content) {
  // rmdir solo quita carpetas vacías: si tuviera algo dentro, fallaría sin borrar nada.
  if (existsSync(file) && statSync(file).isDirectory()) rmdirSync(file);
  writeFileSync(file, content, { encoding: 'utf8', mode: 0o600 });
}

mkdirSync(dir, { recursive: true, mode: 0o700 });
mkdirSync(path.join(dir, 'tls'), { recursive: true, mode: 0o700 });

let created = 0;
for (const secret of secrets) {
  const file = path.join(dir, secret.name);
  if (present(file)) {
    console.log(`= ${secret.name} ya existe; se conserva`);
    continue;
  }
  write(file, await secret.create());
  created += 1;
  console.log(`+ ${secret.name} (${secret.description})`);
}

const certFile = path.join(dir, 'tls', 'localhost.crt');
const keyFile = path.join(dir, 'tls', 'localhost.key');
if (rotateTls || !present(certFile) || !present(keyFile)) {
  const now = new Date();
  const pems = await generate([{ name: 'commonName', value: 'localhost' }], {
    keyType: 'ec',
    curve: 'P-256',
    algorithm: 'sha256',
    notBeforeDate: now,
    notAfterDate: new Date(now.getTime() + 397 * 24 * 60 * 60 * 1000),
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, critical: true },
      { name: 'extKeyUsage', serverAuth: true },
      {
        name: 'subjectAltName',
        altNames: [
          { type: 2, value: 'localhost' },
          { type: 7, ip: '127.0.0.1' },
          { type: 7, ip: '::1' },
        ],
      },
    ],
  });
  write(certFile, pems.cert);
  write(keyFile, pems.private);
  created += 1;
  console.log('+ tls/localhost.crt y tls/localhost.key (certificado local, 397 días)');
} else {
  console.log('= tls/localhost.crt ya existe; se conserva (usa --rotate-tls para regenerarlo)');
}

console.log(
  created > 0
    ? `\nListo: ${created} secreto(s) nuevo(s) en .secrets/. Respáldalos: sin identity-pii-keys.json, organizations-pii-keys.json ni organizations-files-key los datos no se recuperan.`
    : '\nNo había nada que generar.',
);
