// R2 T189: formulario de un establecimiento. Al elegir la provincia se propone su zona horaria, que se puede cambiar
// entre las del país (FR-025, FR-026; historia 3, escenarios 2 a 4).
import { zodResolver } from '@hookform/resolvers/zod';
import {
  addressSchema,
  CompanyProblemCode,
  type Establishment,
  type EstablishmentInput,
  establishmentNameSchema,
  ReservationProblemCode,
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
import { BookedList, blockingOf } from '@/features/catalog/booked-list';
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
type Field = keyof FormValues;
const FIELDS: readonly Field[] = ['name', 'country', 'division', 'city', 'address', 'timeZone'];
/** Van juntos: la zona horaria se propone según la provincia. */
const PLACE: readonly Field[] = ['country', 'division', 'city', 'timeZone'];

const toForm = (e: Establishment): FormValues => ({
  name: e.name,
  country: e.location.country,
  division: e.location.division,
  city: e.location.city,
  address: e.address,
  timeZone: e.timeZone,
});

export interface EstablishmentFormProps {
  /** Con un establecimiento se corrige; sin él se registra. */
  establishment?: Establishment | undefined;
  country?: string | undefined;
  /** `changed` trae solo lo que la persona cambió: al corregir no se reenvía lo demás, que otra pudo cambiar. */
  onSubmit: (input: EstablishmentInput, changed: Partial<EstablishmentInput>) => Promise<void>;
  onCancel: () => void;
  labelledBy: string;
}

export function EstablishmentForm({ establishment, country, onSubmit, onCancel, labelledBy }: EstablishmentFormProps) {
  const { t } = useTranslation(['companies', 'location']);
  const [serverError, setServerError] = useState<ApiError | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    getValues,
    reset,
    control,
    formState: { errors, dirtyFields, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema, { error: zodCodeMap }),
    defaultValues: establishment
      ? toForm(establishment)
      : { name: '', country: country ?? '', division: '', city: '', address: '', timeZone: '' },
  });

  const countryField = useController({ control, name: 'country' }).field;
  const divisionField = useController({ control, name: 'division' }).field;
  const cityField = useController({ control, name: 'city' }).field;
  const location: LocationValue = { country: countryField.value, division: divisionField.value, city: cityField.value };
  const zones = geo.timeZones(location.country);

  useEffect(() => setFocus('name'), [setFocus]);

  // Si cambió en otra ventana, lo que la persona no tocó pasa a los valores actuales y se conserva lo que escribió
  // (igual que en el formulario del negocio).
  const shownVersion = useRef(establishment?.version);
  useEffect(() => {
    if (!establishment || establishment.version === shownVersion.current) return;
    shownVersion.current = establishment.version;
    const written = getValues();
    const touched = (field: Field) => dirtyFields[field] === true;
    const keep = FIELDS.filter((field) => (PLACE.includes(field) ? PLACE.some(touched) : touched(field)));
    reset(toForm(establishment));
    for (const field of keep) setValue(field, written[field], { shouldDirty: true });
  }, [establishment, dirtyFields, getValues, reset, setValue]);

  useEffect(() => {
    if (serverError) alertRef.current?.focus();
  }, [serverError]);

  const blocked = serverError?.code === ReservationProblemCode.BOOKED ? blockingOf(serverError) : null;

  const submit = handleSubmit(async (data) => {
    setServerError(null);
    try {
      const input: EstablishmentInput = {
        name: data.name.trim(),
        location: { country: data.country, division: data.division, city: data.city },
        address: data.address.trim(),
        timeZone: data.timeZone,
      };
      await onSubmit(input, {
        ...(dirtyFields.name ? { name: input.name } : {}),
        ...(dirtyFields.country || dirtyFields.division || dirtyFields.city ? { location: input.location } : {}),
        ...(dirtyFields.address ? { address: input.address } : {}),
        ...(dirtyFields.timeZone ? { timeZone: input.timeZone } : {}),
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
                : serverError.code === ReservationProblemCode.BOOKED
                  ? 'establishments.booked'
                  : serverError.code === ReservationProblemCode.CHANGE_UNCHECKED
                    ? 'establishments.unchecked'
                    : 'problems.unavailable',
            )}
            {blocked ? <BookedList blocking={blocked} /> : null}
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
            setValue('timeZone', geo.proposedTimeZone(next.country, next.division) ?? '', { shouldDirty: true });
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
          <label htmlFor="timeZone" className="text-[15px] font-semibold">
            {t('establishments.timeZone')}
          </label>
          <RequiredMark />
        </div>
        <p id="timeZone-hint" className="text-sm text-muted-foreground">
          {t('establishments.timeZoneHint')}
        </p>
        <div className="relative">
          <select
            id="timeZone"
            defaultValue={establishment?.timeZone ?? ''}
            required
            aria-invalid={errors.timeZone ? true : undefined}
            aria-describedby={errors.timeZone ? 'timeZone-hint timeZone-error' : 'timeZone-hint'}
            className="h-[54px] w-full min-w-0 appearance-none rounded-lg border border-input bg-background pr-10 pl-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-destructive"
            {...register('timeZone')}
          >
            <option value="">{t('form.choose')}</option>
            {zones.map((zone) => (
              <option key={zone} value={zone}>
                {t(`establishments.zones.${zone}` as 'establishments.zones.America/Guayaquil', { defaultValue: zone })}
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
