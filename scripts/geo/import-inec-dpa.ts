// T114: genera packages/geo/data/ec.json desde el archivo oficial del INEC (research.md §2 y §3).
//
//   pnpm geo:import --file <ruta>/cdpa2026.xlsx
//
// 1. Comprueba la huella SHA-256 del archivo ANTES de leerlo. Si no coincide con la de research.md §2, se detiene:
//    el INEC pudo publicar otro archivo con el mismo nombre, y hay que revisarlo y actualizar research.md primero.
// 2. Lee por nombre las hojas PROVINCIAS, CANTONES y PARROQUIAS del mismo contenido verificado, con read-excel-file
//    (no el paquete xlsx de npm: research.md §2, "Lectura del archivo"). De PARROQUIAS solo toma la cabecera
//    cantonal de cada cantón.
// 3. Deja fuera el código 90 ("Zona en estudio") y sus cantones: no es una provincia.
// 4. Escribe el catálogo sin fecha de ejecución, para que volver a generarlo con el mismo archivo dé lo mismo.
// Se ejecuta con Node 24, que entiende TypeScript sin compilar (solo sintaxis que se puede borrar).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSheet } from 'read-excel-file/node';
import { toDisplayName } from '../../packages/geo/src/display-name.ts';

/** research.md §2: archivo leído el 2026-12-24. */
const EXPECTED_SHA256 = '0d0ae33a0a0023ed44abcaa6b38a1c173fbda423e368a8f12bedda59d65d8f3a';
const SOURCE = {
  institution:
    'Instituto Nacional de Estadística y Censos (INEC), Dirección de Cartografía Estadística y Operaciones de Campo',
  title:
    'Clasificador Geográfico Estadístico 2026, Códigos DPA 2026 (división político administrativa actualizada al 31 de diciembre de 2025)',
  cutoffDate: '2025-12-31',
  url: 'https://aplicaciones2.ecuadorencifras.gob.ec/SIN/descargas/cdpa2026.xlsx',
  fileSha256: EXPECTED_SHA256,
};
/** research.md §3: zonas IANA de Ecuador; Galápagos (20) propone la suya. */
const TIME_ZONES = ['America/Guayaquil', 'Pacific/Galapagos'];
const GALAPAGOS = '20';
const EXCLUDED_PROVINCE = '90';

type Cell = string | number | boolean | Date | null;
type Row = Cell[];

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

function fail(message: string): never {
  console.error(`geo:import: ${message}`);
  process.exit(1);
}

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return '';
  return String(cell).trim();
}

/** Código numérico con su ancho fijo: el archivo trae algunos como número (p. ej. 90) y otros como texto. */
function code(cell: Cell | undefined, digits: number): string {
  const value = cellText(cell);
  return /^\d+$/.test(value) ? value.padStart(digits, '0') : value;
}

/** Busca la fila de encabezados y devuelve la posición de cada columna pedida. */
function columns(rows: Row[], sheet: string, names: string[]): { header: number; at: Record<string, number> } {
  const header = rows.findIndex((row) => row.some((cell) => cellText(cell) === names[0]));
  if (header < 0) fail(`la hoja ${sheet} no tiene la columna ${names[0]}`);
  const at: Record<string, number> = {};
  for (const name of names) {
    const index = (rows[header] ?? []).findIndex((cell) => cellText(cell) === name);
    if (index < 0) fail(`la hoja ${sheet} no tiene la columna ${name}`);
    at[name] = index;
  }
  return { header, at };
}

const file = argument('file') ?? fail('falta --file <ruta>/cdpa2026.xlsx');
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = argument('out') ?? path.join(repoRoot, 'packages', 'geo', 'data', 'ec.json');

// 1. Huella antes de leer.
const bytes = readFileSync(file);
const sha256 = createHash('sha256').update(bytes).digest('hex');
if (sha256 !== EXPECTED_SHA256) {
  fail(
    `la huella SHA-256 de ${file} no coincide con la de research.md §2.\n` +
      `  esperada: ${EXPECTED_SHA256}\n  obtenida: ${sha256}\n` +
      'No se leyó el archivo. Si el INEC publicó una versión nueva, revísala y actualiza research.md y este script.',
  );
}

// 2. Provincias.
const provinceRows = (await readSheet(bytes, 'PROVINCIAS')) as Row[];
const p = columns(provinceRows, 'PROVINCIAS', ['DPA_PROVIN', 'DPA_DESPRO']);
const divisions = new Map<string, Division>();
let excludedProvinces = 0;
for (const row of provinceRows.slice(p.header + 1)) {
  const provinceCode = code(row[p.at['DPA_PROVIN'] as number], 2);
  const officialName = cellText(row[p.at['DPA_DESPRO'] as number]);
  if (provinceCode === '' && officialName === '') continue; // fila vacía
  if (!/^\d{2}$/.test(provinceCode)) fail(`PROVINCIAS: código de provincia inesperado "${provinceCode}"`);
  if (officialName === '') fail(`PROVINCIAS: la provincia ${provinceCode} no tiene nombre`);
  if (provinceCode === EXCLUDED_PROVINCE) {
    excludedProvinces += 1;
    continue;
  }
  if (divisions.has(provinceCode)) fail(`PROVINCIAS: código repetido ${provinceCode}`);
  divisions.set(provinceCode, {
    code: provinceCode,
    officialName,
    name: toDisplayName(officialName),
    proposedTimeZone: provinceCode === GALAPAGOS ? 'Pacific/Galapagos' : 'America/Guayaquil',
    cities: [],
  });
}

