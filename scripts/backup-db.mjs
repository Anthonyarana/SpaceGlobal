// R4 T505: copia de la base local y comprobación de que se puede restaurar (docs/database/copia-de-la-base.md).
//   pnpm db:backup
// Guarda la copia en out/respaldo/ (fuera de Git) y la restaura en un PostgreSQL temporal con volumen propio. De la base
// real solo lee. Nunca toca los volúmenes pgdata, documentos ni fotos, y no muestra claves ni datos.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** El único error que trae siempre una copia completa: el superusuario ya existe en el PostgreSQL nuevo. */
const EXPECTED = /ERROR: {2}role "postgres" already exists/;
const DATABASES = 'SELECT datname FROM pg_database WHERE NOT datistemplate ORDER BY datname';
/** Una consulta de conteo por cada tabla; `\gexec` las ejecuta. */
const COUNTS = `SELECT format('SELECT %L, count(*) FROM %I.%I', schemaname || '.' || tablename, schemaname, tablename)
  FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY schemaname, tablename
\\gexec
`;

/** Ejecuta `docker`. La salida puede ir a un archivo y la entrada venir de uno: la copia nunca pasa por memoria. */
function docker(args, { input, from, to, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: [from ?? 'pipe', to ?? 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout?.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.stdin?.end(input ?? '');
    child.on('error', () => reject(new Error('No se pudo ejecutar «docker». ¿Está abierto Docker Desktop?')));
    child.on('close', (code) => resolve({ code, out, err }));
  });
}

/** Como `docker`, pero falla si el comando falla. De los errores solo se muestra la primera línea, sin claves. */
async function must(what, args, options) {
  const result = await docker(args, options);
  if (result.code !== 0) throw new Error(`${what}: ${clean(result.err).split('\n')[0] || `código ${result.code}`}`);
  return result.out;
}

const clean = (text) => text.replace(/SCRAM-SHA-256\$\S+/g, '[oculto]').trim();

