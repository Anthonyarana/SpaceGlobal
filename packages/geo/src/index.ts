// Catálogo geográfico compartido por la web y los servicios (research.md §2). Los datos de Ecuador salen del archivo
// oficial del INEC con `pnpm geo:import` (scripts/geo/import-inec-dpa.ts); no se escriben a mano.
import ec from '../data/ec.json' with { type: 'json' };
import { GeoCatalog, parseCountryData } from './catalog.js';

export {
  cityLabel,
  GeoCatalog,
  normalizeForSearch,
  parseCountryData,
  type CatalogSource,
  type City,
  type CityLabel,
  type CountryData,
  type Division,
  type LocationInput,
  type LocationProblem,
} from './catalog.js';
export { toDisplayName } from './display-name.js';

/** Catálogo de la aplicación: solo los países con datos oficiales. */
export const geo = new GeoCatalog([parseCountryData(ec)]);
