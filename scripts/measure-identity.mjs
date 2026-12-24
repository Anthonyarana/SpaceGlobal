#!/usr/bin/env node
// T077: mide el tiempo de inicio de sesión (SC-002: el 95 % en menos de 2 s) y la memoria de svc-identity (límite de
// 256 MB, plan.md) contra el entorno completo levantado con `docker compose up` desde la carpeta principal.
// El cliente corre en otro proceso que el servicio y pasa por el gateway (TLS, Nginx), como una persona real.
//
// Uso:  node scripts/measure-identity.mjs [--accounts 40] [--logins 400] [--concurrency 8]
// Crea cuentas de prueba con datos inventados (principio IX, regla 8). No usa ni imprime secretos.
// El certificado local no está firmado por una autoridad pública: este proceso no lo verifica.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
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
const CONTAINER = 'spaceglobal-svc-identity-1';
const PASSWORD = 'caballo correcto batería grapa';

const api = (path, init = {}) =>
  fetch(`${BASE}/api/identity${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...init.headers },
  });

/** Memoria del contenedor en MiB, según `docker stats`. */
async function memoryMiB() {
  const { stdout } = await run('docker', ['stats', '--no-stream', '--format', '{{.MemUsage}}', CONTAINER]);
  const [used, limit] = stdout.trim().split(' / ');
  const toMiB = (v) => {
    const n = parseFloat(v);
    if (v.endsWith('GiB')) return n * 1024;
    if (v.endsWith('KiB')) return n / 1024;
    if (v.endsWith('kB')) return n / 1024;
    return n;
  };
  return { used: toMiB(used), limit: toMiB(limit) };
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

async function main() {
  const health = await api('/health');
  if (!health.ok) throw new Error(`El entorno no responde en ${BASE} (${health.status})`);
  const docs = await (await api('/legal-documents')).json();
  const id = (type) => docs.find((d) => d.type === type)?.id;

  const idle = await memoryMiB();

  const emails = [];
  for (let i = 0; i < ACCOUNTS; i += 1) {
    const email = `medicion.${randomUUID().slice(0, 8)}@ejemplo.com`;
    const res = await api('/accounts', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Persona de Medición',
        email,
        password: PASSWORD,
        location: { country: 'EC' },
        isAdult: true,
        termsDocumentId: id('TERMS'),
        privacyDocumentId: id('PRIVACY'),
      }),
    });
    if (res.status !== 201) throw new Error(`No se pudo crear la cuenta de medición: ${res.status}`);
    emails.push(email);
  }

  // Muestreo de memoria durante los accesos.
  let peak = idle.used;
  let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      try {
        peak = Math.max(peak, (await memoryMiB()).used);
      } catch {
        // Una muestra fallida no invalida la medición.
      }
    }
  })();

  const durations = [];
  const statuses = {};
  let next = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < LOGINS) {
        const i = next;
        next += 1;
        const t0 = performance.now();
        const res = await api('/sessions', {
          method: 'POST',
          body: JSON.stringify({ email: emails[i % emails.length], password: PASSWORD }),
        });
        await res.arrayBuffer();
        durations.push(performance.now() - t0);
        statuses[res.status] = (statuses[res.status] ?? 0) + 1;
      }
    }),
  );
  const total = performance.now() - started;
  sampling = false;
  await sampler;
  const after = await memoryMiB();

  durations.sort((a, b) => a - b);
  const ms = (v) => Math.round(v);
  const result = {
    fecha: new Date().toISOString(),
    entorno: BASE,
    cuentas: ACCOUNTS,
    accesos: LOGINS,
    concurrencia: CONCURRENCY,
    estados: statuses,
    accesoMs: {
      p50: ms(percentile(durations, 50)),
      p95: ms(percentile(durations, 95)),
      p99: ms(percentile(durations, 99)),
      max: ms(durations.at(-1)),
    },
    accesosPorSegundo: Math.round((LOGINS / total) * 1000 * 10) / 10,
    memoriaMiB: {
      enReposo: Math.round(idle.used),
      pico: Math.round(peak),
      alTerminar: Math.round(after.used),
      limite: Math.round(after.limit),
    },
    sc002: percentile(durations, 95) < 2000 ? 'cumple' : 'NO cumple',
  };
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
