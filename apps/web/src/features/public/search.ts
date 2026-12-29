// R4 T503: los filtros del buscador, como viajan en la dirección de la portada (para poder volver y compartir) y como los
// pide la API. Lo que no se entiende se ignora.
import { searchPriceSchema, searchQuantitySchema } from '@spaceglobal/contracts';
import { geo } from '@spaceglobal/geo';

export interface Filters {
  /** "EC.12.1205": país, provincia y ciudad. */
  place: string;
  quantity: string;
  minPrice: string;
  maxPrice: string;
}

export const NO_FILTERS: Filters = { place: '', quantity: '', minPrice: '', maxPrice: '' };

const NAMES: Record<keyof Filters, string> = { place: 'ciudad', quantity: 'personas', minPrice: 'min', maxPrice: 'max' };
/** Una ciudad que no existe no filtra: el buscador diría «Todo Ecuador» y no saldría nada. */
const validPlace = (value: string) => {
  const [country = '', division = '', city = '', ...rest] = value.split('.');
  return rest.length === 0 && geo.city(country, division, city) !== undefined;
};

export const validQuantity = (value: string) => searchQuantitySchema.safeParse(value).success;
export const validPrice = (value: string) => searchPriceSchema.safeParse(value).success;
export const validRange = (min: string, max: string) => !min || !max || Number(min) <= Number(max);

export function readFilters(params: URLSearchParams): Filters {
  const read = (key: keyof Filters, valid: (value: string) => boolean) => {
    const value = params.get(NAMES[key]) ?? '';
    return valid(value) ? value : '';
  };
  const filters = {
    place: read('place', validPlace),
    quantity: read('quantity', validQuantity),
    minPrice: read('minPrice', validPrice),
    maxPrice: read('maxPrice', validPrice),
  };
  return validRange(filters.minPrice, filters.maxPrice) ? filters : { ...filters, minPrice: '', maxPrice: '' };
}

/** Los parámetros de la portada con estos filtros; la categoría se conserva. */
export function writeFilters(params: URLSearchParams, filters: Filters): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of Object.keys(NAMES) as Array<keyof Filters>) {
    if (filters[key]) next.set(NAMES[key], filters[key]);
    else next.delete(NAMES[key]);
  }
  return next;
}

export const hasFilters = (filters: Filters) => Object.values(filters).some(Boolean);

/** Los nombres que entiende GET /public/offers. */
export function toApiQuery({ place, quantity, minPrice, maxPrice }: Filters): Record<string, string> {
  const [country, division, city] = place.split('.');
  return {
    ...(country && division && city ? { country, division, city } : {}),
    ...(quantity ? { quantity } : {}),
    ...(minPrice ? { minPrice } : {}),
    ...(maxPrice ? { maxPrice } : {}),
  };
}
