// R2 T153: país, provincia y ciudad como listas dependientes (FR-002 a FR-005, FR-035, FR-036). Los nombres y los
// códigos salen de @spaceglobal/geo; lo que se guarda es siempre el código. Cambiar una elección vacía las de abajo.
import { cityLabel, geo, type GeoCatalog } from '@spaceglobal/geo';
import { useTranslation } from 'react-i18next';
import { type Option, SearchSelect } from './search-select';

export interface LocationValue {
  country: string;
  division: string;
  city: string;
}

export const EMPTY_LOCATION: LocationValue = { country: '', division: '', city: '' };

/** Orden alfabético en español; el catálogo viene por código oficial. */
const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
const byName = <T extends { name: string }>(items: readonly T[]): T[] =>
  [...items].sort((a, b) => collator.compare(a.name, b.name));

export interface LocationFieldsProps {
  value: LocationValue;
  onChange: (next: LocationValue) => void;
  errors?: { country?: string | undefined; division?: string | undefined; city?: string | undefined };
  refs?: { country?: React.Ref<HTMLButtonElement>; division?: React.Ref<HTMLButtonElement>; city?: React.Ref<HTMLButtonElement> };
  catalog?: GeoCatalog;
  /** Un negocio necesita provincia y ciudad; para una persona son opcionales. */
  required?: boolean;
  /** Para filtrar una lista: ningún campo es obligatorio y vacío quiere decir "todos". */
  filter?: boolean;
}

export function useLocationNames(catalog: GeoCatalog = geo) {
  const { t } = useTranslation('location');
  const countryName = (code: string) => t(`country.${code}` as 'country.EC', { defaultValue: code });
  const divisionLabel = (code: string) => {
    const key = catalog.country(code)?.divisionKey ?? 'provincia';
    return t(`division.${key}.label` as 'division.provincia.label');
  };
  /** "Cayambe, Pichincha, Ecuador". Un código que ya no está en el catálogo se omite. */
  const placeName = ({ country, division, city }: LocationValue) => {
    const town = catalog.city(country, division, city);
    return [town ? cityLabel(town).primary : null, catalog.division(country, division)?.name, countryName(country)]
      .filter(Boolean)
      .join(', ');
  };
  return { countryName, divisionLabel, placeName };
}

export function LocationFields({ value, onChange, errors, refs, catalog = geo, required = false, filter = false }: LocationFieldsProps) {
  const { t } = useTranslation('location');
  const { countryName, divisionLabel } = useLocationNames(catalog);
  const divisionKey = (catalog.country(value.country)?.divisionKey ?? 'provincia') as 'provincia';

  const countries = byName(catalog.enabledCountries().map((c) => ({ code: c.code, name: countryName(c.code) })));
  const divisions = byName(catalog.divisions(value.country));
  const cities = value.division ? byName(catalog.cities(value.country, value.division)) : [];

  const plain = required || filter;
  const clear = filter ? t('all') : required ? undefined : t('clear');
  const toOption = (o: { code: string; name: string }): Option => ({ value: o.code, label: o.name });
  const toCityOption = (c: (typeof cities)[number]): Option => {
    const { primary, secondary } = cityLabel(c);
    return { value: c.code, label: primary, secondary };
  };

  return (
    <>
      <SearchSelect
        id="country"
        label={t('countryLabel')}
        required={!filter}
        value={value.country}
        options={countries.map(toOption)}
        filter={(q) => catalog.search(countries, q).map(toOption)}
        onSelect={(country) => {
          if (country !== value.country) onChange({ country, division: '', city: '' });
        }}
        placeholder={filter ? t('all') : t('countryPlaceholder')}
        searchLabel={t('countrySearch')}
        emptyText={t('noResults')}
        clearLabel={filter ? t('all') : undefined}
        error={errors?.country}
        buttonRef={refs?.country}
      />
      <div className="grid grid-cols-1 items-start gap-5 sm:grid-cols-2">
        <SearchSelect
          id="division"
          label={plain ? divisionLabel(value.country) : t('optional', { label: divisionLabel(value.country) })}
          required={required}
          value={value.division}
          options={divisions.map(toOption)}
          filter={(q) => catalog.search(divisions, q).map(toOption)}
          onSelect={(division) => {
            if (division !== value.division) onChange({ ...value, division, city: '' });
          }}
          placeholder={filter ? t('all') : t(`division.${divisionKey}.placeholder`)}
          searchLabel={t(`division.${divisionKey}.search`)}
          emptyText={t('noResults')}
          clearLabel={clear}
          disabled={!value.country}
          error={errors?.division}
          buttonRef={refs?.division}
        />
        <SearchSelect
          id="city"
          label={plain ? t('cityLabel') : t('optional', { label: t('cityLabel') })}
          required={required}
          value={value.city}
          options={cities.map(toCityOption)}
          filter={(q) => catalog.search(cities, q).map(toCityOption)}
          onSelect={(city) => onChange({ ...value, city })}
          placeholder={filter ? t('all') : t('cityPlaceholder')}
          searchLabel={t('citySearch')}
          emptyText={t('noResults')}
          clearLabel={clear}
          disabled={!value.division}
          error={errors?.city}
          buttonRef={refs?.city}
        />
      </div>
    </>
  );
}

/** De los valores del formulario (vacío = sin elegir) al cuerpo de la petición. */
export const toPersonLocation = (v: LocationValue) => ({
  country: v.country,
  division: v.division || null,
  city: v.city || null,
});
