// R4 T564: quita de la vista lo que deja el recorrido completo (tests/e2e/specs/r3-journey.spec.ts): suelta sus
// horarios, vacía su horario semanal, pausa sus ofertas y suspende sus negocios. Trabaja directo en la base local, sin
// navegador: sirve también cuando la prueba se corta a la mitad. No borra negocios, recursos ni reservas.
//
//   node scripts/clean-journey.mjs            todo lo que hayan dejado recorridos anteriores
//   node scripts/clean-journey.mjs 1a2b3c4d   solo el recorrido con esa marca
//
// Solo toca lo inventado por el recorrido, que se reconoce por su nombre exacto con una marca de 8 letras y números.
// Usa el psql del contenedor de postgres; con E2E_PSQL (dirección de la base de organizaciones), el psql de la PC.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tag = process.argv[2];
if (tag !== undefined && !/^[0-9a-f]{8}$/.test(tag)) {
  console.error('La marca son 8 letras o números, como en «Sala del recorrido 1a2b3c4d».');
  process.exit(2);
}
const mark = tag ?? '[0-9a-f]{8}';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function psql(database, sql) {
  const flags = ['-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', '-c', sql];
  const direct = process.env.E2E_PSQL;
  if (direct) {
    const url = new URL(direct);
    if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Solo contra la base de esta PC');
    url.pathname = `/${database}`;
    return execFileSync('psql', [url.toString(), ...flags], { encoding: 'utf8' }).trim();
  }
  return execFileSync(
    'docker',
    ['compose', 'exec', '-T', '-u', 'postgres', 'postgres', 'psql', '-U', 'postgres', '-d', database, ...flags],
    { encoding: 'utf8', cwd: fileURLToPath(new URL('..', import.meta.url)) },
  ).trim();
}

/** Las filas de una consulta, solo ids: nada de lo leído vuelve a entrar en una orden sin revisar. */
const ids = (database, sql) =>
  psql(database, sql)
    .split(/\s+/)
    .filter((value) => UUID.test(value));
const list = (values) => values.map((value) => `'${value}'`).join(',');

const resources = ids(
  'sg_catalog',
  `SELECT r.id FROM catalogo.recurso r LEFT JOIN catalogo.oferta_recurso o ON o.recurso_id = r.id
   WHERE r.nombre ~ '^Sala interna ${mark}$' OR o.titulo ~ '^Sala del recorrido ${mark}$'`,
);
const companies = [
  ...new Set(
    ids(
      'sg_catalog',
      `SELECT empresa_id FROM catalogo.perfil_publico WHERE nombre_publico ~ '^Salas de Prueba ${mark}$'
       ${resources.length ? `UNION SELECT empresa_id FROM catalogo.recurso WHERE id IN (${list(resources)})` : ''}`,
    ),
  ),
];

let released = 0;
let paused = 0;
if (resources.length) {
  // Primero la oferta: así nadie alcanza a reservarla mientras se limpia.
  paused = Number(
    psql(
      'sg_catalog',
      `WITH p AS (UPDATE catalogo.oferta_recurso SET estado = 'PAUSED'
       WHERE recurso_id IN (${list(resources)}) AND estado = 'PUBLISHED' RETURNING id) SELECT count(*) FROM p`,
    ),
  );
  released = Number(
    psql(
      'sg_reservations',
      `WITH s AS (
         UPDATE reservas.reserva SET estado = CASE estado WHEN 'CONFIRMED' THEN 'ANNULLED' ELSE 'EXPIRED' END,
           pago_desde = NULL
         WHERE recurso_id IN (${list(resources)}) AND estado IN ('HELD', 'CONFIRMED') RETURNING id, estado),
       h AS (INSERT INTO reservas.reserva_historial (reserva_id, estado) SELECT id, estado FROM s RETURNING id)
       SELECT count(*) FROM h`,
    ),
  );
  psql('sg_reservations', `DELETE FROM reservas.horario_semanal WHERE recurso_id IN (${list(resources)})`);
}
if (companies.length) {
  // Sin los disparadores de la revisión, y solo de esos negocios inventados.
  psql(
    'sg_organizations',
    `SET session_replication_role = replica;
     UPDATE proveedores.expediente SET estado = 'SUSPENDIDA'
     WHERE empresa_id IN (${list(companies)}) AND estado = 'VERIFICADA'`,
  );
}
console.log(
  `Recorridos de prueba: ${resources.length} recursos, ${paused} ofertas pausadas, ${released} horarios soltados.`,
);
