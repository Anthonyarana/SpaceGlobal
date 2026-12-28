// R3 T420 y T424: los campos de un recurso según su clase (FR-002, FR-003, FR-033) y cómo pasan a lo que recibe el
// servidor. Una clase, una vez registrado el recurso, ya no se cambia.
import {
  hasUnits,
  isService,
  RESOURCE_KINDS,
  resourceInputSchema,
  type Resource,
  type ResourceKind,
} from '@spaceglobal/contracts';
import { useTranslation } from 'react-i18next';
import { RequiredMark } from '@/components/forms/required-mark';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';

export interface ResourceValues {
  /** Vacía mientras no se elige. */
  kind: ResourceKind | '';
  quantity: string;
  categoryCode: string;
  establishmentId: string;
  name: string;
  description: string;
  capacity: string;
  area: string;
  floor: string;
  features: Array<{ key: string; name: string; value: string }>;
}
export type ResourceField =
  | 'kind'
  | 'categoryCode'
  | 'establishmentId'
  | 'name'
  | 'description'
  | 'quantity'
  | 'capacity'
  | 'area'
  | 'floor'
  | 'feature';

export const EMPTY_RESOURCE: ResourceValues = {
  kind: 'SPACE',
  quantity: '',
  categoryCode: '',
  establishmentId: '',
  name: '',
  description: '',
  capacity: '',
  area: '',
  floor: '',
  features: [],
};

export const toValues = (r: Resource): ResourceValues => ({
  kind: r.kind,
  quantity: String(r.quantity ?? ''),
  categoryCode: r.categoryCode,
  establishmentId: r.establishment?.id ?? '',
  name: r.name,
  description: r.description,
  capacity: String(r.space?.capacity ?? ''),
  area: r.space?.areaM2 === undefined ? '' : String(r.space.areaM2),
  floor: r.space?.floor ?? '',
  features: (r.space?.features ?? []).map((f, i) => ({ key: `saved-${i}`, name: f.name, value: f.value ?? '' })),
});

// Sin adivinar: "1.000" puede ser mil o uno, así que se pide escribirlo de otra forma.
export const whole = (text: string) => (/^\s*\d+\s*$/.test(text) ? Number(text) : Number.NaN);
const decimal = (text: string) =>
  /^\s*\d+([.,]\d{1,2})?\s*$/.test(text) ? Number(text.replace(',', '.')) : Number.NaN;

/** Los datos del espacio como los espera el servidor; lo opcional vacío no se envía. */
const space = (v: ResourceValues) => ({
  capacity: whole(v.capacity),
  ...(v.area.trim() ? { areaM2: decimal(v.area) } : {}),
  ...(v.floor.trim() ? { floor: v.floor } : {}),
  features: v.features
    .filter((f) => f.name.trim() || f.value.trim())
    .map((f) => ({
      name: f.name,
      ...(f.value.trim() ? { value: f.value } : {}),
    })),
});

const FIELD_OF: Record<string, ResourceField> = {
  areaM2: 'area',
  features: 'feature',
};

/** Los mismos esquemas que usa el servidor. */
export function parseResource(id: string, values: ResourceValues) {
  const { kind, categoryCode, establishmentId, name, description } = values;
  const common = { id, categoryCode, establishmentId, name, description };
  const parsed = resourceInputSchema.safeParse(
    kind === 'SPACE'
      ? { ...common, kind, space: space(values) }
      : { ...common, kind: kind || 'EQUIPMENT', quantity: whole(values.quantity) },
  );
  if (parsed.success && kind) return { input: parsed.data, errors: [] as ResourceField[] };
  const errors = (parsed.success ? [] : parsed.error.issues).map((issue) => {
    const [first, second] = issue.path.map(String);
    const key = first === 'space' ? (second ?? 'capacity') : (first ?? 'name');
    return FIELD_OF[key] ?? (key as ResourceField);
  });
  return { input: null, errors: [...new Set<ResourceField>(kind ? errors : ['kind', ...errors])] };
}

/** Los campos que la persona cambió respecto de lo que había al abrir. */
export function changedFields(values: ResourceValues, opened: ResourceValues): Array<keyof ResourceValues> {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const pairs = (v: ResourceValues) => v.features.map((f) => [f.name, f.value]);
  return (Object.keys(values) as Array<keyof ResourceValues>).filter((key) =>
    key === 'features' ? !same(pairs(values), pairs(opened)) : !same(values[key], opened[key]),
  );
}

const SELECT =
  'h-[54px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base aria-invalid:border-destructive focus-visible:outline-2 focus-visible:outline-offset-2';

