#!/usr/bin/env node
// R3 T414 y T449, y R4 T518 (búsqueda con fecha y cuadrícula): mide el catálogo con miles de ofertas y con muchas fotos subidas y vistas a la vez, todo por el
// gateway (spec 004 y 005, SC-003; plan.md, "Memoria"). Falla si el catálogo, una oferta, la búsqueda con fecha o la
// cuadrícula tardan 2 s o más en el percentil 95,
// si un servicio pasa del 85 % de su límite o se reinicia, o si hay respuestas inesperadas.
// R4 T544: al final, varias personas guardan y pagan a la vez (rechazado y aprobado repetido) y comprueba que en
// `sg_finance` quede un cobro por reserva; así se mide también la memoria de svc-finance.
// R4 9B (T563): después suspende esos negocios y comprueba una devolución por cada reserva anulada.
// R4 fase 10 (T566): las copias llevan además muchas reservas confirmadas (unas 40 000 con 5000 ofertas), para que la
// búsqueda y la cuadrícula descarten de verdad, y se mide lo que ve quien las recibe.
//
// **No toca tu base ni tus fotos.** Levanta una copia aparte del proyecto ("spaceglobal-medicion", en los puertos 8444 y
// 8081), con bases y volúmenes propios y vacíos, y al terminar la apaga y borra solo esos tres volúmenes. Usa las mismas
// claves locales de .secrets/ (las monta Docker; el guion no las lee). Todo lo que se crea es inventado.
//
// Uso:  node scripts/measure-r3.mjs [--ofertas 5000] [--segundos 120] [--visitantes 20] [--conservar]
//   --conservar  deja la copia encendida para mirarla en https://localhost:8444 (la siguiente medición la borra)
// El resultado queda también en out/medicion/resultado.json y, si algo falla, los registros en out/medicion/registros.log.
// Con Ctrl + C apaga y borra la copia antes de salir.
// Con --sin-docker mide contra un entorno temporal ya levantado (E2E_BASE_URL, MEDICION_PSQL y MEDICION_FOTOS): no mide
// memoria.
import { execFile, spawn } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { link, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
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
const flag = (name) => process.argv.includes(`--${name}`);
const DOCKER = !flag('sin-docker');
const OFFERS = arg('ofertas', 5000);
const SECONDS = arg('segundos', 120);
const VIEWERS = arg('visitantes', 20);
const PROJECT = 'spaceglobal-medicion';
const VOLUMES = ['pgdata', 'documentos', 'fotos', 'eventos'].map((name) => `${PROJECT}_${name}`);
const BASE = DOCKER ? 'https://localhost:8444' : (process.env['E2E_BASE_URL'] ?? '');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
/** Negocios que se ven y negocios suspendidos, cuyas ofertas no deben aparecer. */
const VISIBLE = 20;
const HIDDEN = 5;
/** Ofertas ocultas seguidas: más del doble de las 200 que revisa una consulta (plan.md). */
const HIDDEN_RUN = 500;
/** Días hábiles seguidos con una reserva confirmada en cada copia. */
const BOOKED_DAYS = 10;
/** Nginx admite 3 subidas a la vez desde una misma dirección. */
const LANES = 3;
const PASSWORD = 'caballo correcto batería grapa';
/** Con su límite de memoria juzgado (constitución); postgres y gateway solo se informan. */
const SERVICES = ['svc-identity', 'svc-organizations', 'svc-catalog', 'svc-reservations', 'svc-finance', 'redis-events'];
const CATEGORIES = ['ROOM', 'OFFICE', 'AUDITORIUM', 'TERRACE'];
const TYPES = [undefined, undefined, undefined, 'rooms', 'offices', 'auditoriums'];

if (!BASE || !['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) {
  console.error('Esta medición crea datos inventados: solo se ejecuta contra un entorno temporal de esta PC.');
  process.exit(1);
}
if (!Number.isInteger(OFFERS) || OFFERS < 1 || !(SECONDS > 0) || !(VIEWERS > 0)) {
  console.error('--ofertas, --segundos y --visitantes necesitan un número mayor que cero.');
  process.exit(1);
}
const ORIGIN = new URL(BASE).origin;
const OUT = path.join(ROOT, 'out', 'medicion');

// --- Docker: solo la copia temporal. ---

const ENV = { ...process.env, HTTPS_PORT: '8444', HTTP_PORT: '8081', ALLOWED_ORIGINS: BASE };
const compose = (...args) => ['compose', '-p', PROJECT, ...args];
const docker = (args) => run('docker', args, { cwd: ROOT, env: ENV, maxBuffer: 64 * 1024 * 1024 });

/** Con la salida a la vista (compilar tarda) o con datos por la entrada. */
function dockerLive(args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { cwd: ROOT, env: ENV, stdio: [input ? 'pipe' : 'ignore', 2, 2] });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`docker ${args.join(' ')} falló`))));
    if (input) child.stdin.end(input);
  });
}

