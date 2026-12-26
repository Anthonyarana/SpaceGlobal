// T072: pantalla /cuenta/seguridad (historia 4, escenarios 3 y 4; FR-020, FR-021, FR-028, FR-030).
// - Dos formularios, cada uno en su región con nombre: cambiar el correo y cambiar la contraseña. Ambos piden la
//   contraseña actual; si falla, cuenta para el bloqueo (T068) y así se avisa.
// - Los campos de contraseña permiten pegar, gestores de contraseñas y mostrar lo escrito (FR-030), con el
//   `autocomplete` adecuado: current-password para la actual y new-password para la nueva.
// - Tras un intento, correcto o no, las contraseñas escritas se borran de la pantalla.
// - Un 401 aquí significa "contraseña actual incorrecta", no "sin sesión": la sesión sigue abierta.
import { zodResolver } from '@hookform/resolvers/zod';
import { type ChangeEmail, changeEmailSchema, type ChangePassword, changePasswordSchema } from '@spaceglobal/contracts';
import type { TFunction } from 'i18next';
import { useEffect, useRef, useState } from 'react';
import { type FieldPath, type FieldValues, type UseFormSetError, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { type ApiError, useChangeEmail, useChangePassword, useMe } from './api';
import { fieldMessage, zodCodeMap } from '@/components/forms/form-errors';
import { PasswordField } from '@/components/forms/password-field';
import { TextField } from '@/components/forms/text-field';

/** Mensaje del aviso según el problema del servidor. */
function failureMessage(t: TFunction<'account'>, error: ApiError): string {
  switch (error.code) {
    case 'CURRENT_PASSWORD_INCORRECT':
      return t('security.currentPasswordIncorrect');
    case 'ACCOUNT_LOCKED':
      return t('security.locked', { count: Math.max(1, Math.ceil((error.retryAfterSeconds ?? 900) / 60)) });
    case 'EMAIL_ALREADY_REGISTERED':
      return t('security.emailTaken');
    case 'EMAIL_CHANGE_LIMIT_REACHED':
      // FR-031: 5 intentos por hora y por cuenta.
      return t('security.emailChangeLimit', { count: Math.max(1, Math.ceil((error.retryAfterSeconds ?? 3600) / 60)) });
    case 'SERVICE_UNAVAILABLE':
    case 'NETWORK_ERROR':
      return t('security.unavailable');
    default:
      return error.status >= 500 ? t('security.unavailable') : t('security.unexpected');
  }
}

/** Nombre del campo del formulario → clave de los mensajes de error (errors.<clave>.<código>). */
const MESSAGE_KEY: Record<string, string> = {
  newEmail: 'email',
  currentPassword: 'currentPassword',
  newPassword: 'password',
};

/** Errores de campo que devuelve el servidor (400): se muestran junto a su campo. Devuelve si hubo alguno. */
function applyFieldErrors<T extends FieldValues>(error: ApiError, fields: readonly string[], setError: UseFormSetError<T>) {
  const fieldErrors = (error.problem?.errors ?? []).filter((e) => fields.includes(e.field));
  for (const e of fieldErrors) setError(e.field as FieldPath<T>, { type: 'server', message: e.code });
  return error.code === 'VALIDATION_FAILED' && fieldErrors.length > 0;
}

function Feedback({ result }: { result: { ok: true; text: string } | { ok: false; text: string } | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result && !result.ok) ref.current?.focus();
  }, [result]);
  return (
    <div ref={ref} tabIndex={-1} className="outline-none empty:hidden">
      {result ? (
        result.ok ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {result.text}
          </p>
        ) : (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {result.text}
          </div>
        )
      ) : null}
    </div>
  );
}

type Result = { ok: true; text: string } | { ok: false; text: string } | null;