function Select({
  id,
  label,
  value,
  options,
  error,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources' });
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline">
        <label htmlFor={id} className="text-[15px] font-semibold">
          {label}
        </label>
        <RequiredMark />
      </div>
      <select
        id={id}
        required
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={SELECT}
      >
        <option value="">{t('choose')}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface ResourceFieldsProps {
  values: ResourceValues;
  errors: readonly ResourceField[];
  categories: Array<{ value: string; label: string }>;
  /** Solo al registrar lo que no es un espacio: la clase se elige. */
  chooseKind: boolean;
  /** Ya registrado: la cantidad de equipos y mobiliario no se cambia aquí. */
  registered: boolean;
  establishments: Array<{ value: string; label: string }>;
  onChange: (change: Partial<ResourceValues>) => void;
}

export function ResourceFields(props: ResourceFieldsProps) {
  const { values, errors, categories, establishments, chooseKind, registered, onChange } = props;
  const isSpace = values.kind === 'SPACE';
  const units = values.kind !== '' && hasUnits(values.kind);
  const service = values.kind !== '' && isService(values.kind);
  const { t } = useTranslation('companies', { keyPrefix: 'resources' });
  const error = (field: ResourceField) => (errors.includes(field) ? t(`errors.${field}`) : undefined);
  const feature = (key: string, change: { name?: string; value?: string }) =>
    onChange({
      features: values.features.map((f) => (f.key === key ? { ...f, ...change } : f)),
    });
  return (
    <>
      {chooseKind ? (
        <Select
          id="kind"
          label={t('kind')}
          value={values.kind}
          options={RESOURCE_KINDS.filter((k) => k !== 'SPACE').map((k) => ({ value: k, label: t(`kinds.${k}`) }))}
          error={error('kind')}
          // El tipo depende de la clase.
          onChange={(kind) => onChange({ kind: kind as ResourceKind, categoryCode: '' })}
        />
      ) : null}
      <Select
        id="categoryCode"
        label={t(isSpace ? 'category' : 'type')}
        value={values.categoryCode}
        options={categories}
        error={error('categoryCode')}
        onChange={(categoryCode) => onChange({ categoryCode })}
      />
      <Select
        id="establishmentId"
        label={t('establishment')}
        value={values.establishmentId}
        options={establishments}
        error={error('establishmentId')}
        onChange={(establishmentId) => onChange({ establishmentId })}
      />
      <TextField
        id="name"
        label={t('name')}
        required
        autoComplete="off"
        {...(service ? { hint: t('serviceNameHint') } : {})}
        value={values.name}
        onChange={(e) => onChange({ name: e.target.value })}
        error={error('name')}
      />
      <div className="grid gap-1.5">
        <div className="flex items-baseline">
          <label htmlFor="description" className="text-[15px] font-semibold">
            {t('description')}
          </label>
          <RequiredMark />
        </div>
        <textarea
          id="description"
          required
          rows={4}
          value={values.description}
          aria-invalid={errors.includes('description') ? true : undefined}
          aria-describedby={errors.includes('description') ? 'description-error' : undefined}
          onChange={(e) => onChange({ description: e.target.value })}
          className="w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-destructive"
        />
        {errors.includes('description') ? (
          <p id="description-error" className="text-sm font-medium text-destructive">
            {t('errors.description')}
          </p>
        ) : null}
      </div>
      {!isSpace && values.kind !== '' && registered && units ? (
        <p className="rounded-md bg-soft p-3 text-sm">{t('quantityFixed', { quantity: values.quantity })}</p>
      ) : null}
      {!isSpace && !(registered && units) ? (
        <TextField
          id="quantity"
          label={t(service ? 'simultaneous' : 'quantity')}
          required
          inputMode="numeric"
          {...(units ? { hint: t('quantityHint') } : {})}
          value={values.quantity}
          onChange={(e) => onChange({ quantity: e.target.value })}
          error={error('quantity')}
        />
      ) : null}
      {isSpace ? (
        <>
          <TextField
            id="capacity"
            label={t('capacity')}
            required
            inputMode="numeric"
            value={values.capacity}
            onChange={(e) => onChange({ capacity: e.target.value })}
            error={error('capacity')}
          />
          <TextField
            id="area"
            label={t('area')}
            inputMode="decimal"
            value={values.area}
            onChange={(e) => onChange({ area: e.target.value })}
            error={error('area')}
          />
          <TextField
            id="floor"
            label={t('floor')}
            value={values.floor}
            onChange={(e) => onChange({ floor: e.target.value })}
            error={error('floor')}
          />
          <fieldset className="grid min-w-0 gap-3">
            <legend className="mb-2 text-[15px] font-semibold">{t('features')}</legend>
            {values.features.map((f, i) => (
              <div key={f.key} className="grid gap-2 rounded-lg border p-3">
                <TextField
                  id={`feature-${f.key}`}
                  label={t('featureName', { n: i + 1 })}
                  value={f.name}
                  // Al agregar una fila, se escribe en ella.
                  autoFocus={!f.key.startsWith('saved-')}
                  onChange={(e) => feature(f.key, { name: e.target.value })}
                />
                <TextField
                  id={`value-${f.key}`}
                  label={t('featureValue', { n: i + 1 })}
                  value={f.value}
                  onChange={(e) => feature(f.key, { value: e.target.value })}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="justify-self-start"
                  onClick={() => {
                    onChange({
                      features: values.features.filter((other) => other.key !== f.key),
                    });
                    document.getElementById('add-feature')?.focus();
                  }}
                >
                  {t('removeFeature', { n: i + 1 })}
                </Button>
              </div>
            ))}
            {errors.includes('feature') ? (
              <p id="feature" tabIndex={-1} className="text-sm font-medium text-destructive">
                {t('errors.feature')}
              </p>
            ) : null}
            {values.features.length < 20 ? (
              <Button
                id="add-feature"
                type="button"
                variant="outline"
                className="justify-self-start"
                onClick={() =>
                  onChange({
                    features: [...values.features, { key: crypto.randomUUID(), name: '', value: '' }],
                  })
                }
              >
                {t('addFeature')}
              </Button>
            ) : null}
          </fieldset>
        </>
      ) : null}
    </>
  );
}