async function removeTemporary() {
  // También sus imágenes («--rmi local» son solo las que se compilaron para la copia); lo compilado queda en caché.
  await docker(compose('down', '--remove-orphans', '--rmi', 'local'));
  for (const volume of VOLUMES) {
    // Solo los de la copia temporal, por su nombre exacto. Los del proyecto no se tocan.
    if (!volume.startsWith(`${PROJECT}_`)) throw new Error(`No se borra ${volume}`);
    await docker(['volume', 'rm', volume]).catch((error) => {
      if (!/no such volume/i.test(String(error.stderr))) throw error;
    });
  }
}

/** Una sola vez, aunque el corte con Ctrl + C y el final coincidan. */
let cleaning;
const finish = () => (cleaning ??= removeTemporary());

/** Sin esto, un corte dejaría la copia encendida: ocupa memoria y vuelve a arrancar con Docker. */
function cleanOnInterrupt() {
  let interrupted = false;
  process.on('SIGINT', () => {
    if (interrupted) {
      console.error(`Se quedó a medias. Para apagarla: docker compose -p ${PROJECT} down`);
      process.exit(130);
    }
    interrupted = true;
    console.error('Cortado: apagando y borrando la copia temporal…');
    finish().then(
      () => process.exit(130),
      (error) => {
        console.error(error.message);
        console.error(`Para apagarla: docker compose -p ${PROJECT} down`);
        process.exit(130);
      },
    );
  });
}

/** Al borrar la copia se pierden sus registros: se guardan antes, para saber qué falló. */
async function saveLogs() {
  try {
    const { stdout, stderr } = await docker(compose('logs', '--no-color', '--tail', '200'));
    await mkdir(OUT, { recursive: true });
    await writeFile(path.join(OUT, 'registros.log'), stdout + stderr);
    console.error('Registros en out/medicion/registros.log');
  } catch (error) {
    console.error(`No se pudieron guardar los registros: ${error.message}`);
  }
}

/** Antes de borrar o escribir nada: la copia solo puede usar sus tres volúmenes. */
async function temporaryConfig() {
  const config = JSON.parse((await docker(compose('config', '--format', 'json'))).stdout);
  const names = Object.values(config.volumes).map((v) => v.name);
  if (names.some((name) => !VOLUMES.includes(name))) {
    throw new Error(`Los volúmenes de la copia no son los esperados (${names.join(', ')}): no se hace nada.`);
  }
  return config;
}

async function startTemporary(config) {
  await removeTemporary();
  // Una por una: todas a la vez dejan sin memoria a una PC justa.
  for (const [name, service] of Object.entries(config.services)) {
    if (service.build) await dockerLive(compose('build', name));
  }
  await dockerLive(compose('up', '-d', '--wait', '--wait-timeout', '180'));
}

function sql(database, script) {
  const options = ['-v', 'ON_ERROR_STOP=1', '-q', '-A', '-t', '-F', ','];
  const [command, args] = DOCKER
    ? ['docker', compose('exec', '-T', '-u', 'postgres', 'postgres', 'psql', '-U', 'postgres', '-d', database, ...options)]
    : ['psql', [`${process.env['MEDICION_PSQL']}/${database}`, ...options]];
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { cwd: ROOT, env: ENV, maxBuffer: 64 * 1024 * 1024 }, (error, out, err) =>
      error ? reject(new Error(err || error.message)) : resolve(out.trim()),
    );
    child.stdin.end(script);
  });
}

const quoted = (ids) => ids.map((id) => `'${String(id).replace(/[^0-9a-f-]/g, '')}'`).join(',');
const setStatus = (businesses, status) =>
  sql(
    'sg_organizations',
    `SET session_replication_role = replica;
     UPDATE proveedores.expediente SET estado = '${status}' WHERE empresa_id IN (${quoted(businesses.map((b) => b.id))});`,
  );

// --- Peticiones. ---

const durations = {};
const record = (key, t0) => (durations[key] ??= []).push(performance.now() - t0);
const unexpected = {};
const note = (key) => (unexpected[key] = (unexpected[key] ?? 0) + 1);

