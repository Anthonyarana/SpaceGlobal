// T112: catálogo de países, divisiones (provincia, departamento o estado), ciudades y zonas horarias (FR-001 a FR-005,
// FR-026; research.md §2 y §3). Agregar un país es agregar sus datos: las pantallas y las reglas no cambian (FR-002).

/** De qué archivo oficial salieron los datos (data-model.md: catalogo_version). */
export interface CatalogSource {
  institution: string;
  title: string;
  /** Fecha de corte del clasificador, AAAA-MM-DD. */
  cutoffDate: string;
  url: string;
  /** SHA-256 del archivo leído. */
  fileSha256: string;
}

/**
 * Ciudad de la lista "Ciudad". En Ecuador es el cantón; se guarda siempre su código. Como muchas personas buscan por el
 * nombre de la ciudad cabecera (Puyo, Macas, Sangolquí), cada cantón lleva también su cabecera cantonal.
 */
export interface City {
  code: string;
  /** Nombre tal como lo publica la fuente. */
  officialName: string;
  /** Nombre para mostrar. */
  name: string;
  /** Nombre oficial de la cabecera cantonal (en Ecuador, la parroquia cuyo código termina en 50). */
  seatOfficialName: string;
  /** Nombre para mostrar de la cabecera. */
  seatName: string;
}

/** Texto de una opción de la lista: el cantón y, debajo, su cabecera cuando es distinta. */
export interface CityLabel {
  primary: string;
  secondary?: string;
}

export function cityLabel(city: City): CityLabel {
  return normalizeForSearch(city.seatName) === normalizeForSearch(city.name)
    ? { primary: city.name }
    : { primary: city.name, secondary: city.seatName };
}

export interface Division {
  code: string;
  officialName: string;
  name: string;
  /** Zona IANA que se propone para los establecimientos de esta división (FR-026). */
  proposedTimeZone: string;
  cities: City[];
}

export interface CountryData {
  /** ISO 3166-1 alfa-2. */
  code: string;
  enabled: boolean;
  /** Claves de los archivos de idioma (FR-003, FR-036; data-model.md: pais.clave_*). */
  nameKey: string;
  divisionKey: string;
  taxIdKey: string;
  /** Zonas IANA del país. */
  timeZones: string[];
  source: CatalogSource;
  divisions: Division[];
}

export interface LocationInput {
  country: string;
  division?: string | null | undefined;
  city?: string | null | undefined;
}

export type LocationProblem =
  | 'COUNTRY_NOT_ENABLED'
  | 'DIVISION_NOT_FOUND'
  | 'CITY_NOT_FOUND'
  | 'CITY_WITHOUT_DIVISION'
  | 'DIVISION_REQUIRED'
  | 'CITY_REQUIRED';

/** Texto sin tildes, en minúsculas y sin espacios en los extremos, para buscar (FR-004). */
export function normalizeForSearch(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es').trim().replace(/\s+/g, ' ');
}

function fail(path: string, what: string): never {
  throw new Error(`Catálogo geográfico no válido en ${path}: ${what}`);
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(path, 'se esperaba un texto');
  return value;
}

function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, 'se esperaba una lista');
  return value;
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'se esperaba un objeto');
  return value as Record<string, unknown>;
}

/** Comprueba la forma de los datos de un país al cargarlos, para fallar antes de usarlos. */
export function parseCountryData(input: unknown): CountryData {
  const o = record(input, 'país');
  const code = text(o['code'], 'code');
  if (!/^[A-Z]{2}$/.test(code)) fail('code', 'se esperaba un código ISO 3166-1 alfa-2');
  if (typeof o['enabled'] !== 'boolean') fail(`${code}.enabled`, 'se esperaba verdadero o falso');
  const src = record(o['source'], `${code}.source`);
  const sha = text(src['fileSha256'], `${code}.source.fileSha256`);
  if (!/^[0-9a-f]{64}$/.test(sha)) fail(`${code}.source.fileSha256`, 'se esperaba un SHA-256 en hexadecimal');
  const cutoff = text(src['cutoffDate'], `${code}.source.cutoffDate`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) fail(`${code}.source.cutoffDate`, 'se esperaba AAAA-MM-DD');
  return {
    code,
    enabled: o['enabled'],
    nameKey: text(o['nameKey'], `${code}.nameKey`),
    divisionKey: text(o['divisionKey'], `${code}.divisionKey`),
    taxIdKey: text(o['taxIdKey'], `${code}.taxIdKey`),
    timeZones: list(o['timeZones'], `${code}.timeZones`).map((z, i) => text(z, `${code}.timeZones[${i}]`)),
    source: {
      institution: text(src['institution'], `${code}.source.institution`),
      title: text(src['title'], `${code}.source.title`),
      cutoffDate: cutoff,
      url: text(src['url'], `${code}.source.url`),
      fileSha256: sha,
    },
    divisions: list(o['divisions'], `${code}.divisions`).map((d, i) => {
      const dv = record(d, `${code}.divisions[${i}]`);
      const dcode = text(dv['code'], `${code}.divisions[${i}].code`);
      const at = `${code}.${dcode}`;
      return {
        code: dcode,
        officialName: text(dv['officialName'], `${at}.officialName`),
        name: text(dv['name'], `${at}.name`),
        proposedTimeZone: text(dv['proposedTimeZone'], `${at}.proposedTimeZone`),
        cities: list(dv['cities'], `${at}.cities`).map((c, j) => {
          const cv = record(c, `${at}.cities[${j}]`);
          return {
            code: text(cv['code'], `${at}.cities[${j}].code`),
            officialName: text(cv['officialName'], `${at}.cities[${j}].officialName`),
            name: text(cv['name'], `${at}.cities[${j}].name`),
            seatOfficialName: text(cv['seatOfficialName'], `${at}.cities[${j}].seatOfficialName`),
            seatName: text(cv['seatName'], `${at}.cities[${j}].seatName`),
          };
        }),
      };
    }),
  };
}

