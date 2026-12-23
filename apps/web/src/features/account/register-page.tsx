// T048: pantalla /registro (historia 1; FR-001 a FR-006, FR-028, FR-029, FR-030).
// - Los mismos esquemas Zod del servidor validan el formulario (research.md §2); el servidor vuelve a validar.
// - El aviso de privacidad se muestra en la pantalla antes de crear la cuenta (FR-006).
// - Si algo falla, se conserva lo escrito excepto la contraseña (escenario 4) y el foco va al primer error.
// - Si los textos legales cambiaron (409 LEGAL_DOCUMENT_NOT_CURRENT), se vuelven a cargar en la misma página, se
//   desmarca la aceptación de los términos y se abre su texto para leerlo antes de aceptarlo otra vez.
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
import { useEffect, useId, useRef, useState } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { type ApiError, useCreateAccount, useLegalDocuments } from './api';
import { fieldMessage, zodCodeMap } from './form-errors';
import { LegalText } from './legal-text';
import { PasswordField } from './password-field';
import { RequiredMark } from './required-mark';

const formSchema = z.object({
  fullName: fullNameSchema,
  email: emailSchema,
  // El teléfono es opcional: vacío equivale a no darlo. Se quitan los espacios que la persona escriba.
  phone: z
    .string()
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.union([z.literal(''), z.string().regex(/^\+[1-9]\d{7,14}$/)])),
  password: newPasswordSchema,
  isAdult: z.literal(true),
  acceptTerms: z.literal(true),
});
type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;
type FieldName = FieldPath<FormInput>;

const FORM_FIELDS: readonly FieldName[] = ['fullName', 'email', 'phone', 'password', 'isAdult', 'acceptTerms'];

function TextField({
  id,
  label,
  hint,
  error,
  ...props
}: React.ComponentProps<'input'> & { id: string; label: string; hint?: string; error?: string | undefined }) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {props.required ? <RequiredMark /> : null}
      </div>
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          'h-11 rounded-md border bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2',
          error && 'border-destructive',
        )}
        {...props}
      />
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Checkbox({
  id,
  label,
  error,
  ...props
}: React.ComponentProps<'input'> & { id: string; label: string; error?: string | undefined }) {
  return (
    <div className="grid gap-1">
      <div className="flex items-start gap-3">
        <input
          id={id}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
          {...props}
        />
        <label htmlFor={id} className="text-sm">
          {label}
        </label>
        {props.required ? <RequiredMark /> : null}
      </div>
      {error ? (
        <p id={`${id}-error`} className="pl-8 text-sm font-medium text-destructive">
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
          <Link to="/entrar" className="font-medium underline underline-offset-4">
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
    <div role="alert" className="rounded-md border border-destructive p-3 text-sm">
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
  const privacyTitleId = useId();
  const [termsOpen, setTermsOpen] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    setError,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(formSchema, { error: zodCodeMap }),
    defaultValues: { fullName: '', email: '', phone: '', password: '', isAdult: false as never, acceptTerms: false as never },
    shouldFocusError: true,
  });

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
        termsDocumentId: terms.id,
        privacyDocumentId: privacy.id,
      });
      await navigate('/cuenta', { replace: true });
    } catch (error) {
      clearPassword();
      const apiError = error as ApiError;
      const fieldErrors = (apiError.problem?.errors ?? []).filter((e) => FORM_FIELDS.includes(e.field as FieldName));
      if (apiError.code === 'VALIDATION_FAILED' && fieldErrors.length > 0) {
        for (const e of fieldErrors) setError(e.field as FieldName, { type: 'server', message: e.code });
        setFocus(fieldErrors[0]?.field as FieldName);
      } else {
        setServerError(apiError);
        if (apiError.code === AccountProblemCode.LEGAL_DOCUMENT_NOT_CURRENT) {
          // Lo aceptado ya no rige: hay que leer y aceptar la versión nueva. Se conserva el resto de lo escrito.
          setValue('acceptTerms', false as never, { shouldDirty: false, shouldValidate: false });
          setTermsOpen(true);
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
      <div ref={alertRef} tabIndex={-1} className="outline-none">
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
      <PasswordField
        id="password"
        label={t('register.password')}
        hint={t('register.passwordHint')}
        autoComplete="new-password"
        required
        error={message('password')}
        {...register('password')}
      />

      <section aria-labelledby={privacyTitleId} className="grid gap-2 rounded-md border p-4">
        <h2 id={privacyTitleId} className="flex items-center gap-2 text-lg font-semibold">
          {t('register.privacyTitle')}
          {privacy.isDraft ? (
            <span className="rounded-full border px-2 py-0.5 text-xs font-medium">{t('register.draft')}</span>
          ) : null}
        </h2>
        <p className="text-sm text-muted-foreground">{t('register.privacyIntro')}</p>
        {/* Región desplazable alcanzable con el teclado (WCAG 2.1.1). */}
        <div tabIndex={0} role="group" aria-labelledby={privacyTitleId} className="max-h-64 overflow-y-auto rounded-md bg-muted p-3">
          <LegalText source={privacy.content} headingOffset={2} />
        </div>
      </section>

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
          required
          error={message('acceptTerms')}
          {...register('acceptTerms')}
        />
        <details
          className="rounded-md border p-3 text-sm"
          open={termsOpen}
          onToggle={(event) => setTermsOpen(event.currentTarget.open)}
        >
          <summary className="cursor-pointer font-medium">
            {t('register.readTerms')}
            {terms.isDraft ? ` (${t('register.draft')})` : ''}
          </summary>
          <div className="mt-3 max-h-64 overflow-y-auto" tabIndex={0} role="group" aria-label={t('register.readTerms')}>
            <LegalText source={terms.content} headingOffset={2} />
          </div>
        </details>
      </div>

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
    <section aria-labelledby="register-title" className="mx-auto grid max-w-xl gap-6">
      <div className="grid gap-2">
        <h1 id="register-title" className="text-2xl font-bold">
          {t('register.title')}
        </h1>
        <p id="register-intro" className="text-muted-foreground">
          {t('register.intro')}
        </p>
      </div>
      {legal.isPending ? (
        <p role="status">{t('register.loadingLegal')}</p>
      ) : terms && privacy ? (
        <RegisterForm terms={terms} privacy={privacy} reloadLegal={legal.refetch} />
      ) : (
        <div role="alert" className="grid gap-3 rounded-md border border-destructive p-3 text-sm">
          <p>{t('register.legalUnavailable')}</p>
          <Button variant="outline" onClick={() => void legal.refetch()} className="justify-self-start">
            {t('register.retry')}
          </Button>
        </div>
      )}
    </section>
  );
}
