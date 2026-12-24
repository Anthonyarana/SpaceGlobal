// Reglas del nombre para mostrar (research.md §2): el oficial viene en mayúsculas y se pasa a la forma habitual del
// español. Son textos de ejemplo para probar las reglas, no datos del catálogo.
import { describe, expect, it } from 'vitest';
import { toDisplayName } from './display-name.js';

describe('toDisplayName', () => {
  it.each([
    ['AZUAY', 'Azuay'],
    ['BOLÍVAR', 'Bolívar'],
    ['DISTRITO METROPOLITANO DE QUITO', 'Distrito Metropolitano de Quito'],
    ['SANTO DOMINGO DE LOS TSÁCHILAS', 'Santo Domingo de los Tsáchilas'],
    ['SAN MIGUEL DEL NORTE', 'San Miguel del Norte'],
    // El artículo que forma parte del nombre va con mayúscula; solo va en minúscula detrás de "de" o "del".
    ['VILLA LA UNIÓN', 'Villa La Unión'],
    ['PUERTO EL CARMEN DE PUTUMAYO', 'Puerto El Carmen de Putumayo'],
    ['LA JOYA DE LOS SACHAS', 'La Joya de los Sachas'],
    ['LA ORILLA Y EL RÍO', 'La Orilla y El Río'],
    ['LAS LOMAS', 'Las Lomas'],
    ['PUEBLO NUEVO (EL CRUCE)', 'Pueblo Nuevo (El Cruce)'],
    ['CERRO-ALTO', 'Cerro-Alto'],
    ['ÑUÑOA', 'Ñuñoa'],
  ])('%s → %s', (official, display) => {
    expect(toDisplayName(official)).toBe(display);
  });

  it('quita los espacios de sobra sin cambiar las letras', () => {
    expect(toDisplayName('  SAN   PEDRO ')).toBe('San Pedro');
  });
});
