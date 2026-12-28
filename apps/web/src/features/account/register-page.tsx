// T048: pantalla /registro (historia 1; FR-001 a FR-006, FR-028, FR-029, FR-030).
// - Los mismos esquemas Zod del servidor validan el formulario (research.md §2); el servidor vuelve a validar.
// - Al marcar la aceptación se abre una ventana con los términos y el aviso de privacidad; la casilla queda marcada solo
//   con "Acepto", al final del texto (FR-005, FR-006).
// - Si algo falla, se conserva lo escrito excepto la contraseña (escenario 4) y el foco va al primer error.
// - Si los textos legales cambiaron (409 LEGAL_DOCUMENT_NOT_CURRENT), se vuelven a cargar en la misma página, se
//   desmarca la aceptación: al marcarla otra vez se muestran los textos nuevos.
// - Los campos obligatorios llevan un asterisco visible, explicado en la introducción, y el atributo `required`.
// - Accesible con teclado y lector de pantalla: etiquetas, errores asociados y avisos con role="alert".
import { zodResolver } from '@hookform/resolvers/zod';
import {
  AccountProblemCode,
  emailSchema,
  fullNameSchema,
  type LegalDocument,
  newPasswordSchema,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { type FieldPath, useController, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { LocationFields, type LocationValue, toPersonLocation } from '@/features/location/location-fields';
import { afterAccountStep } from '@/features/invitations/pending-invitation';
import { type ApiError, useCreateAccount, useLegalDocuments } from './api';
import { fieldMessage, zodCodeMap } from '@/components/forms/form-errors';
import { PasswordField } from '@/components/forms/password-field';
import { WELCOME_PATH } from './require-session';
import { RequiredMark } from '@/components/forms/required-mark';
import { TermsDialog } from './terms-dialog';
import { TextField } from '@/components/forms/text-field';

const formSchema = z.object({
  fullName: fullNameSchema,
  email: emailSchema,
  // El teléfono es opcional: vacío equivale a no darlo. Se quitan los espacios que la persona escriba.
  phone: z
    .string()
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.union([z.literal(''), z.string().regex(/^\+[1-9]\d{7,14}$/)])),
  // Las listas solo entregan códigos del catálogo; vacío es "sin elegir".
  country: z.string().min(1),
  division: z.string(),
  city: z.string(),
  password: newPasswordSchema,
  isAdult: z.literal(true),
  acceptTerms: z.literal(true),
});
type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;
type FieldName = FieldPath<FormInput>;

const FORM_FIELDS: readonly FieldName[] = ['fullName', 'email', 'phone', 'country', 'division', 'city', 'password', 'isAdult', 'acceptTerms'];

function Checkbox({
  id,
  label,
  hint,
  error,
  ...props
}: React.ComponentProps<'input'> & { id: string; label: string; hint?: string; error?: string | undefined }) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return (
    <div className="grid gap-1">
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className="size-6 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
          {...props}
        />
        <label htmlFor={id}>
          {label}
        </label>
        {props.required ? <RequiredMark /> : null}
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="pl-9 text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="pl-9 text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ServerAlert({ error }: { error: ApiError }) {
  const { t } = useTranslation('account');
  let content: React.ReactNode;
  switch (error.code) {
    case AccountProblemCode.EMAIL_ALREADY_REGISTERED:
      content = (
        <>
          {t('register.emailTaken')}{' '}
          <Link to="/entrar" className="font-medium text-primary underline underline-offset-4">
            {t('register.goToLogin')}
          </Link>
        </>
      );
      break;
    case AccountProblemCode.LEGAL_DOCUMENT_NOT_CURRENT:
      content = t('register.legalChanged');
      break;
    case 'TOO_MANY_REQUESTS':
      content = t('register.tooManyAttempts', { minutes: Math.max(1, Math.ceil((error.retryAfterSeconds ?? 60) / 60)) });
      break;
    case 'SERVICE_UNAVAILABLE':
    case 'NETWORK_ERROR':
      content = t('register.unavailable');
      break;
    default:
      content = error.status >= 500 ? t('register.unavailable') : t('register.unexpected');
  }
  return (
    <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
      {content}
    </div>
  );
}

function RegisterForm({
  terms,
  privacy,
  reloadLegal,
}: {
  terms: LegalDocument;
  privacy: LegalDocument;
  reloadLegal: () => Promise<unknown>;
}) {
  const { t } = useTranslation('account');
  const navigate = useNavigate();
  const createAccount = useCreateAccount();
  const [serverError, setServerError] = useState<ApiError | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  // Lo que se mostró y se aceptó. Si los textos se actualizan después, se envía esto y el servidor pide aceptar de nuevo.
  const [accepted, setAccepted] = useState({ terms: '', privacy: '' });

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(formSchema, { error: zodCodeMap }),
    defaultValues: { fullName: '', email: '', phone: '', country: '', division: '', city: '', password: '', isAdult: false as never, acceptTerms: false as never },
    shouldFocusError: true,
  });

  const country = useController({ control, name: 'country' }).field;
  const division = useController({ control, name: 'division' }).field;
  const city = useController({ control, name: 'city' }).field;
  const {
    field: { ref: termsRef, value: termsAccepted, onChange: setTermsAccepted, onBlur: onTermsBlur },
  } = useController({ control, name: 'acceptTerms' });
  const location: LocationValue = { country: country.value, division: division.value, city: city.value };
  const changeLocation = (next: LocationValue) => {
    country.onChange(next.country);
    division.onChange(next.division);
    city.onChange(next.city);
  };

  useEffect(() => {
    if (serverError) alertRef.current?.focus();
  }, [serverError]);

  const message = (field: FieldName) => {
    const error = errors[field];
    return error ? fieldMessage(t, field, error.message) : undefined;
  };

  // Escenario 4: si no se crea la cuenta, se borra solo la contraseña.
  const clearPassword = () => setValue('password', '', { shouldDirty: false, shouldValidate: false });

  const onValid = async (data: FormOutput) => {
    setServerError(null);
    try {
      await createAccount.mutateAsync({
        fullName: data.fullName,
        email: data.email,
        password: data.password,
        phone: data.phone === '' ? null : data.phone,
        isAdult: true,
        termsDocumentId: accepted.terms,
        privacyDocumentId: accepted.privacy,
        location: toPersonLocation(data),
      });
      await navigate(afterAccountStep(WELCOME_PATH), { replace: true });
    } catch (error) {
      clearPassword();
      const apiError = error as ApiError;
      const fieldErrors = (apiError.problem?.errors ?? [])
        // El servidor nombra "location.city"; el formulario, "city".
        .map((e) => ({ ...e, field: e.field.replace(/^location\./, '') }))
        .filter((e) => FORM_FIELDS.includes(e.field as FieldName));
      if (['VALIDATION_FAILED', 'LOCATION_INVALID'].includes(apiError.code) && fieldErrors.length > 0) {
        for (const e of fieldErrors) setError(e.field as FieldName, { type: 'server', message: e.code });
        setFocus(fieldErrors[0]?.field as FieldName);
      } else {
        setServerError(apiError);
        if (apiError.code === AccountProblemCode.LEGAL_DOCUMENT_NOT_CURRENT) {
          // Lo aceptado ya no rige: hay que leer y aceptar la versión nueva. Se conserva el resto de lo escrito.
          setValue('acceptTerms', false as never, { shouldDirty: false, shouldValidate: false });
          await reloadLegal();
        }
      }
    }
  };

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(onValid, clearPassword)(event)}
      className="grid gap-5"
      aria-describedby="register-intro"
    >
      <div ref={alertRef} tabIndex={-1} className="outline-none empty:hidden">
        {serverError ? <ServerAlert error={serverError} /> : null}
      </div>

      <TextField
        id="fullName"
        label={t('register.fullName')}
        autoComplete="name"
        required
        error={message('fullName')}
        {...register('fullName')}
      />
      <TextField
        id="email"
        type="email"
        label={t('register.email')}
        autoComplete="email"
        inputMode="email"
        autoCapitalize="off"
        spellCheck={false}
        required
        error={message('email')}
        {...register('email')}
      />
      <TextField
        id="phone"
        type="tel"
        label={t('register.phone')}
        hint={t('register.phoneHint')}
        autoComplete="tel"
        inputMode="tel"
        error={message('phone')}
        {...register('phone')}
      />
      <LocationFields
        value={location}
        onChange={changeLocation}
        errors={{
          country: errors.country ? t('location:errors.country') : undefined,
          division: errors.division ? t('location:errors.division') : undefined,
          city: errors.city ? t('location:errors.city') : undefined,
        }}
        refs={{ country: country.ref, division: division.ref, city: city.ref }}
      />
      <PasswordField
        id="password"
        label={t('register.password')}
        hint={t('register.passwordHint')}
        autoComplete="new-password"
        required
        error={message('password')}
        {...register('password')}
      />

      <div className="grid gap-3">
        <Checkbox
          id="isAdult"
          label={t('register.isAdult')}
          required
          error={message('isAdult')}
          {...register('isAdult')}
        />
        <Checkbox
          id="acceptTerms"
          label={t('register.acceptTerms')}
          hint={t('register.acceptTermsHint')}
          required
          error={message('acceptTerms')}
          ref={termsRef}
          name="acceptTerms"
          onBlur={onTermsBlur}
          checked={termsAccepted}
          onChange={(event) => {
            // Marcarla abre los textos; desmarcarla no necesita leer nada.
            if (event.target.checked) setTermsOpen(true);
            else setTermsAccepted(false);
          }}
        />
      </div>

      {termsOpen ? (
        <TermsDialog
          // Si los textos se actualizan con la ventana abierta, se empieza de nuevo.
          key={`${terms.id} ${privacy.id}`}
          terms={terms}
          privacy={privacy}
          onAccept={() => {
            setAccepted({ terms: terms.id, privacy: privacy.id });
            setTermsAccepted(true);
          }}
          onClose={() => setTermsOpen(false)}
        />
      ) : null}

      <Button type="submit" size="lg" disabled={isSubmitting} aria-disabled={isSubmitting}>
        {isSubmitting ? t('register.submitting') : t('register.submit')}
      </Button>
    </form>
  );
}

