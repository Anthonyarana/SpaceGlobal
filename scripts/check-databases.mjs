#!/usr/bin/env node
// R3 T403: comprueba que existan las bases de todos los servicios, antes de compilar nada. Con un volumen que ya tiene
// datos, PostgreSQL no ejecuta solo los guiones nuevos. No crea ni borra nada: dice qué comando ejecutar.
import { execFileSync } from 'node:child_process';

const DATABASES = [
  { name: 'sg_identity', command: 'docker compose up -d --wait postgres' },
  { name: 'sg_organizations', command: 'pnpm db:init:organizations' },
  { name: 'sg_catalog', command: 'pnpm db:init:catalog' },
  { name: 'sg_reservations', command: 'pnpm db:init:reservations' },
  { name: 'sg_finance', command: 'pnpm db:init:finance' },
];
const compose = (args) =>
  execFileSync('docker', ['compose', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

let existing;
try {
  // Si cambió la configuración de postgres (un secreto nuevo), se vuelve a crear el contenedor; los datos quedan.
  compose(['up', '-d', '--wait', 'postgres']);
  existing = compose(['exec', '-T', '-u', 'postgres', 'postgres', 'psql', '-U', 'postgres', '-tAc', 'SELECT datname FROM pg_database'])
    .split('\n')
    .map((line) => line.trim());
} catch (error) {
  console.error(`No se pudo consultar PostgreSQL: ${String(error.stderr ?? error.message).trim()}`);
  process.exit(1);
}

const missing = DATABASES.filter((db) => !existing.includes(db.name));
for (const db of missing) console.error(`Falta la base ${db.name}. Ejecuta: ${db.command}`);
if (!missing.length) console.log('No falta ninguna base.');
process.exit(missing.length ? 1 : 0);
