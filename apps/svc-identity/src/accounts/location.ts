// R2 T146: la ubicación usa solo valores del catálogo compartido (FR-001, FR-004, FR-005). El catálogo vive en
// @spaceglobal/geo porque svc-identity no tiene acceso a la base de organizaciones (principio III).
import { LocationProblemCode, type PersonLocation } from '@spaceglobal/contracts';
import { geo } from '@spaceglobal/geo';
import { ProblemException } from '../infrastructure/http/problem.js';

export interface LocationColumns {
  countryCode: string;
  divisionCode: string | null;
  cityCode: string | null;
}

/** Devuelve las columnas a guardar, o 400 LOCATION_INVALID señalando el campo. */
export function toLocationColumns(location: PersonLocation): LocationColumns {
  const problem = geo.checkLocation(location);
  if (problem) {
    const field = problem.startsWith('COUNTRY') ? 'country' : problem.startsWith('DIVISION') ? 'division' : 'city';
    throw new ProblemException({
      status: 400,
      code: LocationProblemCode.LOCATION_INVALID,
      title: 'La ubicación no es válida',
      errors: [{ field: `location.${field}`, code: problem }],
    });
  }
  return { countryCode: location.country, divisionCode: location.division ?? null, cityCode: location.city ?? null };
}
