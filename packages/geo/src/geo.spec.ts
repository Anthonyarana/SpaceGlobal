// T113: catálogo de Ecuador generado desde el INEC (research.md §2 y §3). Los números esperados (24 provincias,
// 222 cantones, sin el código 90) son los que research.md anotó al leer el archivo oficial.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import xx from '../test/fixtures/xx.json' with { type: 'json' };
import { cityLabel, GeoCatalog, geo, normalizeForSearch, parseCountryData, type City, type CountryData } from './index.js';

const EC_SHA256 = '0d0ae33a0a0023ed44abcaa6b38a1c173fbda423e368a8f12bedda59d65d8f3a';

describe('catálogo de Ecuador (INEC, CGE 2026)', () => {
  const ec = geo.country('EC');
  const divisions = geo.divisions('EC');
  const cities = divisions.flatMap((d) => geo.cities('EC', d.code));

  it('dice de qué archivo salió: fuente, URL, fecha de corte y huella', () => {
    expect(ec?.source).toMatchObject({
      url: 'https://aplicaciones2.ecuadorencifras.gob.ec/SIN/descargas/cdpa2026.xlsx',
      cutoffDate: '2025-12-31',
      fileSha256: EC_SHA256,
    });
    expect(ec?.source.institution).toContain('INEC');
  });

  it('tiene 24 provincias, del 01 al 24, y 222 cantones', () => {
    expect(divisions).toHaveLength(24);
    expect(divisions.map((d) => d.code)).toEqual(Array.from({ length: 24 }, (_, i) => String(i + 1).padStart(2, '0')));
    expect(cities).toHaveLength(222);
  });

  it('no carga el código 90 ("Zona en estudio") ni sus cantones', () => {
    expect(geo.division('EC', '90')).toBeUndefined();
    expect(cities.some((c) => c.code.startsWith('90'))).toBe(false);
    expect(divisions.some((d) => normalizeForSearch(d.officialName).includes('zona en estudio'))).toBe(false);
  });

  it('cada cantón tiene 4 dígitos que empiezan con el código de su provincia, sin repetirse', () => {
    for (const d of divisions) {
      const own = geo.cities('EC', d.code);
      expect(own.length, d.code).toBeGreaterThan(0);
      for (const c of own) expect(c.code, c.officialName).toMatch(new RegExp(`^${d.code}\\d{2}$`));
    }
    expect(new Set(cities.map((c) => c.code)).size).toBe(cities.length);
  });

  it('1701 es el Distrito Metropolitano de Quito, y Galápagos tiene los cantones 2001 a 2003', () => {
    expect(geo.city('EC', '17', '1701')?.name).toBe('Distrito Metropolitano de Quito');
    expect(geo.cities('EC', '20').map((c) => c.code)).toEqual(['2001', '2002', '2003']);
  });

  it('conserva el nombre oficial tal cual y un nombre para mostrar', () => {
    const quito = geo.city('EC', '17', '1701');
    expect(quito?.officialName).toBe('DISTRITO METROPOLITANO DE QUITO');
    for (const item of [...divisions, ...cities]) {
      expect(normalizeForSearch(item.name)).toBe(normalizeForSearch(item.officialName));
    }
  });

  it('nombres para mostrar de provincias y cantones, con su cabecera (instantánea revisada a mano)', () => {
    const names = divisions.map(
      (d) =>
        `${d.code} ${d.name}: ${geo
          .cities('EC', d.code)
          .map((c) => `${c.name} [${c.seatName}]`)
          .join(', ')}`,
    );
    expect(names).toMatchSnapshot();
  });
});