async function call(service, url, { method = 'GET', body, image, cookie, expect = 200, time } = {}) {
  const t0 = performance.now();
  const res = await fetch(`${BASE}/api/${service}${url}`, {
    method,
    headers: {
      Origin: ORIGIN,
      ...(image ? { 'Content-Type': image.type } : body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(image ? { body: image.data } : body ? { body: JSON.stringify(body) } : {}),
  });
  const data = Buffer.from(await res.arrayBuffer());
  if (time) record(time, t0);
  if (res.status !== expect) {
    const key = `${method} ${service}${url.split('?')[0].replace(/[0-9a-f-]{36}/g, ':id')} → ${res.status}`;
    note(key);
    throw new Error(key);
  }
  const json = String(res.headers.get('content-type')).includes('json') && data.length;
  return { body: json ? JSON.parse(data.toString('utf8')) : data, headers: res.headers };
}

/** Para no pasar el límite por dirección de Nginx (30 consultas y 100 fotos por segundo): aquí todo sale de una. */
function pacer(perSecond) {
  let free = 0;
  return async (count = 1) => {
    const now = Date.now();
    const start = Math.max(now, free);
    free = start + (count * 1000) / perSecond;
    if (start > now) await new Promise((resolve) => setTimeout(resolve, start - now));
  };
}
const queries = pacer(22);
const pictures = pacer(85);

// --- Datos inventados. ---

const noise = (width, height) =>
  sharp({
    create: { width, height, channels: 3, background: '#0e5a6e', noise: { type: 'gaussian', mean: 120, sigma: 25 } },
  });

/** Las imágenes más pesadas de abrir que el servidor admite. */
async function heavyImages() {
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

/** Una cuenta inventada; devuelve su cookie de sesión. */
async function createAccount(fullName) {
  const id = (type) => legal.find((d) => d.type === type)?.id;
  const account = await call('identity', '/accounts', {
    method: 'POST',
    expect: 201,
    body: {
      fullName,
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
  return cookie;
}

let legal;
async function createBusiness(number) {
  const cookie = await createAccount('Persona de Medición');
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
  return { number, cookie, id: company.body.id, place: place.body.id, version: 0, photos: [] };
}

async function createSpace(business, category) {
  const space = await call('catalog', `/companies/${business.id}/resources`, {
    method: 'POST',
    expect: 201,
    cookie: business.cookie,
    body: {
      id: randomUUID(),
      kind: 'SPACE',
      categoryCode: category,
      establishmentId: business.place,
      name: 'Espacio de Medición',
      description: 'Datos inventados para medir el catálogo. Sala con luz natural, mesa y pantalla.',
      space: { capacity: 10 },
    },
  });
  return space.body.id;
}

/** Un negocio con nombre, logo y un espacio publicado de verdad: el molde de las demás ofertas. */
async function publishTemplate(business, photo) {
  const owner = { cookie: business.cookie };
  const company = `/companies/${business.id}`;
  await call('catalog', `${company}/profile`, {
    ...owner,
    method: 'PUT',
    body: { publicName: `Salas de Medición ${business.number}`, version: 0 },
  });
  const profile = await call('catalog', `${company}/profile`, owner);
  const logo = await call('catalog', `${company}/logo?version=${profile.body.version}`, {
    ...owner,
    method: 'PUT',
    image: photo,
  });
  business.version = logo.body.version;
  const resource = await createSpace(business, CATEGORIES[business.number % CATEGORIES.length]);
  await call('catalog', `${company}/resources/${resource}/photos/${randomUUID()}`, {
    ...owner,
    method: 'PUT',
    expect: 201,
    image: photo,
  });
  await call('reservations', `/resources/${resource}/schedule`, {
    ...owner,
    method: 'PUT',
    body: { ranges: [1, 2, 3, 4, 5].map((day) => ({ day, start: '08:00', durationMinutes: 600 })), version: 0 },
  });
  const offer = await call('catalog', `${company}/resources/${resource}/offer`, {
    ...owner,
    method: 'PUT',
    body: {
      title: `Espacio de Medición ${business.number}`,
      price: { amount: '12.50', currency: 'USD' },
      minimumHours: 1,
      cancellation: 'FLEXIBLE',
      version: 0,
    },
  });
  const published = await call('catalog', `${company}/resources/${resource}/offer/publish`, {
    ...owner,
    method: 'POST',
    body: { version: offer.body.version },
  });
  business.template = resource;
  business.offer = published.body.id;
}

// --- R4 6A: pagos, para que svc-finance trabaje y su memoria diga algo. ---

/** Personas que reservan; cada una puede guardar 10 veces por hora. */
const PAYERS = 10;
const BOOKINGS_EACH = 10;

/** El primer día de lunes a viernes a partir de dentro de 3, que es cuando los moldes atienden. */
function workday() {
  const date = new Date(Date.now() + 3 * 86_400_000);
  while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** Cada persona guarda, paga con rechazo y después aprueba tres veces a la vez: queda una reserva y un cobro. */
async function payments(businesses) {
  const date = workday();
  const hour = (h) => `${date}T${String(h).padStart(2, '0')}:00`;
  const payers = [];
  for (let i = 0; i < PAYERS; i += 1) payers.push(await createAccount('Cliente de Medición'));
  let confirmed = 0;
  await Promise.all(
    payers.map(async (cookie, person) => {
      for (let turn = 0; turn < BOOKINGS_EACH; turn += 1) {
        const business = businesses[person % businesses.length];
        const id = randomUUID();
        await call('reservations', '/bookings', {
          cookie,
          method: 'POST',
          expect: 201,
          body: {
            id,
            offerId: business.offer,
            from: hour(8 + turn),
            to: hour(9 + turn),
            quantity: 1,
            expectedTotal: '12.50',
          },
        });
        const pay = (simulate, expect) =>
          call('reservations', `/bookings/${id}/payment`, {
            cookie,
            method: 'POST',
            expect,
            time: 'pago',
            body: { attemptId: randomUUID(), acceptedRules: true, simulate },
          });
        await pay('REJECT', 402);
        const attemptId = randomUUID();
        const answers = await Promise.all(
          [1, 2, 3].map(() =>
            call('reservations', `/bookings/${id}/payment`, {
              cookie,
              method: 'POST',
              time: 'pago',
              body: { attemptId, acceptedRules: true, simulate: 'APPROVE' },
            }),
          ),
        );
        if (answers.every((a) => a.body?.status === 'CONFIRMED')) confirmed += 1;
      }
    }),
  );
  const rows = Number(
    await sql('sg_finance', "SELECT count(*) FROM pagos.pago WHERE estado = 'APPROVED';"),
  );
  if (confirmed !== PAYERS * BOOKINGS_EACH || rows !== PAYERS * BOOKINGS_EACH) {
    note(`pagos: ${confirmed} confirmadas y ${rows} cobros de ${PAYERS * BOOKINGS_EACH}`);
  }
  return { reservas: confirmed, cobros: rows };
}

// --- R4 9B: al suspender, se anulan las reservas y se devuelve todo (para la memoria de reservas, finanzas y Redis). ---

/**
 * Suspende los negocios que cobraron y espera las devoluciones: una por cada reserva anulada. Sin cuenta interna, el
 * estado y el aviso se escriben en la copia temporal como los deja organizaciones al suspender.
 */
async function refunds(businesses, expected) {
  const count = async () => Number(await sql('sg_finance', 'SELECT count(*) FROM pagos.devolucion;'));
  const before = await count();
  await setStatus(businesses, 'SUSPENDIDA');
  await sql(
    'sg_organizations',
    `INSERT INTO organizacion.evento_outbox (tipo, version, empresa_id, datos)
     SELECT 'company.suspended', 1, id, jsonb_build_object('companyId', id)
       FROM organizacion.empresa WHERE id IN (${quoted(businesses.map((b) => b.id))});`,
  );
  const start = Date.now();
  let done = 0;
  while (done < expected && Date.now() - start < 90_000) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    done = (await count()) - before;
  }
  if (done !== expected) note(`devoluciones: ${done} de ${expected}`);
  return { esperadas: expected, hechas: done, segundos: Math.round((Date.now() - start) / 1000) };
}

/**
 * Copia en la base cada molde hasta llegar a la cantidad de ofertas: registrarlas una por una tardaría horas. Cada copia
 * tiene su foto (un enlace al mismo archivo, para no llenar el disco). Cerca de 1 de cada 7 es de un negocio suspendido,
 * y además hay una tanda larga de ocultas seguidas.
 */
async function seed(businesses) {
  const rows = [];
  const hidden = businesses.filter((b) => b.hidden);
  const visible = businesses.filter((b) => !b.hidden);
  for (let i = 0; i < OFFERS; i += 1) {
    const inRun = i >= 20 && i < 20 + HIDDEN_RUN;
    const from = inRun || i % 7 === 0 ? hidden : visible;
    rows.push(`(${i}, '${from[randomInt(from.length)].template}'::uuid)`);
  }
  const output = await sql(
    'sg_catalog',
    `BEGIN;
     CREATE TEMP TABLE copia (n int, molde uuid, id uuid DEFAULT gen_random_uuid(), archivo uuid DEFAULT gen_random_uuid()) ON COMMIT DROP;
     INSERT INTO copia (n, molde) VALUES ${rows.join(',')};
     INSERT INTO catalogo.recurso
       SELECT (jsonb_populate_record(r, jsonb_build_object('id', c.id, 'nombre', 'Copia ' || c.n))).*
       FROM copia c JOIN catalogo.recurso r ON r.id = c.molde;
     INSERT INTO catalogo.espacio_detalle
       SELECT (jsonb_populate_record(e, jsonb_build_object('recurso_id', c.id))).*
       FROM copia c JOIN catalogo.espacio_detalle e ON e.recurso_id = c.molde;
     INSERT INTO catalogo.foto_recurso
       SELECT (jsonb_populate_record(f, jsonb_build_object('id', gen_random_uuid(), 'recurso_id', c.id, 'archivo_id', c.archivo))).*
       FROM copia c JOIN catalogo.foto_recurso f ON f.recurso_id = c.molde;
     INSERT INTO catalogo.oferta_recurso
       SELECT (jsonb_populate_record(o, jsonb_build_object('id', gen_random_uuid(), 'recurso_id', c.id,
         'titulo', 'Sala de medición ' || c.n, 'precio', 5 + (c.n % 40),
         'publicada_en', date_trunc('milliseconds', now() - make_interval(secs => c.n + 1))))).*
       FROM copia c JOIN catalogo.oferta_recurso o ON o.recurso_id = c.molde;
     -- R4: 1 de cada 3 con descuento de lunes a viernes, para que el total se calcule de verdad.
     UPDATE catalogo.oferta_recurso o SET descuento_porcentaje = 5 + c.n % 40, descuento_dias = '{1,2,3,4,5}',
       descuento_inicio = 600, descuento_duracion = 240
       FROM copia c WHERE o.recurso_id = c.id AND c.n % 3 = 0;
     SELECT 'copia', c.molde, c.id FROM copia c;
     SELECT f.archivo_id, c.archivo FROM copia c JOIN catalogo.foto_recurso f ON f.recurso_id = c.molde;
     COMMIT;
     ANALYZE;`,
  );
  const lines = output.split('\n').filter((line) => line.includes(','));
  const copies = lines.filter((line) => line.startsWith('copia,')).map((line) => line.split(',').slice(1));
  await seedSchedules(copies);
  await seedBookings(copies, receivers(businesses));
  return lines.filter((line) => !line.startsWith('copia,'));
}

/** R4: cada copia con el horario de su molde, y 1 de cada 6 bloqueada, para que la búsqueda tenga qué descartar. */
async function seedSchedules(copies) {
  await sql(
    'sg_reservations',
    `BEGIN;
     CREATE TEMP TABLE copia (n serial, molde uuid, id uuid) ON COMMIT DROP;
     INSERT INTO copia (molde, id) VALUES ${copies.map(([template, id]) => `(${quoted([template])}, ${quoted([id])})`).join(',')};
     INSERT INTO reservas.horario
       SELECT (jsonb_populate_record(h, jsonb_build_object('recurso_id', c.id))).*
       FROM copia c JOIN reservas.horario h ON h.recurso_id = c.molde;
     INSERT INTO reservas.horario_semanal
       SELECT c.id, s.dia, s.inicio, s.duracion FROM copia c JOIN reservas.horario_semanal s ON s.recurso_id = c.molde;
     INSERT INTO reservas.bloqueo (id, recurso_id, inicio, fin, tipo, creado_por)
       SELECT gen_random_uuid(), c.id, now(), now() + interval '60 days', 'OTHER', gen_random_uuid()
       FROM copia c WHERE c.n % 6 = 0;
     COMMIT;
     ANALYZE;`,
  );
}

/** Los negocios a la vista que no se suspenden al final: a su nombre quedan las reservas sembradas. */
const receivers = (businesses) => businesses.filter((b) => !b.hidden).slice(PAYERS);

/** Los primeros días de lunes a viernes a partir de dentro de 3. */
function weekdays(count) {
  const days = [];
  for (let ahead = 3; days.length < count; ahead += 1) {
    const day = new Date(Date.now() - 5 * 3600_000 + ahead * 86_400_000);
    if (day.getUTCDay() % 6 !== 0) days.push(day.toISOString().slice(0, 10));
  }
  return days;
}

/**
 * R4 fase 10: cada copia sin bloqueo, con una reserva confirmada de una hora en cada uno de los próximos días hábiles;
 * 1 de cada 4 cae a las 10:00, la hora que se busca, y las demás a las 14:00. Se anotan a nombre de los negocios que no
 * se suspenden al final: si no, la suspensión anularía decenas de miles sin cobro detrás.
 */
async function seedBookings(copies, owners) {
  const list = copies.map(([, id]) => `(${quoted([id])})`).join(',');
  const days = weekdays(BOOKED_DAYS).map((day) => `('${day}'::date)`).join(',');
  const companies = owners.map((b) => `'${b.id}'::uuid`).join(',');
  await sql(
    'sg_reservations',
    `BEGIN;
     CREATE TEMP TABLE copia (n serial, id uuid) ON COMMIT DROP;
     INSERT INTO copia (id) VALUES ${list};
     CREATE TEMP TABLE sembrada ON COMMIT DROP AS
       SELECT gen_random_uuid() AS reserva, c.id AS recurso, c.n,
              (d.dia + CASE WHEN c.n % 4 = 0 THEN time '10:00' ELSE time '14:00' END) AT TIME ZONE 'America/Guayaquil' AS inicio
         FROM copia c CROSS JOIN (VALUES ${days}) AS d(dia) WHERE c.n % 6 <> 0;
     INSERT INTO reservas.reserva (id, recurso_id, oferta_id, empresa_id, establecimiento_id, usuario_id, estado, titulo,
         inicio, fin, cantidad, precio_hora, total, desglose, moneda, cancelacion, tiempo_libre_minutos, pais, zona_horaria)
       SELECT reserva, recurso, gen_random_uuid(), (ARRAY[${companies}])[1 + n % ${owners.length}], gen_random_uuid(),
              gen_random_uuid(), 'CONFIRMED', 'Sala de medición', inicio, inicio + interval '1 hour', 1, 12.50, 12.50,
              '[{"hours": 1, "amount": "12.50", "discountPercent": 0}]', 'USD', 'FLEXIBLE', 0, 'EC', 'America/Guayaquil'
         FROM sembrada;
     INSERT INTO reservas.reserva_historial (reserva_id, estado) SELECT reserva, 'CONFIRMED' FROM sembrada;
     INSERT INTO reservas.asignacion_recurso (reserva_id, recurso_id, unidad_id, periodo)
       SELECT reserva, recurso, overlay(recurso::text placing '0001' from 33)::uuid, tstzrange(inicio, inicio + interval '1 hour')
         FROM sembrada;
     COMMIT;
     ANALYZE;`,
  );
}

/** Lo que mira quien administra un negocio con miles de reservas recibidas: cuántas son nuevas, la lista y una. */
async function received(owners) {
  let seenRows = 0;
  for (const business of owners) {
    const base = `/companies/${business.id}/received`;
    const read = (url) => call('reservations', url, { cookie: business.cookie, time: 'recibidas' });
    await queries();
    await read(`${base}/summary`);
    await queries();
    const first = (await read(base)).body;
    await queries();
    if (first.nextCursor) await read(`${base}?cursor=${first.nextCursor}`);
    await queries();
    if (first.items[0]) await read(`${base}/${first.items[0].id}`);
    else note('un negocio con reservas sembradas no recibió ninguna');
    seenRows += first.items.length;
  }
  return { negocios: owners.length, filasVistas: seenRows };
}

async function linkPhotos(pairs) {
  if (DOCKER) {
    const program = `
      const { link } = require('node:fs/promises');
      let input = '';
      process.stdin.on('data', (d) => (input += d)).on('end', async () => {
        for (const line of input.split('\\n').filter(Boolean)) {
          const [from, to] = line.split(',');
          for (const size of ['list', 'page']) await link('/data/photos/' + from + '-' + size + '.webp', '/data/photos/' + to + '-' + size + '.webp');
        }
      });`;
    return dockerLive(compose('exec', '-T', 'svc-catalog', 'node', '-e', program), pairs.join('\n'));
  }
  const dir = process.env['MEDICION_FOTOS'];
  for (const line of pairs) {
    const [from, to] = line.split(',');
    for (const size of ['list', 'page']) {
      await link(path.join(dir, `${from}-${size}.webp`), path.join(dir, `${to}-${size}.webp`));
    }
  }
}

// --- Carga. ---

async function picture(id, size) {
  const res = await fetch(`${BASE}/api/catalog/public/photos/${id}/${size}`);
  const data = await res.arrayBuffer();
  if (res.status !== 200) note(`GET foto pública → ${res.status}`);
  else if (data.byteLength !== Number(res.headers.get('content-length'))) note('una foto llegó incompleta');
}

const seen = { offers: new Set() };

/** Un día hábil entre 3 y 16 días adelante, de 10:00 a 12:00: dentro del horario de los moldes (lunes a viernes). */
const bookable = () => {
  const days = [];
  for (let ahead = 3; ahead <= 16; ahead += 1) {
    const day = new Date(Date.now() - 5 * 3600_000 + ahead * 86_400_000);
    if (day.getUTCDay() % 6 !== 0) days.push(day.toISOString().slice(0, 10));
  }
  return days;
};

/** Buscar con fecha y abrir la cuadrícula de lo que salió (R4, SC-003). */
async function searchDated() {
  const day = bookable()[randomInt(bookable().length)];
  const type = TYPES[randomInt(TYPES.length)];
  const period = { from: `${day}T10:00`, to: `${day}T12:00` };
  await queries();
  const query = new URLSearchParams({ ...period, ...(type ? { type } : {}) });
  const { body } = await call('catalog', `/public/offers?${query}`, { time: 'busqueda' });
  if (!body.items.length) {
    if (!body.next) note('la búsqueda con fecha no encontró nada');
    return;
  }
  const card = body.items[randomInt(body.items.length)];
  if (!card.total) note('una tarjeta con fecha salió sin total');
  await queries();
  await call('catalog', `/public/offers/${card.id}/availability?date=${day}`, { time: 'cuadricula' });
}

/** Lo que hace una persona sin cuenta: mira la lista, a veces «Ver más», y abre una oferta. Se mide con sus fotos. */
async function visit(hiddenNames) {
  const type = TYPES[randomInt(TYPES.length)];
  let cursor = null;
  let cards = [];
  const parts = 1 + randomInt(4);
  for (let i = 0; i < parts; i += 1) {
    await queries();
    const query = new URLSearchParams({ ...(type ? { type } : {}), ...(cursor ? { cursor } : {}) });
    const t0 = performance.now();
    const list = await call('catalog', `/public/offers?${query}`, { time: 'listaDatos' });
    const { items, next } = list.body;
    for (const card of items) {
      seen.offers.add(card.id);
      if (hiddenNames.has(card.businessName)) note('apareció una oferta de un negocio suspendido');
    }
    const images = [
      ...items.flatMap((c) => (c.photo ? [c.photo.id] : [])),
      ...new Set(items.flatMap((c) => (c.logoId ? [c.logoId] : []))),
    ];
    const waiting = performance.now();
    await pictures(images.length);
    const waited = performance.now() - waiting;
    await Promise.all(images.map((id) => picture(id, 'list')));
    // Lo que se esperó por el límite de Nginx no es tiempo del servidor.
    record('catalogo', t0 + waited);
    if (items.length) cards = items;
    cursor = next;
    if (!cursor) break;
  }
  if (!cards.length) return;
  const card = cards[randomInt(cards.length)];
  await queries();
  await pictures(2);
  const t0 = performance.now();
  const offer = await call('catalog', `/public/offers/${card.id}`, { time: 'ofertaDatos' });
  if (offer.body.weeklyHours === null) note('una oferta salió sin horario');
  if (offer.body.photos[0]) await picture(offer.body.photos[0].id, 'page');
  record('oferta', t0);
}

/** Sube una foto y quita la más antigua, para no pasar de 3; una de cada tres veces, el logo. */
async function upload(business, image, turn) {
  const company = `/companies/${business.id}`;
  const owner = { cookie: business.cookie };
  if (turn % 3 === 2) {
    const logo = await call('catalog', `${company}/logo?version=${business.version}`, {
      ...owner,
      method: 'PUT',
      image,
      time: 'subida',
    });
    business.version = logo.body.version;
    return;
  }
  const base = `${company}/resources/${business.draft}/photos`;
  const id = randomUUID();
  await call('catalog', `${base}/${id}`, { ...owner, method: 'PUT', expect: 201, image, time: 'subida' });
  business.photos.push(id);
  if (business.photos.length > 3) {
    await call('catalog', `${base}/${business.photos.shift()}`, { ...owner, method: 'DELETE', expect: 204 });
  }
}

async function load(businesses, uploaders, heavy) {
  const hiddenNames = new Set(businesses.filter((b) => b.hidden).map((b) => `Salas de Medición ${b.number}`));
  const until = Date.now() + SECONDS * 1000;
  let uploads = 0;
  const uploading = uploaders.map(async (business, lane) => {
    for (let turn = 0; Date.now() < until; turn += 1) {
      await upload(business, heavy[(turn + lane) % heavy.length], turn).then(
        () => (uploads += 1),
        () => undefined,
      );
    }
  });
  const viewing = Array.from({ length: VIEWERS }, async () => {
    while (Date.now() < until) {
      await visit(hiddenNames).catch((error) => note(`una visita falló: ${error.message}`));
      await searchDated().catch((error) => note(`una búsqueda con fecha falló: ${error.message}`));
    }
  });
  await Promise.all([...uploading, ...viewing]);
  return uploads;
}

/** Toda la lista, parte por parte: ninguna oferta que deba verse falta ni se repite, también tras la tanda oculta. */
async function walk(expected) {
  const reached = new Set();
  let cursor = null;
  let parts = 0;
  let empty = 0;
  do {
    await queries();
    const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
    const list = await call('catalog', `/public/offers${query}`, { time: 'recorrido' });
    for (const card of list.body.items) {
      if (reached.has(card.id)) note('una oferta salió dos veces');
      reached.add(card.id);
    }
    if (!list.body.items.length && list.body.next) empty += 1;
    cursor = list.body.next;
    parts += 1;
  } while (cursor && parts < expected);
  if (reached.size !== expected) note(`el recorrido llegó a ${reached.size} ofertas de ${expected}`);
  return { ofertas: reached.size, partes: parts, partesVaciasConVerMas: empty };
}

// --- Resultados. ---

const MiB = (bytes) => Math.round((Number(bytes) / 1024 / 1024) * 10) / 10;

async function inspect(service) {
  const format = '{{.HostConfig.Memory}} {{.State.StartedAt}} {{.RestartCount}} {{.State.OOMKilled}}';
  const [bytes, startedAt, restarts, oom] = (
    await docker(['inspect', '--format', format, `${PROJECT}-${service}-1`])
  ).stdout
    .trim()
    .split(' ');
  return { bytes, startedAt, restarts, oom: oom === 'true' };
}

async function memory(service, before) {
  const exec = async (...cmd) => (await docker(['exec', `${PROJECT}-${service}-1`, ...cmd])).stdout;
  const after = await inspect(service);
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
  };
}

const summary = (values = []) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => Math.round(sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0);
  return { veces: sorted.length, p50: at(50), p95: at(95), max: at(100) };
};

async function measure() {
  for (const service of ['identity', 'organizations', 'catalog', 'reservations']) await call(service, '/health');
  legal = (await call('identity', '/legal-documents')).body;
  console.error('Generando las imágenes…');
  const heavy = await heavyImages();
  const small = { type: 'image/jpeg', data: await noise(1600, 1200).jpeg({ quality: 80 }).toBuffer() };
  console.error('Creando los negocios inventados…');
  const businesses = [];
  for (let i = 0; i < VISIBLE + HIDDEN; i += 1) {
    businesses.push({ ...(await createBusiness(i)), hidden: i >= VISIBLE });
  }
  // Aparte, los que suben: sin ofertas, para que cambiar su logo no rompa las fotos que se están mirando.
  const uploaders = [];
  for (let i = 0; i < LANES; i += 1) uploaders.push(await createBusiness(VISIBLE + HIDDEN + i));
  await setStatus([...businesses, ...uploaders], 'VERIFICADA');
  for (const business of businesses) await publishTemplate(business, small);
  for (const business of uploaders) business.draft = await createSpace(business, 'ROOM');

  console.error(`Sembrando ${OFFERS} ofertas…`);
  await linkPhotos(await seed(businesses));
  const total = Number(
    await sql('sg_catalog', "SELECT count(*) FROM catalogo.oferta_recurso WHERE estado = 'PUBLISHED';"),
  );
  await setStatus(businesses.filter((b) => b.hidden), 'SUSPENDIDA');
  const visible = Number(
    await sql(
      'sg_catalog',
      `SELECT count(*) FROM catalogo.oferta_recurso o JOIN catalogo.recurso r ON r.id = o.recurso_id
       WHERE o.estado = 'PUBLISHED' AND r.empresa_id IN (${quoted(businesses.filter((b) => !b.hidden).map((b) => b.id))});`,
    ),
  );

  console.error(`Viendo y subiendo a la vez durante ${SECONDS} s…`);
  const before = {};
  if (DOCKER) for (const service of [...SERVICES, 'postgres', 'gateway']) before[service] = await inspect(service);
  const uploads = await load(businesses, uploaders, heavy);

  console.error('Recorriendo toda la lista…');
  const whole = await walk(visible);

  console.error('Abriendo las reservas recibidas…');
  const inbox = await received(receivers(businesses));
  const booked = Number(await sql('sg_reservations', "SELECT count(*) FROM reservas.reserva WHERE estado = 'CONFIRMED';"));

  console.error('Reservando y pagando…');
  const payable = businesses.filter((b) => !b.hidden);
  const paid = await payments(payable);
  console.error('Suspendiendo y devolviendo…');
  const returned = await refunds(payable.slice(0, PAYERS), paid.cobros);

  const times = Object.fromEntries(
    ['catalogo', 'oferta', 'listaDatos', 'ofertaDatos', 'busqueda', 'cuadricula', 'recorrido', 'subida', 'pago', 'recibidas'].map((key) => [key, summary(durations[key])]),
  );
  const slow = ['catalogo', 'oferta', 'busqueda', 'cuadricula', 'recorrido', 'pago', 'recibidas'].filter((key) => times[key].veces === 0 || times[key].p95 >= 2000);
  const used = {};
  if (DOCKER) {
    for (const service of [...SERVICES, 'postgres', 'gateway']) {
      used[service] = await memory(service, before[service]);
      if (!SERVICES.includes(service)) delete used[service].resultado;
    }
  }
  const failed = [
    ...(Object.keys(unexpected).length ? ['respuestas inesperadas'] : []),
    ...slow.map((key) => `tiempo de ${key}`),
    ...(returned.hechas === returned.esperadas ? [] : ['devoluciones']),
    ...SERVICES.filter((s) => used[s]?.resultado === 'NO cumple').map((s) => `memoria de ${s}`),
  ];
  return {
    fecha: new Date().toISOString(),
    entorno: `${BASE} (copia temporal)`,
    datos: { ofertasPublicadas: total, aLaVista: visible, negociosALaVista: VISIBLE, negociosSuspendidos: HIDDEN, reservasSembradas: booked },
    recibidas: inbox,
    carga: { segundos: SECONDS, visitantes: VIEWERS, subidas: uploads, subidasALaVez: LANES },
    ofertasDistintasVistasEnLaCarga: seen.offers.size,
    listaCompleta: whole,
    pagos: paid,
    devoluciones: returned,
    respuestasInesperadas: unexpected,
    tiempoMs: times,
    ...(DOCKER ? { memoria: used } : {}),
    resultado: failed.length ? `NO CUMPLE (${failed.join(', ')})` : 'CUMPLE',
  };
}

async function main() {
  const config = DOCKER ? await temporaryConfig() : null;
  try {
    if (config) {
      cleanOnInterrupt();
      console.error('Levantando una copia temporal (la primera vez compila las imágenes)…');
      await startTemporary(config);
    }
    const result = await measure();
    const text = JSON.stringify(result, null, 2);
    console.log(text);
    await mkdir(OUT, { recursive: true });
    await writeFile(path.join(OUT, 'resultado.json'), `${text}\n`);
    if (result.resultado !== 'CUMPLE') {
      process.exitCode = 1;
      if (config) await saveLogs();
    }
  } catch (error) {
    // Con Ctrl + C ya se está borrando.
    if (config && !cleaning) await saveLogs();
    throw error;
  } finally {
    if (config && flag('conservar') && !cleaning) console.error(`La copia sigue encendida en ${BASE}.`);
    else if (config) await finish();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
