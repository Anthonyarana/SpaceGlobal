#!/usr/bin/env node
// R3 T414: mide el pico de memoria de svc-catalog (384 MB) con muchas fotos subidas y vistas a la vez (plan.md,
// "Memoria"): logos y, desde la fase 3, fotos de espacios, que se guardan en 1600 px y pesan más. Falla si pasa del 85 % de su límite, si se reinicia o si hay respuestas inesperadas. Todo pasa por el
// gateway.
//
// Uso, con los contenedores recién creados (memory.peak cuenta desde que arrancan):
//   docker compose up -d --build --force-recreate --wait
//   node scripts/measure-r3.mjs [--subidas 10] [--vistas 30]
// Crea en la base local 3 negocios inventados y los marca como verificados directamente en PostgreSQL (solo los que
// acaba de crear y solo en esta PC): pasarlos por la revisión pediría dos cuentas internas. Deja sus logos y sus espacios,
// con hasta 3 fotos cada uno, en el volumen de fotos. No usa secretos del proyecto. El certificado local no se verifica.
// Con --sin-docker no mide la memoria ni verifica los negocios (hay que pasar MEDICION_PSQL).
import { execFile } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '0';
const run = promisify(execFile);
// sharp es dependencia de svc-catalog: con él se generan las imágenes. No hay fotos de nadie.
const sharp = createRequire(new URL('../apps/svc-catalog/package.json', import.meta.url))('sharp');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const BASE = process.env['E2E_BASE_URL'] ?? 'https://localhost';
const ORIGIN = new URL(BASE).origin;
const UPLOADS = arg('subidas', 10);
const VIEWERS = arg('vistas', 30);
const DOCKER = !process.argv.includes('--sin-docker');
/** Nginx admite 3 subidas a la vez desde una misma dirección. */
const LANES = 3;
const PASSWORD = 'caballo correcto batería grapa';
const CONTAINER = 'spaceglobal-svc-catalog-1';
const COMPOSE_DIR = fileURLToPath(new URL('..', import.meta.url));

if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) {
  console.error('Esta medición crea datos inventados: solo se ejecuta contra esta PC.');
  process.exit(1);
}

const durations = { subida: [], vista: [] };
const unexpected = {};
const note = (key) => (unexpected[key] = (unexpected[key] ?? 0) + 1);