function ChangeEmailForm() {
  const { t } = useTranslation('account');
  const changeEmail = useChangeEmail();
  const [result, setResult] = useState<Result>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<ChangeEmail>({
    resolver: zodResolver(changeEmailSchema, { error: zodCodeMap }),
    defaultValues: { newEmail: '', currentPassword: '' },
  });
  const message = (field: FieldPath<ChangeEmail>) => {
    const error = errors[field];
    return error ? fieldMessage(t, MESSAGE_KEY[field] ?? field, error.message) : undefined;
  };

  const onValid = async (data: ChangeEmail) => {
    setResult(null);
    try {
      await changeEmail.mutateAsync(data);
      reset({ newEmail: '', currentPassword: '' });
      setResult({ ok: true, text: t('security.emailChanged') });
    } catch (error) {
      resetField('currentPassword');
      const apiError = error as ApiError;
      if (!applyFieldErrors(apiError, ['newEmail', 'currentPassword'], setError)) {
        setResult({ ok: false, text: failureMessage(t, apiError) });
      }
    }
  };

  return (
    <section aria-labelledby="email-title" className="grid gap-4 rounded-xl border bg-background p-5 sm:p-6">
      <h2 id="email-title" className="text-lg font-semibold">
        {t('security.emailTitle')}
      </h2>
      <form noValidate onSubmit={(event) => void handleSubmit(onValid)(event)} className="grid gap-4">
        <Feedback result={result} />
        <TextField
          id="newEmail"
          type="email"
          label={t('security.newEmail')}
          autoComplete="email"
          inputMode="email"
          autoCapitalize="off"
          spellCheck={false}
          required
          error={message('newEmail')}
          {...register('newEmail')}
        />
        <PasswordField
          id="emailCurrentPassword"
          label={t('security.currentPassword')}
          autoComplete="current-password"
          required
          error={message('currentPassword')}
          {...register('currentPassword')}
        />
        <Button type="submit" className="justify-self-start" disabled={isSubmitting} aria-disabled={isSubmitting}>
          {isSubmitting ? t('security.sending') : t('security.changeEmail')}
        </Button>
      </form>
    </section>
  );
}

export function ChangePasswordForm() {
  const { t } = useTranslation('account');
  const changePassword = useChangePassword();
  const [result, setResult] = useState<Result>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePassword>({
    resolver: zodResolver(changePasswordSchema, { error: zodCodeMap }),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const message = (field: FieldPath<ChangePassword>) => {
    const error = errors[field];
    return error ? fieldMessage(t, MESSAGE_KEY[field] ?? field, error.message) : undefined;
  };

  const onValid = async (data: ChangePassword) => {
    setResult(null);
    try {
      await changePassword.mutateAsync(data);
      setResult({ ok: true, text: t('security.passwordChanged') });
      reset({ currentPassword: '', newPassword: '' });
    } catch (error) {
      reset({ currentPassword: '', newPassword: '' }, { keepErrors: true });
      const apiError = error as ApiError;
      if (!applyFieldErrors(apiError, ['currentPassword', 'newPassword'], setError)) {
        setResult({ ok: false, text: failureMessage(t, apiError) });
      }
    }
  };

  return (
    <section aria-labelledby="password-title" className="grid gap-4 rounded-xl border bg-background p-5 sm:p-6">
      <h2 id="password-title" className="text-lg font-semibold">
        {t('security.passwordTitle')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('security.passwordIntro')}</p>
      <form noValidate onSubmit={(event) => void handleSubmit(onValid)(event)} className="grid gap-4">
        <Feedback result={result} />
        <PasswordField
          id="currentPassword"
          label={t('security.currentPassword')}
          autoComplete="current-password"
          required
          error={message('currentPassword')}
          {...register('currentPassword')}
        />
        <PasswordField
          id="newPassword"
          label={t('security.newPassword')}
          hint={t('register.passwordHint')}
          autoComplete="new-password"
          required
          error={message('newPassword')}
          {...register('newPassword')}
        />
        <Button type="submit" className="justify-self-start" disabled={isSubmitting} aria-disabled={isSubmitting}>
          {isSubmitting ? t('security.sending') : t('security.changePassword')}
        </Button>
      </form>
    </section>
  );
}

export function SecurityPage() {
  const { t } = useTranslation('account');
  const me = useMe();

  useEffect(() => {
    document.title = `${t('security.title')} · SpaceGlobal 360`;
  }, [t]);

  return (
    <section aria-labelledby="security-title" className="grid gap-6">
      <div className="grid gap-2">
        <h1 id="security-title" className="text-[32px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">
          {t('security.title')}
        </h1>
        <p className="text-muted-foreground">{t('security.intro')}</p>
        {me.data ? (
          <p className="text-sm">
            {t('security.currentEmail')} <strong className="break-words">{me.data.email}</strong>
          </p>
        ) : null}
        <p>
          <Link to="/cuenta" className="text-sm font-semibold text-primary underline underline-offset-4">
            {t('security.back')}
          </Link>
        </p>
      </div>
      <ChangeEmailForm />
      <ChangePasswordForm />
    </section>
  );
}
