// R4 T503 (FR-007): el buscador en píldora de la portada: ciudad, personas o unidades y precio por hora. La fecha y la
// hora llegan en una fase posterior: aquí no hay controles que todavía no hagan nada.
import { cityLabel, geo } from '@spaceglobal/geo';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { type Option, SearchSelect } from '@/features/location/search-select';
import { cn } from '@/lib/utils';
import { type Filters, hasFilters, NO_FILTERS, validPrice, validQuantity, validRange } from './search';

/** Todas las ciudades de los países habilitados, con su provincia, en orden alfabético. */
const collator = new Intl.Collator('es', { sensitivity: 'base' });
const CITIES = geo
  .enabledCountries()
  .flatMap((country) =>
    geo.divisions(country.code).flatMap((division) =>
      geo.cities(country.code, division.code).map((city) => {
        const { primary, secondary } = cityLabel(city);
        return {
          code: `${country.code}.${division.code}.${city.code}`,
          name: primary,
          detail: [secondary, division.name].filter(Boolean).join(' · '),
        };
      }),
    ),
  )
  .sort((a, b) => collator.compare(a.name, b.name));

const toOption = (city: (typeof CITIES)[number]): Option => ({ value: city.code, label: city.name, secondary: city.detail });
const OPTIONS = CITIES.map(toOption);

type Field = 'quantity' | 'minPrice' | 'maxPrice';
type Errors = Partial<Record<Field, 'quantityError' | 'priceError' | 'rangeError'>>;

const PLACE_ID = 'search-place';
/** El botón «Quitar filtros» desaparece al usarlo: el foco pasa al primer campo del buscador. */
export const focusSearch = () => document.getElementById(PLACE_ID)?.focus();

/** En los campos el precio se ve con coma, como en el resto de la página. */
const shown = (filters: Filters): Filters => ({
  ...filters,
  minPrice: filters.minPrice.replace('.', ','),
  maxPrice: filters.maxPrice.replace('.', ','),
});

/** "12,50" y " 12.50 " son el mismo precio. */
const price = (value: string) => value.trim().replace(',', '.');

export function SearchBar({ filters, onSearch }: { filters: Filters; onSearch: (next: Filters) => void }) {
  const { t } = useTranslation('catalog');
  const applied = JSON.stringify(filters);
  const [state, setState] = useState<{ applied: string; draft: Filters; errors: Errors }>({
    applied,
    draft: shown(filters),
    errors: {},
  });
  // Si cambia la dirección (atrás, «Quitar filtros»), los campos muestran lo que se está buscando.
  if (state.applied !== applied) setState({ applied, draft: shown(filters), errors: {} });
  const { draft, errors } = state;
  const refs = {
    quantity: useRef<HTMLInputElement>(null),
    minPrice: useRef<HTMLInputElement>(null),
    maxPrice: useRef<HTMLInputElement>(null),
  };
  const set = (change: Partial<Filters>) => setState((s) => ({ ...s, draft: { ...s.draft, ...change } }));

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const next: Filters = {
      place: draft.place,
      quantity: draft.quantity.trim(),
      minPrice: price(draft.minPrice),
      maxPrice: price(draft.maxPrice),
    };
    const found: Errors = {};
    if (next.quantity && !validQuantity(next.quantity)) found.quantity = 'quantityError';
    if (next.minPrice && !validPrice(next.minPrice)) found.minPrice = 'priceError';
    if (next.maxPrice && !validPrice(next.maxPrice)) found.maxPrice = 'priceError';
    if (!found.minPrice && !found.maxPrice && !validRange(next.minPrice, next.maxPrice)) found.maxPrice = 'rangeError';
    setState((s) => ({ ...s, errors: found }));
    const wrong = (['quantity', 'minPrice', 'maxPrice'] as const).find((field) => found[field]);
    if (wrong) refs[wrong].current?.focus();
    else onSearch(next);
  };

  const input = (field: Field, mode: 'numeric' | 'decimal') => {
    const error = errors[field];
    return (
      <div className="grid min-w-0 content-start gap-1.5">
        <label htmlFor={`search-${field}`} className="text-[15px] font-semibold">
          {t(`search.${field}`)}
        </label>
        <input
          id={`search-${field}`}
          ref={refs[field]}
          inputMode={mode}
          autoComplete="off"
          value={draft[field]}
          onChange={(e) => set({ [field]: e.target.value })}
          placeholder={t(`search.${field}Hint`)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `search-${field}-error` : undefined}
          className={cn(
            'h-[54px] w-full min-w-0 rounded-full border border-input bg-background px-4 text-base focus-visible:outline-2 focus-visible:outline-offset-2',
            error && 'border-destructive',
          )}
        />
        {error ? (
          <p id={`search-${field}-error`} className="text-sm font-medium text-destructive">
            {t(`search.${error}`)}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <form
      role="search"
      aria-label={t('search.title')}
      noValidate
      onSubmit={submit}
      className="grid grid-cols-2 gap-3 rounded-[28px] border bg-background p-4 shadow-card lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto] lg:items-start lg:px-6"
    >
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <SearchSelect
          id={PLACE_ID}
          label={t('search.place')}
          value={draft.place}
          options={OPTIONS}
          filter={(q) => geo.search(CITIES, q).map(toOption)}
          onSelect={(place) => set({ place })}
          placeholder={t('search.allPlaces')}
          searchLabel={t('search.placeSearch')}
          emptyText={t('search.noPlaces')}
          clearLabel={t('search.allPlaces')}
          buttonClassName="rounded-full px-4"
        />
      </div>
      <div className="col-span-2 grid lg:col-span-1">{input('quantity', 'numeric')}</div>
      {input('minPrice', 'decimal')}
      {input('maxPrice', 'decimal')}
      <div className="col-span-2 grid gap-2 lg:col-span-1 lg:pt-[29px]">
        <Button type="submit" className="h-[54px] rounded-full px-7">
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-none stroke-current stroke-2">
            <path d="M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4" strokeLinecap="round" />
          </svg>
          {t('search.submit')}
        </Button>
        {hasFilters(filters) ? (
          <Button type="button" variant="link" className="h-auto justify-self-center py-1" onClick={() => {
              onSearch(NO_FILTERS);
              focusSearch();
            }}
          >
            {t('search.clear')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
