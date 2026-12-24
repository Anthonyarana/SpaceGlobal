// R2 T140: listas dependientes de ubicación (FR-002 a FR-005, FR-035, FR-036; historia 1).
import { geo, GeoCatalog, parseCountryData } from '@spaceglobal/geo';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import '../../i18n';
import { EMPTY_LOCATION, LocationFields, type LocationValue } from './location-fields';

// País inventado, solo para comprobar que el nombre de la segunda lista depende del país (FR-003).
const TEST_CATALOG = new GeoCatalog([
  parseCountryData({
    code: 'ZZ',
    enabled: true,
    nameKey: 'country.ZZ',
    divisionKey: 'departamento',
    taxIdKey: 'x',
    timeZones: ['America/Lima'],
    source: { institution: 'x', title: 'x', cutoffDate: '2026-01-01', url: 'x', fileSha256: '0'.repeat(64) },
    divisions: [],
  }),
]);

let last: LocationValue = EMPTY_LOCATION;
const remember = (value: LocationValue) => {
  last = value;
};

function Harness({ catalog = geo }: { catalog?: GeoCatalog }) {
  const [value, setValue] = useState(EMPTY_LOCATION);
  const change = (next: LocationValue) => {
    remember(next);
    setValue(next);
  };
  return <LocationFields value={value} onChange={change} catalog={catalog} />;
}

const combo = (name: RegExp) => screen.getByRole<HTMLButtonElement>('combobox', { name });
const search = (label: string, text: string) =>
  fireEvent.change(screen.getByPlaceholderText(label), { target: { value: text } });
const pick = (list: RegExp, option: RegExp | string) => {
  fireEvent.click(combo(list));
  fireEvent.click(screen.getByRole('option', { name: option }));
};

afterEach(() => {
  cleanup();
  remember(EMPTY_LOCATION);
});

describe('LocationFields', () => {
  it('sin país, la provincia y la ciudad están deshabilitadas', () => {
    render(<Harness />);
    expect(combo(/^País/).disabled).toBe(false);
    expect(combo(/^Provincia/).disabled).toBe(true);
    expect(combo(/^Ciudad/).disabled).toBe(true);
  });

  it('el nombre de la segunda lista cambia según el país', () => {
    render(<Harness catalog={TEST_CATALOG} />);
    pick(/^País/, 'ZZ');
    expect(combo(/^Departamento/)).toBeDefined();
  });

  it('busca sin tildes ni mayúsculas y sin resultados no acepta el texto', () => {
    render(<Harness />);
    pick(/^País/, 'Ecuador');
    fireEvent.click(combo(/^Provincia/));
    search('Buscar provincia', 'BOLIVAR');
    expect(screen.getByRole('option', { name: 'Bolívar' })).toBeDefined();
    search('Buscar provincia', 'xyzzy');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('Sin resultados.')).toBeDefined();
    expect(last.division).toBe('');
  });

  it('"puyo" encuentra Pastaza, muestra las dos palabras y guarda el código del cantón', () => {
    render(<Harness />);
    pick(/^País/, 'Ecuador');
    pick(/^Provincia/, 'Pastaza');
    fireEvent.click(combo(/^Ciudad/));
    search('Buscar ciudad o cantón', 'puyo');
    const option = screen.getByRole('option', { name: /Pastaza\s*Puyo/ });
    fireEvent.click(option);
    expect(last).toEqual({ country: 'EC', division: '16', city: '1601' });
  });

  it('una ciudad cuya cabecera se llama igual se muestra en una sola línea', () => {
    render(<Harness />);
    pick(/^País/, 'Ecuador');
    pick(/^Provincia/, 'Azuay');
    fireEvent.click(combo(/^Ciudad/));
    expect(screen.getByRole('option', { name: 'Cuenca' }).textContent).toBe('Cuenca');
  });

  it('cambiar la provincia vacía la ciudad y solo ofrece las de la nueva', () => {
    render(<Harness />);
    pick(/^País/, 'Ecuador');
    pick(/^Provincia/, 'Azuay');
    pick(/^Ciudad/, 'Cuenca');
    pick(/^Provincia/, 'Pastaza');
    expect(last).toEqual({ country: 'EC', division: '16', city: '' });
    fireEvent.click(combo(/^Ciudad/));
    expect(screen.queryByRole('option', { name: 'Cuenca' })).toBeNull();
  });

  it('ofrece provincias y ciudades en orden alfabético en español', () => {
    render(<Harness />);
    const names = () => screen.getAllByRole('option').map((o) => o.querySelector('span')?.textContent ?? '');
    const sorted = (items: string[]) => [...items].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base', numeric: true }));
    pick(/^País/, 'Ecuador');
    fireEvent.click(combo(/^Provincia/));
    expect(names()).toHaveLength(24);
    expect(names()).toEqual(sorted(names()));
    fireEvent.click(screen.getByRole('option', { name: 'Azuay' }));
    fireEvent.click(combo(/^Ciudad/));
    expect(names()[0]).toBe('Camilo Ponce Enríquez');
    expect(names()).toEqual(sorted(names()));
  });
});
