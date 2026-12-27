#!/usr/bin/env node
// R2B T347: mide el pico de memoria de svc-identity (384 MB) y svc-organizations (256 MB) y los tiempos con subidas de
// documentos de 5 MB, dos a la vez, mientras hay inicios de sesión (plan.md, "Memoria"). Con --panel mide además las
// consultas habituales del panel (SC-008: el 95 % en menos de 2 segundos). Todo pasa por el gateway.
//
// Uso, con los contenedores recién creados (memory.peak cuenta desde que arrancan):
//   docker compose up -d --build --force-recreate
//   node scripts/measure-r2b.mjs --panel [--businesses 10] [--logins 200]
// --panel pide en la terminal el correo y la contraseña de tu cuenta interna; no se muestran ni se guardan. Cada
// consulta queda anotada en el historial. Con --sin-docker no se mide la memoria.
// Crea datos inventados en la base local y deja sus archivos en el volumen de documentos. No usa secretos del proyecto.
// El certificado local no se verifica.
import { execFile } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { promisify } from 'node:util';

process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '0';
const run = promisify(execFile);

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const BASE = process.env['E2E_BASE_URL'] ?? 'https://localhost';
const ORIGIN = new URL(BASE).origin;
const BUSINESSES = arg('businesses', 10);
const LOGINS = arg('logins', 200);
const ROUNDS = arg('rounds', 20);
const BURST = arg('burst', 30);
const DOCKER = !process.argv.includes('--sin-docker');
const PANEL = process.argv.includes('--panel');
const PASSWORD = 'caballo correcto batería grapa';
const CONTAINERS = {
  'svc-identity': 'spaceglobal-svc-identity-1',
  'svc-organizations': 'spaceglobal-svc-organizations-1',
};
const DOCUMENTS = ['RUC', 'APPOINTMENT', 'REPRESENTATIVE_ID'];
/** Un PDF inventado del tamaño máximo (5 MB). */
const FILE = Buffer.alloc(5 * 1024 * 1024, 'x');
FILE.write('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n', 0);
const END = '\nstartxref\n9\n%%EOF\n';
FILE.write(END, FILE.length - END.length);

const durations = { acceso: [], subida: [], descarga: [], descargasALaVez: [], panel: [] };
const unexpected = {};