export function RegisterPage() {
  const { t } = useTranslation('account');
  const legal = useLegalDocuments();

  useEffect(() => {
    document.title = `${t('register.title')} · SpaceGlobal 360`;
  }, [t]);

  const find = (type: LegalDocument['type']) => legal.data?.find((d) => d.type === type && d.locale.startsWith('es'));
  const terms = find('TERMS');
  const privacy = find('PRIVACY');

  return (
    <section aria-labelledby="register-title" className="mx-auto grid w-full max-w-[480px] gap-7">
      <div className="grid gap-2">
        <h1 id="register-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('register.title')}
        </h1>
        <p id="register-intro" className="text-muted-foreground">
          {t('register.intro')}
        </p>
      </div>
      {legal.isPending ? (
        <LoadingBlock label={t('register.loadingLegal')} className="grid gap-5">
          {['w-32', 'w-36', 'w-28', 'w-16', 'w-24'].map((width) => (
            <div key={width} className="grid gap-1.5">
              <div className="flex h-5 items-center">
                <Skeleton className={`h-3.5 ${width}`} />
              </div>
              <Skeleton className="h-12 rounded-lg" />
            </div>
          ))}
          <Skeleton className="h-72 rounded-lg" />
        </LoadingBlock>
      ) : terms && privacy ? (
        <RegisterForm terms={terms} privacy={privacy} reloadLegal={legal.refetch} />
      ) : (
        <div role="alert" className="grid gap-3 rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
          <p>{t('register.legalUnavailable')}</p>
          <Button variant="outline" onClick={() => void legal.refetch()} className="justify-self-start">
            {t('register.retry')}
          </Button>
        </div>
      )}
      <p className="border-t pt-6">
        {t('register.haveAccount')}{' '}
        <Link to="/entrar" className="font-medium text-primary underline underline-offset-4">
          {t('register.goToLogin')}
        </Link>
      </p>
    </section>
  );
}