async function call(service, path, { method = 'GET', body, image, cookie, expect = 200, time } = {}) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/${service}${path}`, {
    method,
    headers: {
      Origin: ORIGIN,
      ...(image ? { 'Content-Type': image.type } : body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(image ? { body: image.data } : body ? { body: JSON.stringify(body) } : {}),
  });
  const data = Buffer.from(await res.arrayBuffer());
  if (time) durations[time].push(performance.now() - t0);
  if (res.status !== expect) {
    const key = `${method} ${service}${path.split('?')[0].replace(/[0-9a-f-]{36}/g, ':id')} → ${res.status}`;
    note(key);
    throw new Error(key);
  }
  const json = String(res.headers.get('content-type')).includes('json') && data.length;
  return { body: json ? JSON.parse(data.toString('utf8')) : data, headers: res.headers };
}

/** Las imágenes más pesadas de abrir que el servidor admite. */
async function images() {
  const canvas = (width, height, channels) =>
    sharp({ create: { width, height, channels, background: { r: 14, g: 90, b: 110, alpha: 0.5 } } });
  const png = (data) => ({ type: 'image/png', data });
  const jpg = (data) => ({ type: 'image/jpeg', data });
  return [
    png(await canvas(5000, 5000, 4).png().toBuffer()),
    png(await canvas(5000, 5000, 4).toColourspace('rgb16').png().toBuffer()),
    png(await canvas(5000, 5000, 4).toColourspace('rgb16').png().withMetadata({ orientation: 6 }).toBuffer()),
    jpg(await canvas(5000, 5000, 3).jpeg().withMetadata({ orientation: 6 }).toBuffer()),
    // Entrelazada y progresiva en el tope que admiten.
    png(await canvas(2560, 2560, 4).toColourspace('rgb16').png({ progressive: true }).toBuffer()),
    jpg(await canvas(2560, 2560, 3).toColourspace('cmyk').jpeg({ progressive: true }).toBuffer()),
  ];
}

let legal;
async function createBusiness() {
  const id = (type) => legal.find((d) => d.type === type)?.id;
  const account = await call('identity', '/accounts', {
    method: 'POST',
    expect: 201,
    body: {
      fullName: 'Persona de Medición',
      email: `medicion.${randomUUID().slice(0, 8)}@ejemplo.com`,
      password: PASSWORD,
      location: { country: 'EC' },
      isAdult: true,
      termsDocumentId: id('TERMS'),
      privacyDocumentId: id('PRIVACY'),
    },
  });
  const cookie = account.headers
    .getSetCookie()
    .find((c) => c.startsWith('__Host-sg_session='))
    ?.split(';')[0];
  if (!cookie) throw new Error('La cuenta se creó sin sesión');
  const company = await call('organizations', '/companies', {
    method: 'POST',
    expect: 201,
    cookie,
    body: {
      legalName: 'Negocio de Medición',
      taxpayerType: 'PRIVATE_COMPANY',
      taxId: `179${String(randomInt(10_000_000)).padStart(7, '0')}001`,
      location: { country: 'EC', division: '17', city: '1701' },
      address: 'Calle Inventada 123',
    },
  });
  const place = await call('organizations', `/companies/${company.body.id}/establishments`, {
    method: 'POST',
    expect: 201,
    cookie,
    body: {
      name: 'Local de Medición',
      location: { country: 'EC', division: '17', city: '1701' },
      address: 'Calle Inventada 123',
      timeZone: 'America/Guayaquil',
    },
  });
  return { cookie, id: company.body.id, place: place.body.id, version: 0, logo: null, space: '', photos: [] };
}

/** Un espacio en borrador, para sus fotos. El negocio ya tiene que estar verificado. */
async function createSpace(business) {
  const space = await call('catalog', `/companies/${business.id}/resources`, {
    method: 'POST',
    expect: 201,
    cookie: business.cookie,
    body: {
      id: randomUUID(),
      kind: 'SPACE',
      categoryCode: 'ROOM',
      establishmentId: business.place,
      name: 'Espacio de Medición',
      description: 'Datos inventados para medir la memoria.',
      space: { capacity: 10 },
    },
  });
  business.space = space.body.id;
}

async function verify(businesses) {
  const ids = businesses.map((b) => `'${String(b.id).replace(/[^0-9a-f-]/g, '')}'`).join(',');
  const sql = `SET session_replication_role = replica; UPDATE proveedores.expediente SET estado = 'VERIFICADA' WHERE empresa_id IN (${ids});`;
  const test = process.env['MEDICION_PSQL'];
  if (test) return run('psql', [test, '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  const psql = ['compose', 'exec', '-T', '-u', 'postgres', 'postgres', 'psql', '-U', 'postgres', '-d', 'sg_organizations'];
  return run('docker', [...psql, '-v', 'ON_ERROR_STOP=1', '-c', sql], { cwd: COMPOSE_DIR });
}

async function upload(business, image) {
  const res = await call('catalog', `/companies/${business.id}/logo?version=${business.version}`, {
    method: 'PUT',
    cookie: business.cookie,
    image,
    time: 'subida',
  });
  business.version = res.body.version;
  business.logo = res.body.logoId;
}

/** Sube una foto del espacio y quita la más antigua, para no pasar de 3. */
async function uploadPhoto(business, image) {
  const base = `/companies/${business.id}/resources/${business.space}/photos`;
  const id = randomUUID();
  await call('catalog', `${base}/${id}`, { method: 'PUT', expect: 201, cookie: business.cookie, image, time: 'subida' });
  business.photos.push(id);
  if (business.photos.length <= 3) return;
  await call('catalog', `${base}/${business.photos.shift()}`, { method: 'DELETE', expect: 204, cookie: business.cookie });
}

async function view(business) {
  const size = Math.random() < 0.5 ? 'list' : 'page';
  const photo = Math.random() < 0.7 ? business.photos.at(-1) : undefined;
  const path = photo ? `resources/${business.space}/photos/${photo}` : 'logo';
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/catalog/companies/${business.id}/${path}/${size}`, {
    headers: { Cookie: business.cookie },
  });
  const data = await res.arrayBuffer();
  durations.vista.push(performance.now() - t0);
  // 404: justo se cambió.
  if (res.status !== 200 && res.status !== 404) note(`GET foto → ${res.status}`);
  if (res.status === 200 && data.byteLength !== Number(res.headers.get('content-length'))) note('una foto llegó incompleta');
}

