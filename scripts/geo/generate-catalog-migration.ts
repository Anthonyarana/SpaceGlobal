// R2 T127: genera la migración de datos del catálogo de svc-organizations desde packages/geo/data/ec.json
// (research.md §2). La migración se genera una vez y no se edita a mano: si el catálogo cambia, va en otra migración.
//
//   pnpm geo:migration           escribe 20261225100300_catalogo_ecuador_inec_2026/migration.sql
//   pnpm geo:migration --check   falla si la migración guardada no coincide con el paquete
//
// Sin fecha de ejecución: con el mismo ec.json da siempre el mismo SQL. Se ejecuta con Node 24 (TypeScript sin
// compilar, solo sintaxis que se puede borrar).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface City {
  code: string;
  officialName: string;
  name: string;
  seatOfficialName: string;
  seatName: string;
}
interface Division {
  code: string;
  officialName: string;
  name: string;
  proposedTimeZone: string;
  cities: City[];
}
interface Country {
  code: string;
  enabled: boolean;
  nameKey: string;
  divisionKey: string;
  taxIdKey: string;
  timeZones: string[];
  source: { institution: string; title: string; cutoffDate: string; url: string; fileSha256: string };
  divisions: Division[];
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const catalogFile = path.join(repoRoot, 'packages', 'geo', 'data', 'ec.json');
const migrationFile = path.join(
  repoRoot,
  'apps',
  'svc-organizations',
  'prisma',
  'migrations',
  '20261225100300_catalogo_ecuador_inec_2026',
  'migration.sql',
);

/** Literal SQL: comillas simples duplicadas. */
const q = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** Identificador estable de la versión del catálogo: los primeros 128 bits de la huella del archivo oficial. */
function versionId(sha256: string): string {
  const h = sha256.slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function generate(country: Country): string {
  const id = versionId(country.source.fileSha256);
  const cities = country.divisions.flatMap((d) => d.cities.map((c) => ({ ...c, division: d.code })));
  const lines: string[] = [
    `-- R2 T127: catálogo de ${country.code} generado por scripts/geo/generate-catalog-migration.ts desde`,
    '-- packages/geo/data/ec.json. No se edita a mano: un catálogo nuevo va en otra migración (research.md §2).',
    `-- Fuente: ${country.source.institution}.`,
    `-- ${country.source.title}.`,
    `-- Archivo: ${country.source.url}`,
    `-- SHA-256: ${country.source.fileSha256}. Fecha de corte: ${country.source.cutoffDate}.`,
    `-- ${country.divisions.length} divisiones y ${cities.length} ciudades, cada una con su cabecera cantonal. El código 90 no se carga.`,
    '',
    'INSERT INTO "organizacion"."pais" ("codigo", "clave_nombre", "clave_division", "clave_identificacion", "habilitado") VALUES',
    `  (${q(country.code)}, ${q(country.nameKey)}, ${q(country.divisionKey)}, ${q(country.taxIdKey)}, ${country.enabled});`,
    '',
    'INSERT INTO "organizacion"."pais_zona_horaria" ("pais_codigo", "zona") VALUES',
    `${country.timeZones.map((z) => `  (${q(country.code)}, ${q(z)})`).join(',\n')};`,
    '',
    'INSERT INTO "organizacion"."catalogo_version" ("id", "pais_codigo", "fuente", "titulo", "fecha_corte", "url", "archivo_sha256") VALUES',
    `  (${q(id)}, ${q(country.code)}, ${q(country.source.institution)}, ${q(country.source.title)}, DATE ${q(country.source.cutoffDate)}, ${q(country.source.url)}, ${q(country.source.fileSha256)});`,
    '',
    'INSERT INTO "organizacion"."division" ("pais_codigo", "codigo", "nombre_oficial", "nombre", "zona_horaria_propuesta", "catalogo_version_id") VALUES',
    `${country.divisions
      .map((d) => `  (${q(country.code)}, ${q(d.code)}, ${q(d.officialName)}, ${q(d.name)}, ${q(d.proposedTimeZone)}, ${q(id)})`)
      .join(',\n')};`,
    '',
    'INSERT INTO "organizacion"."ciudad" ("pais_codigo", "codigo", "division_codigo", "nombre_oficial", "nombre", "cabecera_nombre_oficial", "cabecera_nombre", "catalogo_version_id") VALUES',
    `${cities
      .map(
        (c) =>
          `  (${q(country.code)}, ${q(c.code)}, ${q(c.division)}, ${q(c.officialName)}, ${q(c.name)}, ${q(c.seatOfficialName)}, ${q(c.seatName)}, ${q(id)})`,
      )
      .join(',\n')};`,
    '',
  ];
  return lines.join('\n');
}

const country = JSON.parse(readFileSync(catalogFile, 'utf8')) as Country;
const sql = generate(country);

if (process.argv.includes('--check')) {
  const saved = readFileSync(migrationFile, 'utf8');
  if (saved !== sql) {
    console.error('geo:migration: la migración guardada no coincide con packages/geo/data/ec.json');
    process.exit(1);
  }
  console.log('geo:migration: la migración del catálogo coincide con packages/geo/data/ec.json');
} else {
  writeFileSync(migrationFile, sql, 'utf8');
  console.log(`geo:migration: ${path.relative(repoRoot, migrationFile)} generada`);
}
