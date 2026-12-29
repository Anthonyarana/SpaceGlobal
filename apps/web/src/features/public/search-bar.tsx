// R4 T503 y T517 (FR-007): el buscador en píldora de la portada: ciudad, fecha y horas, personas o unidades y precio por
// hora. La fecha, el inicio y el fin van juntos; un fin que no pasa del inicio es del día siguiente.
import { addMinutes, BOOKING_DAYS_MAX } from '@spaceglobal/contracts';
import { cityLabel, geo } from '@spaceglobal/geo';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { type Option, SearchSelect } from '@/features/location/search-select';
import { cn } from '@/lib/utils';
import { addDays, longDate, todayIn } from './dates';
import {
  type Filters,
  hasFilters,
  NO_FILTERS,
  periodOf,
  validDate,
  validPrice,
  validQuantity,
  validRange,
} from './search';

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

type Field = 'date' | 'start' | 'end' | 'quantity' | 'minPrice' | 'maxPrice';
type Errors = Partial<Record<Field, 'dateError' | 'timeError' | 'quantityError' | 'priceError' | 'rangeError'>>;
/** En el orden en que están en la pantalla: el foco va al primero mal escrito. */
const FIELDS: Field[] = ['date', 'start', 'end', 'quantity', 'minPrice', 'maxPrice'];
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => addMinutes('2000-01-01T00:00', i * 30).slice(11));
/** El reloj que va más atrás en Ecuador: allí todavía puede ser «hoy». */
const EARLIEST_ZONE = 'Pacific/Galapagos';
const BOX =
  'h-[54px] w-full min-w-0 rounded-full border border-input bg-background px-4 text-base focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-destructive';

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
  const today = todayIn(EARLIEST_ZONE);
  const last = addDays(today, BOOKING_DAYS_MAX);
  const refs = {
    date: useRef<HTMLInputElement>(null),
    start: useRef<HTMLSelectElement>(null),
    end: useRef<HTMLSelectElement>(null),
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
      date: draft.date,
      start: draft.start,
      end: draft.end,
    };
    const found: Errors = {};
    // Una fecha a medio escribir llega vacía: sin mirarlo, se buscaría sin fecha y sin decirlo.
    if (next.date || next.start || next.end || refs.date.current?.validity.badInput) {
      if (!validDate(next.date) || next.date < today || next.date > last) found.date = 'dateError';
      if (!next.start) found.start = 'timeError';
      if (!next.end) found.end = 'timeError';
    }
    if (next.quantity && !validQuantity(next.quantity)) found.quantity = 'quantityError';
    if (next.minPrice && !validPrice(next.minPrice)) found.minPrice = 'priceError';
    if (next.maxPrice && !validPrice(next.maxPrice)) found.maxPrice = 'priceError';
    if (!found.minPrice && !found.maxPrice && !validRange(next.minPrice, next.maxPrice)) found.maxPrice = 'rangeError';
    setState((s) => ({ ...s, errors: found }));
    const wrong = FIELDS.find((field) => found[field]);
    if (wrong) refs[wrong].current?.focus();
    else onSearch(next);
  };

  const marks = (field: Field, hint = '') => ({
    id: `search-${field}`,
    value: draft[field],
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': cn(errors[field] && `search-${field}-error`, hint) || undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => set({ [field]: e.target.value }),
  });
  const box = (field: Field, control: React.ReactNode, className?: string) => {
    const error = errors[field];
    return (
      <div className={cn('grid min-w-0 content-start gap-1.5', className)}>
        <label htmlFor={`search-${field}`} className="text-[15px] font-semibold">
          {t(`search.${field}`)}
        </label>
        {control}
        {error ? (
          <p id={`search-${field}-error`} className="text-sm font-medium text-destructive">
            {t(`search.${error}`, { first: longDate(today), last: longDate(last) })}
          </p>
        ) : null}
      </div>
    );
  };
  const input = (field: 'quantity' | 'minPrice' | 'maxPrice', mode: 'numeric' | 'decimal', className?: string) =>
    box(
      field,
      <input
        {...marks(field)}
        ref={refs[field]}
        inputMode={mode}
        autoComplete="off"
        placeholder={t(`search.${field}Hint`)}
        className={BOX}
      />,
      className,
    );
  const nextDay = periodOf({ ...draft, date: draft.date || today })?.nextDay ?? false;
  const time = (field: 'start' | 'end') =>
    box(
      field,
      <>
        <select {...marks(field, field === 'end' && nextDay ? 'search-next-day' : '')} ref={refs[field]} className={BOX}>
          <option value="">{t('search.anyTime')}</option>
          {HALF_HOURS.map((hour) => (
            <option key={hour} value={hour}>
              {hour}
            </option>
          ))}
        </select>
        {field === 'end' && nextDay ? (
          <p id="search-next-day" className="text-sm text-muted-foreground">
            {t('search.nextDay')}
          </p>
        ) : null}
      </>,
    );

  return (
    <form
      role="search"
      aria-label={t('search.title')}
      noValidate
      onSubmit={submit}
      className="grid grid-cols-2 gap-3 rounded-[28px] border bg-background p-4 shadow-card lg:grid-cols-4 lg:items-start lg:px-6"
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
      {box(
        'date',
        // Lo escrito se guarda tal cual: a medio escribir pasa por fechas que no valen, y se revisa al buscar.
        <input {...marks('date')} ref={refs.date} type="date" min={today} max={last} className={BOX} />,
        'col-span-2 lg:col-span-1',
      )}
      {time('start')}
      {time('end')}
      {input('quantity', 'numeric', 'col-span-2 lg:col-span-1')}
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