export class GeoCatalog {
  readonly #countries: ReadonlyMap<string, CountryData>;

  constructor(countries: readonly CountryData[]) {
    const map = new Map<string, CountryData>();
    for (const country of countries) {
      if (map.has(country.code)) throw new Error(`País repetido en el catálogo: ${country.code}`);
      const divisionCodes = new Set<string>();
      const cityCodes = new Set<string>();
      for (const division of country.divisions) {
        if (divisionCodes.has(division.code)) throw new Error(`División repetida: ${country.code}.${division.code}`);
        divisionCodes.add(division.code);
        if (!country.timeZones.includes(division.proposedTimeZone)) {
          throw new Error(`La zona propuesta de ${country.code}.${division.code} no es una zona del país`);
        }
        for (const city of division.cities) {
          if (cityCodes.has(city.code)) throw new Error(`Ciudad repetida: ${country.code}.${city.code}`);
          cityCodes.add(city.code);
        }
      }
      map.set(country.code, country);
    }
    this.#countries = map;
  }

  /** Países que se ofrecen (FR-001, RN-022). */
  enabledCountries(): CountryData[] {
    return [...this.#countries.values()].filter((c) => c.enabled);
  }

  country(code: string): CountryData | undefined {
    return this.#countries.get(code);
  }

  divisions(country: string): Division[] {
    return this.#countries.get(country)?.divisions ?? [];
  }

  division(country: string, division: string): Division | undefined {
    return this.divisions(country).find((d) => d.code === division);
  }

  /** Ciudades de una división (FR-004: solo las de la elección anterior). */
  cities(country: string, division: string): City[] {
    return this.division(country, division)?.cities ?? [];
  }

  city(country: string, division: string, city: string): City | undefined {
    return this.cities(country, division).find((c) => c.code === city);
  }

  timeZones(country: string): string[] {
    return this.#countries.get(country)?.timeZones ?? [];
  }

  proposedTimeZone(country: string, division: string): string | undefined {
    return this.division(country, division)?.proposedTimeZone;
  }

  /**
   * Opciones cuyo nombre contiene el texto, sin distinguir tildes ni mayúsculas (FR-004). En las ciudades también se
   * busca en el nombre de la cabecera: "puyo" encuentra Pastaza.
   */
  search<T extends { name: string; seatName?: string }>(options: readonly T[], query: string): T[] {
    const q = normalizeForSearch(query);
    if (q === '') return [...options];
    return options.filter(
      (o) => normalizeForSearch(o.name).includes(q) || (o.seatName !== undefined && normalizeForSearch(o.seatName).includes(q)),
    );
  }

  /**
   * Comprueba que la ubicación use solo valores del catálogo (FR-005). Para la persona, provincia y ciudad son
   * opcionales; para la empresa y el establecimiento, obligatorias (`requireDivisionAndCity`).
   */
  checkLocation(input: LocationInput, options: { requireDivisionAndCity?: boolean } = {}): LocationProblem | null {
    const country = this.#countries.get(input.country);
    if (!country?.enabled) return 'COUNTRY_NOT_ENABLED';
    const division = input.division ?? undefined;
    const city = input.city ?? undefined;
    if (division === undefined) {
      if (city !== undefined) return 'CITY_WITHOUT_DIVISION';
      return options.requireDivisionAndCity ? 'DIVISION_REQUIRED' : null;
    }
    const found = country.divisions.find((d) => d.code === division);
    if (!found) return 'DIVISION_NOT_FOUND';
    if (city === undefined) return options.requireDivisionAndCity ? 'CITY_REQUIRED' : null;
    return found.cities.some((c) => c.code === city) ? null : 'CITY_NOT_FOUND';
  }
}