// 3. Cantones.
const cantonRows = (await readSheet(bytes, 'CANTONES')) as Row[];
const c = columns(cantonRows, 'CANTONES', ['DPA_PROVIN', 'DPA_CANTON', 'DPA_DESCAN']);
const cantonCodes = new Set<string>();
let excludedCantons = 0;
for (const row of cantonRows.slice(c.header + 1)) {
  const provinceCode = code(row[c.at['DPA_PROVIN'] as number], 2);
  const cantonCode = code(row[c.at['DPA_CANTON'] as number], 4);
  const officialName = cellText(row[c.at['DPA_DESCAN'] as number]);
  if (cantonCode === '' && officialName === '') continue; // fila vacía o nota al pie
  if (!/^\d{4}$/.test(cantonCode)) fail(`CANTONES: código de cantón inesperado "${cantonCode}"`);
  if (provinceCode === EXCLUDED_PROVINCE || cantonCode.startsWith(EXCLUDED_PROVINCE)) {
    excludedCantons += 1;
    continue;
  }
  if (!cantonCode.startsWith(provinceCode)) fail(`CANTONES: ${cantonCode} no empieza con su provincia ${provinceCode}`);
  const division = divisions.get(provinceCode) ?? fail(`CANTONES: ${cantonCode} es de una provincia inexistente`);
  if (officialName === '') fail(`CANTONES: el cantón ${cantonCode} no tiene nombre`);
  if (cantonCodes.has(cantonCode)) fail(`CANTONES: código repetido ${cantonCode}`);
  cantonCodes.add(cantonCode);
  division.cities.push({ code: cantonCode, officialName, name: toDisplayName(officialName), seatOfficialName: '', seatName: '' });
}

// 3b. Cabecera cantonal: en PARROQUIAS, la parroquia cuyo código DPA_PARROQ termina en 50 (p. ej. 160150 PUYO,
// cantón 1601 PASTAZA). La hoja repite la fila por cada parroquia urbana, así que se cuentan códigos distintos:
// cada cantón debe tener exactamente uno, siempre con el mismo nombre. Si no, el import se detiene.
const parishRows = (await readSheet(bytes, 'PARROQUIAS')) as Row[];
const q = columns(parishRows, 'PARROQUIAS', ['DPA_CANTON', 'DPA_PARROQ', 'DPA_DESPAR']);
const seats = new Map<string, Map<string, Set<string>>>();
for (const row of parishRows.slice(q.header + 1)) {
  const parishCode = code(row[q.at['DPA_PARROQ'] as number], 6);
  if (!/^\d{6}$/.test(parishCode) || !parishCode.endsWith('50')) continue;
  const cantonCode = code(row[q.at['DPA_CANTON'] as number], 4);
  if (cantonCode.startsWith(EXCLUDED_PROVINCE)) continue;
  if (!parishCode.startsWith(cantonCode)) fail(`PARROQUIAS: la cabecera ${parishCode} no es del cantón ${cantonCode}`);
  const name = cellText(row[q.at['DPA_DESPAR'] as number]);
  if (name === '') fail(`PARROQUIAS: la cabecera ${parishCode} no tiene nombre`);
  const byCode = seats.get(cantonCode) ?? new Map<string, Set<string>>();
  byCode.set(parishCode, (byCode.get(parishCode) ?? new Set<string>()).add(name));
  seats.set(cantonCode, byCode);
}
for (const cantonCode of seats.keys()) {
  if (!cantonCodes.has(cantonCode)) fail(`PARROQUIAS: hay cabecera para el cantón ${cantonCode}, que no está en CANTONES`);
}

for (const division of divisions.values()) {
  if (division.cities.length === 0) fail(`la provincia ${division.code} no tiene cantones`);
  division.cities.sort((a, b) => a.code.localeCompare(b.code));
  for (const city of division.cities) {
    const found = [...(seats.get(city.code) ?? new Map<string, Set<string>>())];
    if (found.length !== 1) {
      fail(`el cantón ${city.code} ${city.officialName} tiene ${found.length} cabeceras (código terminado en 50); debe tener exactamente una`);
    }
    const [seatCode, names] = found[0] as [string, Set<string>];
    if (names.size !== 1) fail(`la cabecera ${seatCode} aparece con nombres distintos: ${[...names].join(' / ')}`);
    const seatOfficialName = [...names][0] as string;
    city.seatOfficialName = seatOfficialName;
    city.seatName = toDisplayName(seatOfficialName);
  }
}

// 4. Catálogo.
const catalog = {
  code: 'EC',
  enabled: true,
  nameKey: 'country.EC',
  divisionKey: 'provincia',
  taxIdKey: 'ruc',
  timeZones: TIME_ZONES,
  source: SOURCE,
  divisions: [...divisions.values()].sort((a, b) => a.code.localeCompare(b.code)),
};
writeFileSync(out, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');

console.log(`geo:import: huella SHA-256 correcta (${sha256})`);
console.log(`geo:import: ${divisions.size} provincias y ${cantonCodes.size} cantones en ${path.relative(repoRoot, out)}`);
console.log(`geo:import: ${cantonCodes.size} cantones con exactamente una cabecera cantonal (PARROQUIAS, código terminado en 50)`);
console.log(`geo:import: fuera del catálogo: ${excludedProvinces} fila de provincia y ${excludedCantons} de cantón con el código 90`);
