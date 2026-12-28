// R2 T178: formulario de un negocio, para registrarlo y para corregirlo. Valida con las mismas reglas que el
// servidor (FR-011, FR-012) y muestra cada error junto a su campo. Al corregir envía solo lo que cambió.
import { zodResolver } from '@hookform/resolvers/zod';
import {
  addressSchema,
  type Company,
  type CompanyInput,
  CompanyProblemCode,
  legalNameSchema,
  normalizeTaxId,
  TAXPAYER_TYPES,
  taxIdProblem,
  taxpayerTypeSchema,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { type FieldPath, useController, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { zodCodeMap } from '@/components/forms/form-errors';
import { RequiredMark } from '@/components/forms/required-mark';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import type { ApiError } from '@/features/account/api';
import { LocationFields, type LocationValue } from '@/features/location/location-fields';
import { cn } from '@/lib/utils';

const formSchema = z
  .object({
    legalName: legalNameSchema,
    taxpayerType: taxpayerTypeSchema,
    // La longitud se avisa aunque falten otros campos; el resto depende del tipo de contribuyente.
    taxId: z
      .string()
      .trim()
      .min(1)
      .refine((v) => normalizeTaxId(v).length === 13, { error: 'TAX_ID_LENGTH' }),
    country: z.string().min(1),
    division: z.string().min(1),
    city: z.string().min(1),
    address: addressSchema,
  })
  .superRefine((v, ctx) => {
    const code = taxIdProblem(v.taxpayerType, v.taxId);
    if (code) ctx.addIssue({ code: 'custom', path: ['taxId'], message: code });
  });

type FormValues = z.input<typeof formSchema>;
type Field = FieldPath<FormValues>;
const FIELDS: readonly Field[] = ['legalName', 'taxpayerType', 'taxId', 'country', 'division', 'city', 'address'];

const PLACE: readonly Field[] = ['country', 'division', 'city'];

const toForm = (c: Company): FormValues => ({
  legalName: c.legalName,
  taxpayerType: c.taxpayerType,
  taxId: c.taxId,
  country: c.location.country,
  division: c.location.division,
  city: c.location.city,
  address: c.address,
});

const toInput = (v: CompanyFormData): CompanyInput => ({
  legalName: v.legalName,
  taxpayerType: v.taxpayerType,
  taxId: v.taxId,
  location: { country: v.country, division: v.division, city: v.city },
  address: v.address,
});
type CompanyFormData = z.output<typeof formSchema>;

export interface CompanyFormProps {
  /** Con un negocio se corrige; sin él se registra. */
  company?: Company | undefined;
  country?: string | undefined;
  submitLabel: string;
  onSubmit: (input: CompanyInput, changed: Partial<CompanyInput>) => Promise<void>;
  onCancel: () => void;
  labelledBy: string;
}

export function CompanyForm({ company, country, submitLabel, onSubmit, onCancel, labelledBy }: CompanyFormProps) {
  const { t } = useTranslation(['companies', 'location']);
  const [serverError, setServerError] = useState<ApiError | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    setValue,
    getValues,
    reset,
    control,
    formState: { errors, dirtyFields, isSubmitting },
  } = useForm<FormValues, unknown, CompanyFormData>({
    resolver: zodResolver(formSchema, { error: zodCodeMap }),
    defaultValues: company
      ? toForm(company)
      : {
          legalName: '',
          taxpayerType: '' as never,
          taxId: '',
          country: country ?? '',
          division: '',
          city: '',
          address: '',
        },
    shouldFocusError: true,
  });

  const countryField = useController({ control, name: 'country' }).field;
  const divisionField = useController({ control, name: 'division' }).field;
  const cityField = useController({ control, name: 'city' }).field;
  const location: LocationValue = { country: countryField.value, division: divisionField.value, city: cityField.value };

  // Si el negocio cambió en otra ventana, los campos que la persona no tocó pasan a los valores actuales y se conserva
  // lo que escribió (igual que en "Mi cuenta"). País, provincia y ciudad van juntos para no mezclar dos lugares.
  const shownVersion = useRef(company?.version);
  useEffect(() => {
    if (!company || company.version === shownVersion.current) return;
    shownVersion.current = company.version;
    const written = getValues();
    const touched = (field: Field) => dirtyFields[field] === true;
    const keep = FIELDS.filter((field) => (PLACE.includes(field) ? PLACE.some(touched) : touched(field)));
    reset(toForm(company));
    for (const field of keep) setValue(field, written[field], { shouldDirty: true });
  }, [company, dirtyFields, getValues, reset, setValue]);

  useEffect(() => {
    if (serverError) alertRef.current?.focus();
  }, [serverError]);

  const message = (field: 'legalName' | 'taxpayerType' | 'taxId' | 'address') => {
    const error = errors[field];
    if (!error) return undefined;
    return t([`errors.${field}.${error.message}`, `errors.${field}.default`]);
  };

  const problemText = (error: ApiError) => {
    switch (error.code) {
      case CompanyProblemCode.TAX_ID_ALREADY_REGISTERED:
        return t('problems.taken');
      case CompanyProblemCode.VERSION_CONFLICT:
        return t('problems.conflict');
      case CompanyProblemCode.FORBIDDEN_ROLE:
        return t('problems.forbidden');
      case 'TOO_MANY_REQUESTS':
        return t('problems.limit', { count: Math.max(1, Math.ceil((error.retryAfterSeconds ?? 3600) / 3600)) });
      default:
        return t('problems.unavailable');
    }
  };

  const onValid = async (data: CompanyFormData) => {
    setServerError(null);
    const input = toInput(data);
    const changed: Partial<CompanyInput> = {
      ...(dirtyFields.legalName ? { legalName: input.legalName } : {}),
      ...(dirtyFields.taxpayerType ? { taxpayerType: input.taxpayerType } : {}),
      ...(dirtyFields.taxId ? { taxId: input.taxId } : {}),
      ...(dirtyFields.country || dirtyFields.division || dirtyFields.city ? { location: input.location } : {}),
      ...(dirtyFields.address ? { address: input.address } : {}),
    };
    try {
      await onSubmit(input, changed);
    } catch (error) {
      const apiError = error as ApiError;
      const fieldErrors = (apiError.problem?.errors ?? [])
        .map((e) => ({ code: e.code, field: e.field.replace(/^location\./, '') as Field }))
        .filter((e) => FIELDS.includes(e.field));
      if (fieldErrors.length > 0) {
        for (const e of fieldErrors) setError(e.field, { type: 'server', message: e.code });
        setFocus(fieldErrors[0]?.field as Field);
      } else {
        setServerError(apiError);
      }
    }
  };

  const typeError = message('taxpayerType');

  return (
    <form
      noValidate
      aria-labelledby={labelledBy}
      onSubmit={(event) => void handleSubmit(onValid)(event)}
      className="grid grid-cols-1 gap-5 rounded-xl border bg-background p-4 sm:p-6"
    >
      <p className="text-sm text-muted-foreground">{t('form.intro')}</p>
      <div ref={alertRef} tabIndex={-1} className="outline-none empty:hidden">
        {serverError ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {problemText(serverError)}
          </div>
        ) : null}
      </div>
      <TextField
        id="legalName"
        label={t('form.legalName')}
        autoComplete="organization"
        required
        error={message('legalName')}
        {...register('legalName')}
      />
      <div className="grid gap-1.5">
        <div className="flex items-baseline">
          <label htmlFor="taxpayerType" className="text-[15px] font-semibold">
            {t('form.taxpayerType')}
          </label>
          <RequiredMark />
        </div>
        <div className="relative">
          <select
            id="taxpayerType"
            required
            defaultValue={company?.taxpayerType ?? ''}
            aria-invalid={typeError ? true : undefined}
            aria-describedby={typeError ? 'taxpayerType-error' : undefined}
            className={cn(
              'h-[54px] w-full appearance-none rounded-lg border border-input bg-background pr-10 pl-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2',
              typeError && 'border-destructive',
            )}
            {...register('taxpayerType')}
          >
            <option value="">{t('form.choose')}</option>
            {TAXPAYER_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`types.${type}`)}
              </option>
            ))}
          </select>
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="pointer-events-none absolute top-4 right-3 size-4 fill-none stroke-current stroke-2"
          >
            <path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {typeError ? (
          <p id="taxpayerType-error" className="text-sm font-medium text-destructive">
            {typeError}
          </p>
        ) : null}
      </div>
      <TextField
        id="taxId"
        label={t('form.taxId')}
        hint={t('form.taxIdHint')}
        inputMode="numeric"
        autoComplete="off"
        required
        error={message('taxId')}
        {...register('taxId')}
      />
      <LocationFields
        required
        value={location}
        onChange={(next) => {
          countryField.onChange(next.country);
          divisionField.onChange(next.division);
          cityField.onChange(next.city);
        }}
        errors={{
          country: errors.country ? t('location:errors.country') : undefined,
          division: errors.division ? t('location:errors.division') : undefined,
          city: errors.city ? t('location:errors.city') : undefined,
        }}
        refs={{ country: countryField.ref, division: divisionField.ref, city: cityField.ref }}
      />
      <TextField
        id="address"
        label={t('form.address')}
        hint={t('form.addressHint')}
        autoComplete="street-address"
        required
        error={message('address')}
        {...register('address')}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting} aria-disabled={isSubmitting}>
          {isSubmitting ? t('form.saving') : submitLabel}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('form.cancel')}
        </Button>
      </div>
    </form>
  );
}
