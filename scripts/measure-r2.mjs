#!/usr/bin/env node
// R2 T223: mide el pico de memoria y el p95 de svc-identity (384 MB) y svc-organizations (256 MB) con la carga de
// R1 (inicios de sesión) y, a la vez, el recorrido de negocios, establecimientos, equipo e invitaciones
// (plan.md "Límites de memoria"; RNF-004). Todo pasa por el gateway, como una persona real.
//
// Uso, con los contenedores recién creados (memory.peak cuenta desde que arrancan):
//   docker compose up -d --build --force-recreate
//   node scripts/measure-r2.mjs [--accounts 40] [--logins 400] [--concurrency 8] [--businesses 20]
// Con --sin-docker solo prueba el recorrido, sin medir memoria.
// Crea datos inventados en la base local. No usa ni imprime secretos. El certificado local no se verifica.
import { execFile } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '0';
const run = promisify(execFile);

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const BASE = process.env['E2E_BASE_URL'] ?? 'https://localhost';
const ORIGIN = new URL(BASE).origin;
const ACCOUNTS = arg('accounts', 40);
const LOGINS = arg('logins', 400);
const CONCURRENCY = arg('concurrency', 8);
const BUSINESSES = arg('businesses', 20);
const DOCKER = !process.argv.includes('--sin-docker');
const PASSWORD = 'caballo correcto batería grapa';
const CONTAINERS = {
  'svc-identity': 'spaceglobal-svc-identity-1',
  'svc-organizations': 'spaceglobal-svc-organizations-1',
};
const LOCATION = { country: 'EC', division: '17', city: '1701' };

const durations = { acceso: [], negocios: [] };
const unexpected = {};

/** Llama a un servicio por el gateway. Un estado distinto del esperado invalida la medición. */
async function call(service, path, { method = 'GET', body, cookie, expect = 200, time } = {}) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/${service}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (time) durations[time].push(performance.now() - t0);
  if (res.status !== expect) {
    const key = `${method} ${service}${path.replace(/[0-9a-f-]{36}/g, ':id')} → ${res.status}`;
    unexpected[key] = (unexpected[key] ?? 0) + 1;
    throw new Error(key);
  }
  return { body: text ? JSON.parse(text) : undefined, headers: res.headers };
}

let documents;
async function createAccount() {
  const email = `medicion.${randomUUID().slice(0, 8)}@ejemplo.com`;
  const id = (type) => documents.find((d) => d.type === type)?.id;
  const res = await call('identity', '/accounts', {
    method: 'POST',
    expect: 201,
    body: {
      fullName: 'Persona de Medición',
      email,
      password: PASSWORD,
      location: { country: 'EC' },
      isAdult: true,
      termsDocumentId: id('TERMS'),
      privacyDocumentId: id('PRIVACY'),
    },
  });
  const cookie = res.headers
    .getSetCookie()
    .find((c) => c.startsWith('__Host-sg_session='))
    ?.split(';')[0];
  if (!cookie) throw new Error('La cuenta se creó sin sesión');
  return { email, cookie };
}

/** Un negocio completo: registro, local, invitación aceptada por otra persona y sus pantallas. */
async function journey() {
  const owner = await createAccount();
  const org = (path, options = {}) =>
    call('organizations', path, { cookie: owner.cookie, time: 'negocios', ...options });
  const company = (
    await org('/companies', {
      method: 'POST',
      expect: 201,
      body: {
        legalName: 'Negocio de Medición',
        taxpayerType: 'PRIVATE_COMPANY',
        taxId: `179${String(randomInt(10_000_000)).padStart(7, '0')}001`,
        location: LOCATION,
        address: 'Calle Inventada 123',
      },
    })
  ).body;
  const base = `/companies/${company.id}`;
  await org(`${base}/establishments`, {
    method: 'POST',
    expect: 201,
    body: { name: 'Local de Medición', location: LOCATION, address: 'Calle Inventada 456', timeZone: 'America/Guayaquil' },
  });
  const { link } = (await org(`${base}/invitations`, { method: 'POST', expect: 201, body: { role: 'MEMBER' } })).body;
  const token = link.slice(link.indexOf('#t=') + 3);
  const guest = await createAccount();
  await org('/invitations/preview', { method: 'POST', body: { token }, cookie: undefined });
  await org('/invitations/accept', { method: 'POST', body: { token }, cookie: guest.cookie });
  const screens = ['', '/members', '/invitations', '/establishments', '/verification'];
  for (let round = 0; round < 5; round += 1) {
    await org('/companies');
    for (const screen of screens) await org(`${base}${screen}`);
  }
}

