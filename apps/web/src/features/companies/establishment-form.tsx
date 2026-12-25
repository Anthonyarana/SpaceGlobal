// R2 T189: formulario de un establecimiento. Al elegir la provincia se propone su zona horaria, que se puede cambiar
// entre las del país (FR-025, FR-026; historia 3, escenarios 2 a 4).
import { zodResolver } from '@hookform/resolvers/zod';
import {
  addressSchema,
  CompanyProblemCode,
  type Establishment,
  type EstablishmentInput,
  establishmentNameSchema,
} from '@spaceglobal/contracts';
import { geo } from '@spaceglobal/geo';
import { useEffect, useRef, useState } from 'react';
import { useController, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { zodCodeMap } from '@/components/forms/form-errors';
import { RequiredMark } from '@/components/forms/required-mark';
import { TextField } from '@/components/forms/text-field';
import { Button } from '@/components/ui/button';
import type { ApiError } from '@/features/account/api';
import { LocationFields, type LocationValue } from '@/features/location/location-fields';

const formSchema = z.object({
  name: establishmentNameSchema,
  country: z.string().min(1),
  division: z.string().min(1),
  city: z.string().min(1),
  address: addressSchema,
  timeZone: z.string().min(1),
});
type FormValues = z.input<typeof formSchema>;

export interface EstablishmentFormProps {
  /** Con un establecimiento se corrige; sin él se registra. */
  establishment?: Establishment | undefined;
  country?: string | undefined;
  onSubmit: (input: EstablishmentInput) => Promise<void>;
  onCancel: () => void;
  labelledBy: string;
}

export function EstablishmentForm({ establishment, country, onSubmit, onCancel, labelledBy }: EstablishmentFormProps) {
  const { t } = useTranslation(['companies', 'location']);
  const [serverError, setServerError] = useState<ApiError | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const initialCountry = establishment?.location.country ?? country ?? '';
  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema, { error: zodCodeMap }),
    defaultValues: {
      name: establishment?.name ?? '',
      country: initialCountry,
      division: establishment?.location.division ?? '',
      city: establishment?.location.city ?? '',
      address: establishment?.address ?? '',
      timeZone: establishment?.timeZone ?? '',
    },
  });

  const countryField = useController({ control, name: 'country' }).field;
  const divisionField = useController({ control, name: 'division' }).field;
  const cityField = useController({ control, name: 'city' }).field;
  const location: LocationValue = { country: countryField.value, division: divisionField.value, city: cityField.value };
  const zones = geo.timeZones(location.country);

  useEffect(() => setFocus('name'), [setFocus]);
  useEffect(() => {
    if (serverError) alertRef.current?.focus();
  }, [serverError]);

  const submit = handleSubmit(async (data) => {
    setServerError(null);
    try {
      await onSubmit({
        name: data.name.trim(),
        location: { country: data.country, division: data.division, city: data.city },
        address: data.address.trim(),
        timeZone: data.timeZone,
      });
    } catch (error) {
      setServerError(error as ApiError);
    }
  });

  return (
    <form
      noValidate
      aria-labelledby={labelledBy}
      onSubmit={(event) => void submit(event)}
      className="grid grid-cols-1 gap-5 rounded-xl border bg-background p-4 sm:p-6"
    >
      <p className="text-sm text-muted-foreground">{t('form.intro')}</p>
      <div ref={alertRef} tabIndex={-1} className="outline-none empty:hidden">
        {serverError ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(
              serverError.code === CompanyProblemCode.VERSION_CONFLICT
                ? 'establishments.conflict'
                : 'problems.unavailable',
            )}
          </div>
        ) : null}
      </div>
      <TextField
        id="name"
        label={t('establishments.name')}
        required
        autoComplete="off"
        error={errors.name ? t('establishments.errors.name') : undefined}
        {...register('name')}
      />
      <LocationFields
        required
        value={location}
        onChange={(next) => {
          if (next.division !== location.division) {
            setValue('timeZone', geo.proposedTimeZone(next.country, next.division) ?? '');
          }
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
        error={errors.address ? t('errors.address.default') : undefined}
        {...register('address')}
      />
      <div className="grid grid-cols-1 gap-1.5">
        <div className="flex items-baseline">
          <label htmlFor="timeZone" className="text-sm font-medium">
            {t('establishments.timeZone')}
          </label>
          <RequiredMark />
        </div>
        <p id="timeZone-hint" className="text-sm text-muted-foreground">
          {t('establishments.timeZoneHint')}
        </p>
        <select
          id="timeZone"
          required
          aria-invalid={errors.timeZone ? true : undefined}
          aria-describedby={errors.timeZone ? 'timeZone-hint timeZone-error' : 'timeZone-hint'}
          className="h-12 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-destructive"
          {...register('timeZone')}
        >
          <option value="">{t('form.choose')}</option>
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {t(`establishments.zones.${zone}` as 'establishments.zones.America/Guayaquil', { defaultValue: zone })}
            </option>
          ))}
        </select>
        {errors.timeZone ? (
          <p id="timeZone-error" className="text-sm font-medium text-destructive">
            {t('establishments.errors.timeZone')}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? t('form.saving') : t(establishment ? 'form.save' : 'establishments.submit')}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('form.cancel')}
        </Button>
      </div>
    </form>
  );
}