describe('cabecera cantonal (PARROQUIAS, código terminado en 50)', () => {
  const cities = geo.divisions('EC').flatMap((d) => geo.cities('EC', d.code));
  const byName = (division: string, name: string) => geo.cities('EC', division).find((c) => c.name === name);

  it('cada uno de los 222 cantones tiene su cabecera, con nombre oficial y nombre para mostrar', () => {
    expect(cities).toHaveLength(222);
    for (const c of cities) {
      expect(c.seatOfficialName, c.code).not.toBe('');
      expect(normalizeForSearch(c.seatName), c.code).toBe(normalizeForSearch(c.seatOfficialName));
    }
  });

  it('las cabeceras salen del archivo: Puyo, Macas, Sangolquí y Quito', () => {
    expect(geo.city('EC', '16', '1601')).toMatchObject({ name: 'Pastaza', seatOfficialName: 'PUYO', seatName: 'Puyo' });
    expect(geo.city('EC', '14', '1401')?.seatName).toBe('Macas');
    expect(geo.city('EC', '17', '1705')).toMatchObject({ name: 'Rumiñahui', seatName: 'Sangolquí' });
    expect(geo.city('EC', '17', '1701')?.seatName).toBe('Quito');
  });

  it('"puyo" encuentra Pastaza', () => {
    expect(geo.search(geo.cities('EC', '16'), 'puyo').map((c) => c.name)).toEqual(['Pastaza']);
  });

  it('"macas" encuentra Morona', () => {
    expect(geo.search(geo.cities('EC', '14'), 'macas').map((c) => c.code)).toEqual(['1401']);
  });

  it('"sangolqui", sin tilde, encuentra Rumiñahui', () => {
    expect(geo.search(geo.cities('EC', '17'), 'sangolqui').map((c) => c.name)).toEqual(['Rumiñahui']);
  });

  it('"puerto ayora" encuentra Santa Cruz', () => {
    expect(geo.search(geo.cities('EC', '20'), 'puerto ayora').map((c) => c.name)).toEqual(['Santa Cruz']);
  });

  it('"sucre" en Manabí encuentra Sucre y también 24 de Mayo, cuya cabecera es Sucre', () => {
    const found = geo.search(geo.cities('EC', '13'), 'sucre').map((c) => c.name);
    expect(found).toContain('Sucre');
    expect(found).toContain('24 de Mayo');
    expect(byName('13', '24 de Mayo')?.seatName).toBe('Sucre');
  });

  it('"quito" sigue encontrando Quito (y también Puerto Quito, cuyo nombre lo contiene)', () => {
    expect(geo.search(geo.cities('EC', '17'), 'quito').map((c) => c.code)).toEqual(['1701', '1709']);
  });

  it('la opción muestra el cantón y, debajo, la cabecera solo si es distinta', () => {
    expect(cityLabel(geo.city('EC', '16', '1601') as City)).toEqual({ primary: 'Pastaza', secondary: 'Puyo' });
    expect(cityLabel(geo.city('EC', '17', '1701') as City)).toEqual({
      primary: 'Distrito Metropolitano de Quito',
      secondary: 'Quito',
    });
    expect(cityLabel(geo.city('EC', '01', '0101') as City)).toEqual({ primary: 'Cuenca' });
  });
});

describe('zonas horarias (research.md §3)', () => {
  it('Ecuador tiene America/Guayaquil y Pacific/Galapagos', () => {
    expect(geo.timeZones('EC')).toEqual(['America/Guayaquil', 'Pacific/Galapagos']);
  });

  it('Galápagos (20) propone Pacific/Galapagos y las demás America/Guayaquil (historia 3, esc. 3 y 4)', () => {
    expect(geo.proposedTimeZone('EC', '20')).toBe('Pacific/Galapagos');
    expect(geo.proposedTimeZone('EC', '17')).toBe('America/Guayaquil');
    const others = geo.divisions('EC').filter((d) => d.code !== '20');
    expect(new Set(others.map((d) => d.proposedTimeZone))).toEqual(new Set(['America/Guayaquil']));
  });
});

describe('países habilitados (FR-001, RN-022)', () => {
  it('al inicio, solo Ecuador', () => {
    expect(geo.enabledCountries().map((c) => c.code)).toEqual(['EC']);
    expect(geo.country('EC')).toMatchObject({ divisionKey: 'provincia', taxIdKey: 'ruc' });
  });
});