/** `{ base: { "esquema.tabla": filas } }`, preguntando con el `psql` de ese contenedor. */
async function count(psql) {
  const query = async (database, sql) =>
    (await must(`No se pudo leer ${database}`, [...psql, '-X', '-q', '-A', '-t', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-d', database], { input: sql }))
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  const result = {};
  for (const database of await query('postgres', DATABASES)) {
    result[database] = Object.fromEntries((await query(database, COUNTS)).map((line) => line.split('\t')));
  }
  return result;
}

/** Las tablas cuyo número de filas no coincide, o que solo están en un lado. */
function differences(before, after) {
  const found = [];
  for (const database of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[database];
    const b = after[database];
    if (!a || !b) {
      found.push(`${database}: la base solo está en un lado`);
      continue;
    }
    for (const table of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[table] !== b[table]) found.push(`${database} ${table}: ${a[table] ?? 'no está'} -> ${b[table] ?? 'no está'}`);
    }
  }
  return found;
}

/** La imagen y la carpeta de datos, tal como las define compose.yaml. */
async function postgresService() {
  const config = JSON.parse(await must('No se pudo leer compose.yaml', ['compose', 'config', '--format', 'json']));
  const service = config.services?.postgres;
  const data = service?.volumes?.find((v) => v.source === 'pgdata')?.target;
  if (!service?.image || !data) throw new Error('compose.yaml no define la imagen o los datos de postgres.');
  return { image: service.image, data };
}

async function dump(file) {
  const fd = openSync(file, 'wx', 0o600);
  try {
    const args = ['compose', 'exec', '-T', '-u', 'postgres', 'postgres', 'pg_dumpall'];
    await must('No se pudo copiar la base', args, { to: fd });
  } catch (error) {
    closeSync(fd);
    rmSync(file, { force: true });
    throw error;
  }
  closeSync(fd);
}

/** Restaura la copia en un PostgreSQL nuevo, sin red y con su propio volumen, y devuelve cuántas filas tiene. */
async function restore(file, cleanup) {
  const { image, data } = await postgresService();
  const name = `spaceglobal-prueba-copia-${randomBytes(4).toString('hex')}`;
  cleanup.name = name;
  await must('No se pudo crear el volumen temporal', ['volume', 'create', name]);
  // La clave es al azar, viaja por el entorno (no como argumento) y muere con el contenedor.
  await must(
    'No se pudo arrancar el PostgreSQL temporal',
    ['run', '-d', '--name', name, '--network', 'none', '-e', 'POSTGRES_PASSWORD', '-v', `${name}:${data}`, image],
    { env: { POSTGRES_PASSWORD: randomBytes(24).toString('base64url') } },
  );
  // Por TCP solo responde el servidor definitivo, no el que la imagen usa para prepararse.
  const ready = ['exec', name, 'pg_isready', '-q', '-h', '127.0.0.1', '-U', 'postgres'];
  for (let attempt = 0; (await docker(ready)).code !== 0; attempt += 1) {
    if (attempt === 60) throw new Error('El PostgreSQL temporal no arrancó a tiempo.');
    await new Promise((done) => setTimeout(done, 1000));
  }
  const psql = ['exec', '-i', '-u', 'postgres', name, 'psql', '-U', 'postgres'];
  const fd = openSync(file, 'r');
  const restored = await docker([...psql, '-X', '-q', '-v', 'VERBOSITY=terse', '-d', 'postgres'], { from: fd });
  closeSync(fd);
  const errors = clean(restored.err)
    .split('\n')
    .filter((line) => /ERROR:|FATAL:/.test(line) && !EXPECTED.test(line));
  if (restored.code !== 0 || errors.length > 0) {
    throw new Error(`La copia no se restauró entera:\n  ${errors.slice(0, 10).join('\n  ') || `código ${restored.code}`}`);
  }
  return count(psql);
}

/** Borra solo lo que creó esta ejecución, por su nombre exacto. */
async function remove({ name }) {
  if (!name) return;
  await docker(['rm', '-f', name]);
  const gone = await docker(['volume', 'rm', name]);
  if (gone.code !== 0) console.error(`Aviso: quedó el volumen temporal ${name}. Puedes borrarlo: docker volume rm ${name}`);
}

async function main() {
  const temporary = {};
  process.once('SIGINT', () => void remove(temporary).finally(() => process.exit(130)));
  try {
    await must('No se pudo encender la base', ['compose', 'up', '-d', '--wait', 'postgres']);
    const live = ['compose', 'exec', '-T', '-u', 'postgres', 'postgres', 'psql'];
    const folder = join(ROOT, 'out', 'respaldo');
    mkdirSync(folder, { recursive: true });
    // Fecha y hora de este equipo: 20261228-214400.
    const stamp = new Date().toLocaleString('sv-SE').replace(/[-:]/g, '').replace(' ', '-');
    // Hasta comprobarla lleva otro nombre: una copia a medias no debe parecer buena.
    const ready = join(folder, `sg-${stamp}.sql`);
    const file = `${ready}.sin-comprobar`;

    console.log('1/3  Copiando la base…');
    const before = await count(live);
    await dump(file);
    const changed = differences(before, await count(live));
    if (changed.length > 0) {
      rmSync(file, { force: true });
      throw new Error(`La base cambió mientras se copiaba. Cierra la web y repite:\n  ${changed.join('\n  ')}`);
    }

    console.log('2/3  Restaurando en un PostgreSQL temporal…');
    const after = await restore(file, temporary);

    console.log('3/3  Comparando…');
    const wrong = differences(before, after);
    if (wrong.length > 0) throw new Error(`Lo restaurado no es igual a tu base:\n  ${wrong.join('\n  ')}`);
    for (const [database, tables] of Object.entries(before)) {
      const rows = Object.values(tables).reduce((total, value) => total + Number(value), 0);
      console.log(`  ${database}: ${Object.keys(tables).length} tablas, ${rows} filas`);
    }
    renameSync(file, ready);
    const size = (statSync(ready).size / 1024 / 1024).toFixed(1);
    console.log(`\nCopia comprobada: ${relative(ROOT, ready)} (${size} MB). Tiene datos y huellas de claves: no la compartas.`);
  } catch (error) {
    console.error(`\nFALLÓ: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await remove(temporary);
  }
}

await main();