const MiB = (bytes) => Math.round((Number(bytes) / 1024 / 1024) * 10) / 10;

async function inspect() {
  const format = '{{.HostConfig.Memory}} {{.State.StartedAt}} {{.RestartCount}} {{.State.OOMKilled}}';
  const [bytes, startedAt, restarts, oom] = (await run('docker', ['inspect', '--format', format, CONTAINER])).stdout
    .trim()
    .split(' ');
  return { bytes, startedAt, restarts, oom: oom === 'true' };
}

async function memory(before) {
  const exec = async (...cmd) => (await run('docker', ['exec', CONTAINER, ...cmd])).stdout;
  const after = await inspect();
  const peak = MiB((await exec('cat', '/sys/fs/cgroup/memory.peak')).trim());
  const status = await exec('cat', '/proc/1/status');
  const resident = Math.round((Number(/VmHWM:\s+(\d+)/.exec(status)?.[1]) / 1024) * 10) / 10;
  const limit = MiB(after.bytes);
  // Como en R2B (ADR 0010): se juzga con el menor entre el pico del contenedor y el del proceso.
  const percent = Math.round((Math.min(peak, resident || peak) / limit) * 1000) / 10;
  const restarted = after.startedAt !== before.startedAt || after.restarts !== before.restarts || after.oom;
  return {
    limiteMiB: limit,
    picoContenedorMiB: peak,
    picoProcesoVmHWMMiB: resident,
    porcentajeDelLimite: percent,
    seReinicio: restarted,
    resultado: percent <= 85 && !restarted ? 'cumple (85 % o menos, sin reinicios)' : 'NO cumple',
    arrancado: before.startedAt,
  };
}

const summary = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => Math.round(sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0);
  return { peticiones: sorted.length, p50: at(50), p95: at(95), max: at(100) };
};

async function main() {
  for (const service of ['identity', 'organizations', 'catalog']) await call(service, '/health');
  legal = (await call('identity', '/legal-documents')).body;
  console.error('Generando las imágenes…');
  const files = await images();
  const before = DOCKER ? await inspect() : null;
  console.error('Creando los negocios inventados…');
  const businesses = [];
  for (let i = 0; i < LANES; i += 1) businesses.push(await createBusiness());
  await verify(businesses);
  for (const business of businesses) {
    await upload(business, files[0]);
    await createSpace(business);
  }

  console.error('Subiendo y viendo a la vez…');
  const started = performance.now();
  let uploading = true;
  const uploads = Promise.all(
    businesses.map(async (business, lane) => {
      // Dos fotos de espacio por cada logo.
      for (let i = 0; i < UPLOADS; i += 1) {
        const send = i % 3 === 2 ? upload : uploadPhoto;
        await send(business, files[(i + lane) % files.length]).catch(() => undefined);
      }
    }),
  ).finally(() => (uploading = false));
  const viewers = Array.from({ length: VIEWERS }, async (_, i) => {
    while (uploading) await view(businesses[i % businesses.length]).catch(() => note('una vista falló'));
  });
  await Promise.all([uploads, ...viewers]);

  const result = {
    fecha: new Date().toISOString(),
    entorno: BASE,
    carga: {
      subidas: LANES * UPLOADS,
      subidasALaVez: LANES,
      vistasALaVez: VIEWERS,
      segundos: Math.round((performance.now() - started) / 1000),
    },
    respuestasInesperadas: unexpected,
    valida: Object.keys(unexpected).length === 0,
    tiempoMs: { subida: summary(durations.subida), vista: summary(durations.vista) },
    ...(before ? { memoria: { 'svc-catalog': await memory(before) } } : {}),
  };
  console.log(JSON.stringify(result, null, 2));
  if (!result.valida || result.memoria?.['svc-catalog'].resultado === 'NO cumple') process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