describe('búsqueda sin tildes ni mayúsculas (FR-004, SC-005)', () => {
  const pichincha = geo.cities('EC', '17');

  it.each(['quito', 'Quitó', 'QUI'])('"%s" encuentra Quito', (query) => {
    expect(geo.search(pichincha, query).map((c) => c.code)).toContain('1701');
  });

  it('un texto que no está en la lista no encuentra nada', () => {
    expect(geo.search(pichincha, 'ciudad inexistente')).toEqual([]);
  });

  it('una búsqueda vacía devuelve toda la lista', () => {
    expect(geo.search(pichincha, '   ')).toHaveLength(pichincha.length);
  });

  it('busca entre todos los cantones en menos de 1 s', () => {
    const all = geo.divisions('EC').flatMap((d) => geo.cities('EC', d.code));
    const start = performance.now();
    for (let i = 0; i < 100; i += 1) geo.search(all, 'san');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe('comprobación de la ubicación (FR-004, FR-005)', () => {
  it('acepta país solo, país y provincia, o los tres', () => {
    expect(geo.checkLocation({ country: 'EC' })).toBeNull();
    expect(geo.checkLocation({ country: 'EC', division: '17' })).toBeNull();
    expect(geo.checkLocation({ country: 'EC', division: '17', city: '1701' })).toBeNull();
  });

  it('rechaza un país no habilitado, una provincia inexistente o el 90, y una ciudad de otra provincia', () => {
    expect(geo.checkLocation({ country: 'PE' })).toBe('COUNTRY_NOT_ENABLED');
    expect(geo.checkLocation({ country: 'EC', division: '90' })).toBe('DIVISION_NOT_FOUND');
    expect(geo.checkLocation({ country: 'EC', division: '25' })).toBe('DIVISION_NOT_FOUND');
    expect(geo.checkLocation({ country: 'EC', division: '09', city: '1701' })).toBe('CITY_NOT_FOUND');
  });

  it('la ciudad solo con provincia', () => {
    expect(geo.checkLocation({ country: 'EC', city: '1701' })).toBe('CITY_WITHOUT_DIVISION');
  });

  it('para la empresa y el establecimiento, provincia y ciudad son obligatorias', () => {
    const required = { requireDivisionAndCity: true };
    expect(geo.checkLocation({ country: 'EC' }, required)).toBe('DIVISION_REQUIRED');
    expect(geo.checkLocation({ country: 'EC', division: '17' }, required)).toBe('CITY_REQUIRED');
    expect(geo.checkLocation({ country: 'EC', division: '17', city: '1701' }, required)).toBeNull();
  });
});

describe('país de prueba (FR-002, SC-008; historia 1, esc. 11)', () => {
  const test = new GeoCatalog([geo.country('EC') as CountryData, parseCountryData(xx)]);

  it('agregar un país es agregar datos: su segunda lista se llama "departamento"', () => {
    expect(test.enabledCountries().map((c) => c.code)).toEqual(['EC', 'XX']);
    expect(test.country('XX')).toMatchObject({ divisionKey: 'departamento' });
    const first = test.divisions('XX')[0];
    expect(first).toBeDefined();
    expect(test.cities('XX', first?.code ?? '').length).toBeGreaterThan(0);
    expect(test.proposedTimeZone('XX', first?.code ?? '')).toBe(first?.proposedTimeZone);
    // La cabecera también funciona en un país nuevo, sin cambiar el código.
    expect(test.search(test.cities('XX', 'D1'), 'villa cabecera uno').map((c) => c.code)).toEqual(['D101']);
  });

  it('nunca entra en el catálogo de la aplicación', () => {
    expect(geo.country('XX')).toBeUndefined();
  });

  it('no se compila ni se publica con el paquete', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { files: string[] };
    expect(pkg.files.every((f) => f.startsWith('dist/'))).toBe(true);
    const build = readFileSync(new URL('../tsconfig.build.json', import.meta.url), 'utf8');
    expect(build).toContain('"data/ec.json"');
    expect(build).toMatch(/"exclude":\s*\[[^\]]*"test"/);
  });
});

describe('datos mal formados', () => {
  it('se rechazan al cargar, antes de usarlos', () => {
    expect(() => parseCountryData({ code: 'EC' })).toThrow();
    const ec = geo.country('EC') as CountryData;
    expect(() => new GeoCatalog([ec, ec])).toThrow(/repetido/);
    const badZone = { ...ec, divisions: [{ ...ec.divisions[0], proposedTimeZone: 'Europe/Madrid' }] };
    expect(() => new GeoCatalog([parseCountryData(badZone)])).toThrow(/zona/);
  });
});