async function call(service, path, { method = 'GET', body, file, cookie, expect = 200, time, binary } = {}) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/${service}${path}`, {
    method,
    headers: {
      'Content-Type': file ? 'application/octet-stream' : 'application/json',
      Origin: ORIGIN,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(file ? { body: file } : body ? { body: JSON.stringify(body) } : {}),
  });
  const data = binary ? Buffer.from(await res.arrayBuffer()) : await res.text();
  if (time) durations[time].push(performance.now() - t0);
  if (res.status !== expect) {
    const key = `${method} ${service}${path.split('?')[0].replace(/[0-9a-f-]{36}/g, ':id')} → ${res.status}`;
    unexpected[key] = (unexpected[key] ?? 0) + 1;
    throw new Error(key);
  }
  return { body: binary || !data ? data : JSON.parse(data), headers: res.headers };
}

const sessionCookie = (headers) =>
  headers
    .getSetCookie()
    .find((c) => c.startsWith('__Host-sg_session='))
    ?.split(';')[0];

let legal;
async function createAccount() {
  const email = `medicion.${randomUUID().slice(0, 8)}@ejemplo.com`;
  const id = (type) => legal.find((d) => d.type === type)?.id;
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
  const cookie = sessionCookie(res.headers);
  if (!cookie) throw new Error('La cuenta se creó sin sesión');
  return { email, cookie };
}

async function createBusiness() {
  const owner = await createAccount();
  const company = (
    await call('organizations', '/companies', {
      method: 'POST',
      expect: 201,
      cookie: owner.cookie,
      body: {
        legalName: 'Negocio de Medición',
        taxpayerType: 'PRIVATE_COMPANY',
        taxId: `179${String(randomInt(10_000_000)).padStart(7, '0')}001`,
        location: { country: 'EC', division: '17', city: '1701' },
        address: 'Calle Inventada 123',
      },
    })
  ).body;
  return { ...owner, id: company.id };
}

/** Sube los tres documentos de un negocio, los vuelve a bajar y los envía a revisión. */
async function documents(business) {
  const base = `/companies/${business.id}`;
  const options = { cookie: business.cookie };
  let state;
  for (const type of DOCUMENTS) {
    state = (await call('organizations', `${base}/documents/${type}`, { ...options, method: 'PUT', file: FILE, time: 'subida' }))
      .body;
  }
  for (const type of DOCUMENTS) {
    const got = await call('organizations', `${base}/documents/${type}`, { ...options, binary: true, time: 'descarga' });
    if (got.body.length !== FILE.length) unexpected['un archivo descargado no tiene el tamaño subido'] = 1;
  }
  business.documentsReady = true;
  await call('organizations', `${base}/verification/submit`, { ...options, method: 'POST', body: { version: state.version } });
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

/** Pregunta en la terminal; con `hidden`, lo escrito no se ve. */
function ask(question, hidden = false) {
  let muted = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!muted) process.stderr.write(chunk, encoding);
      done();
    },
  });
  const reader = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    reader.question(question, (answer) => {
      reader.close();
      if (hidden) process.stderr.write('\n');
      resolve(answer);
    });
    muted = hidden;
  });
}

async function staffSession() {
  const email = await ask('Correo de tu cuenta interna: ');
  const password = await ask('Contraseña (no se ve): ', true);
  const res = await call('identity', '/sessions', { method: 'POST', body: { email, password } });
  return sessionCookie(res.headers);
}

/** Las consultas habituales del panel, solo las que el rol de esa persona permite. */
async function panel(cookie, customerEmail) {
  const { permissions } = (await call('identity', '/me', { cookie })).body;
  const can = (...any) => any.some((p) => permissions.includes(p));
  const queries = [
    ['identity', '/panel', true],
    ['identity', '/staff', can('CUENTAS_ADMINISTRAR')],
    ['identity', '/staff-activity?page=1', can('HISTORIAL_VER')],
    ['organizations', '/reviews/summary', can('NEGOCIOS_VER', 'CUENTAS_ADMINISTRAR')],
    ['organizations', '/reviews?status=IN_REVIEW', can('NEGOCIOS_VER')],
    ['organizations', '/reviews-activity?page=1', can('HISTORIAL_VER')],
    ['identity', '/customers/search', can('CLIENTES_BLOQUEAR'), { method: 'POST', body: { email: customerEmail } }],
  ].filter(([, , allowed]) => allowed);
  for (let round = 0; round < ROUNDS; round += 1) {
    for (const [service, path, , options] of queries) {
      await call(service, path, { cookie, time: 'panel', ...options }).catch(() => undefined);
    }
  }
  return queries.map(([service, path]) => `${service}${path.split('?')[0]}`);
}

const MiB = (bytes) => Math.round((Number(bytes) / 1024 / 1024) * 10) / 10;

async function memory(container) {
  const exec = async (...cmd) => (await run('docker', ['exec', container, ...cmd])).stdout;
  const peak = MiB((await exec('cat', '/sys/fs/cgroup/memory.peak')).trim());
  const status = await exec('cat', '/proc/1/status');
  const resident = Math.round((Number(/VmHWM:\s+(\d+)/.exec(status)?.[1]) / 1024) * 10) / 10;
  const inspect = await run('docker', ['inspect', '--format', '{{.HostConfig.Memory}} {{.State.StartedAt}}', container]);
  const [bytes, startedAt] = inspect.stdout.trim().split(' ');
  const limit = MiB(bytes);
  // memory.peak incluye la caché de archivos, que Linux suelta cuando hace falta; VmHWM, código compartido con otros
  // procesos. La memoria propia del servicio no pasó de ninguno de los dos: se juzga con el menor.
  const percent = Math.round((Math.min(peak, resident || peak) / limit) * 1000) / 10;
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
  legal = (await call('identity', '/legal-documents')).body;
  // Se pregunta antes de empezar, para no dejar la medición esperando.
  const staff = PANEL ? await staffSession() : null;

  const businesses = [];
  for (let i = 0; i < BUSINESSES; i += 1) businesses.push(await createBusiness());

  const started = performance.now();
  await Promise.all([
    // Dos a la vez: el máximo que atiende svc-organizations.
    pool(businesses.length, 2, (i) => documents(businesses[i])),
    pool(LOGINS, 8, (i) =>
      call('identity', '/sessions', {
        method: 'POST',
        time: 'acceso',
        body: { email: businesses[i % businesses.length].email, password: PASSWORD },
      }),
    ),
  ]);
  // Muchas descargas del mismo documento a la vez: antes agotaban la memoria del servicio y lo reiniciaban (ADR 0010).
  const ready = businesses.find((b) => b.documentsReady);
  if (ready) {
    await pool(BURST * 3, BURST, () =>
      call('organizations', `/companies/${ready.id}/documents/RUC`, { cookie: ready.cookie, binary: true, time: 'descargasALaVez' }),
    );
  }
  let measured = [];
  if (staff) {
    measured = await panel(staff, businesses[0].email);
    await call('identity', '/sessions/current', { method: 'DELETE', cookie: staff, expect: 204 });
  }
  const seconds = Math.round((performance.now() - started) / 1000);

  const result = {
    fecha: new Date().toISOString(),
    entorno: BASE,
    carga: { negocios: BUSINESSES, archivosDe5MB: BUSINESSES * DOCUMENTS.length, subidasALaVez: 2, descargasALaVez: BURST, accesos: LOGINS, segundos: seconds },
    respuestasInesperadas: unexpected,
    valida: Object.keys(unexpected).length === 0,
    tiempoMs: {
      inicioDeSesion: summary(durations.acceso),
      subida: summary(durations.subida),
      descarga: summary(durations.descarga),
      descargasALaVez: summary(durations.descargasALaVez),
      ...(staff ? { panel: summary(durations.panel) } : {}),
    },
  };
  if (staff) {
    result.consultasDelPanel = measured;
    result.sc008 = result.tiempoMs.panel.p95 < 2000 ? 'cumple (p95 menor de 2 s)' : 'NO cumple';
  }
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