/** Ejecuta `total` tareas con la concurrencia pedida. Una tarea fallida ya quedó anotada. */
async function pool(total, concurrency, task) {
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < total) {
        const i = next;
        next += 1;
        await task(i).catch((error) => {
          const key = error instanceof Error ? error.message : String(error);
          unexpected[key] ??= 1;
        });
      }
    }),
  );
}

const MiB = (bytes) => Math.round((Number(bytes) / 1024 / 1024) * 10) / 10;

/** Pico real del contenedor: `memory.peak` del cgroup y `VmHWM` del proceso de Node. */
async function memory(container) {
  const exec = async (...cmd) => (await run('docker', ['exec', container, ...cmd])).stdout;
  const peak = MiB((await exec('cat', '/sys/fs/cgroup/memory.peak')).trim());
  const status = await exec('cat', '/proc/1/status');
  const resident = Math.round((Number(/VmHWM:\s+(\d+)/.exec(status)?.[1]) / 1024) * 10) / 10;
  const inspect = await run('docker', ['inspect', '--format', '{{.HostConfig.Memory}} {{.State.StartedAt}}', container]);
  const [bytes, startedAt] = inspect.stdout.trim().split(' ');
  const limit = MiB(bytes);
  const percent = Math.round((peak / limit) * 1000) / 10;
  return {
    limiteMiB: limit,
    picoContenedorMiB: peak,
    picoProcesoVmHWMMiB: resident,
    porcentajeDelLimite: percent,
    resultado: percent <= 85 ? 'cumple (85 % o menos)' : 'NO cumple (supera el 85 %)',
    arrancado: startedAt,
  };
}

const summary = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => Math.round(sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0);
  return { peticiones: sorted.length, p50: at(50), p95: at(95), max: at(100) };
};

async function main() {
  await call('identity', '/health');
  await call('organizations', '/health');
  documents = (await call('identity', '/legal-documents')).body;

  const emails = [];
  for (let i = 0; i < ACCOUNTS; i += 1) emails.push((await createAccount()).email);

  const started = performance.now();
  await Promise.all([
    pool(LOGINS, CONCURRENCY, (i) =>
      call('identity', '/sessions', {
        method: 'POST',
        time: 'acceso',
        body: { email: emails[i % emails.length], password: PASSWORD },
      }),
    ),
    pool(BUSINESSES, Math.min(CONCURRENCY, BUSINESSES), journey),
  ]);
  const seconds = Math.round((performance.now() - started) / 1000);

  const result = {
    fecha: new Date().toISOString(),
    entorno: BASE,
    carga: { cuentas: ACCOUNTS, accesos: LOGINS, negocios: BUSINESSES, concurrencia: CONCURRENCY, segundos: seconds },
    respuestasInesperadas: unexpected,
    valida: Object.keys(unexpected).length === 0,
    tiempoMs: { inicioDeSesion: summary(durations.acceso), organizaciones: summary(durations.negocios) },
  };
  if (DOCKER) {
    result.memoria = {};
    for (const [service, container] of Object.entries(CONTAINERS)) result.memoria[service] = await memory(container);
  }
  console.log(JSON.stringify(result, null, 2));
  if (!result.valida) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
