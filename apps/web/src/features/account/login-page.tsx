// T056: pantalla /entrar y cierre de sesión (historia 2; FR-009, FR-010, FR-012, FR-028, FR-029, FR-030).
// - El mismo esquema Zod del servidor valida el formulario (research.md §2).
// - Un acceso fallido muestra siempre el mismo mensaje (FR-010), sin decir qué dato falló. Se conserva el correo
//   y se borra la contraseña; el foco va al aviso.
// - Al entrar, se vuelve a la página pedida si es de este sitio (require-session.tsx) o a "Mi cuenta".
// - Accesible con teclado y lector de pantalla: etiquetas, errores asociados y avisos con role="alert".
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, type Login } from '@spaceglobal/contracts';
import { useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useEffect, useRef, useState } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { type ApiError, forgetSession, useLogin, useLogout } from './api';
import { fieldMessage, zodCodeMap } from '@/components/forms/form-errors';
import { PasswordField } from '@/components/forms/password-field';
import { afterLogin, LOGIN_PATH, type LoginLocationState, RETURN_PARAM } from './require-session';
import { TextField } from '@/components/forms/text-field';

function failureMessage(t: TFunction<'account'>, error: ApiError): string {
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return t('login.failed');
    case 'ACCOUNT_BLOCKED':
      return t('login.blocked');
    case 'TOO_MANY_REQUESTS':
      // Límite por origen (FR-017): se informa cuánto falta, a partir de Retry-After, redondeado hacia arriba.
      return t('login.tooManyAttempts', { count: Math.max(1, Math.ceil((error.retryAfterSeconds ?? 60) / 60)) });
    case 'SERVICE_UNAVAILABLE':
    case 'NETWORK_ERROR':
      return t('login.unavailable');
    default:
      return error.status >= 500 ? t('login.unavailable') : t('login.unexpected');
  }
}

export function LoginPage() {
  const { t } = useTranslation('account');
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const login = useLogin();
  const [serverError, setServerError] = useState<ApiError | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const notice = (location.state as LoginLocationState | null)?.notice;

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<Login>({
    resolver: zodResolver(loginSchema, { error: zodCodeMap }),
    defaultValues: { email: '', password: '' },
    shouldFocusError: true,
  });

  useEffect(() => {
    document.title = `${t('login.title')} · SpaceGlobal 360`;
  }, [t]);

  useEffect(() => {
    if (serverError) alertRef.current?.focus();
  }, [serverError]);

  // Tras cerrar sesión se olvidan los datos de la persona. Se hace aquí, cuando la página privada ya se desmontó.
  const queryClient = useQueryClient();
  useEffect(() => {
    if (notice === 'loggedOut') forgetSession(queryClient);
  }, [notice, queryClient]);

  const message = (field: FieldPath<Login>) => {
    const error = errors[field];
    return error ? fieldMessage(t, field, error.message) : undefined;
  };

  const clearPassword = () => setValue('password', '', { shouldDirty: false, shouldValidate: false });

  const onValid = async (data: Login) => {
    setServerError(null);
    try {
      const me = await login.mutateAsync(data);
      await navigate(afterLogin(me.accountType, params.get(RETURN_PARAM)), { replace: true });
    } catch (error) {
      clearPassword();
      setServerError(error as ApiError);
    }
  };

  return (
    <section aria-labelledby="login-title" className="mx-auto grid w-full max-w-[440px] gap-7">
      <div className="grid gap-2">
        <h1 id="login-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('login.title')}
        </h1>
        <p id="login-intro" className="text-muted-foreground">
          {t('login.intro')}
        </p>
        {/* T063: la regla de bloqueo se explica antes de intentar (FR-015). El tiempo restante de un bloqueo no se
            muestra: revelaría que la cuenta existe (FR-010). */}
        <p id="login-rule" className="text-sm text-muted-foreground">
          {t('login.lockRule')}
        </p>
      </div>

      {notice ? (
        <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
          {t(`login.notice.${notice}`)}
        </p>
      ) : null}

      <form
        noValidate
        onSubmit={(event) => void handleSubmit(onValid, clearPassword)(event)}
        className="grid gap-5"
        aria-describedby="login-intro login-rule"
      >
        <div ref={alertRef} tabIndex={-1} className="outline-none empty:hidden">
          {serverError ? (
            <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
              {failureMessage(t, serverError)}
            </div>
          ) : null}
        </div>

        <TextField
          id="email"
          type="email"
          label={t('login.email')}
          autoComplete="username"
          inputMode="email"
          autoCapitalize="off"
          spellCheck={false}
          required
          error={message('email')}
          {...register('email')}
        />
        <PasswordField
          id="password"
          label={t('login.password')}
          autoComplete="current-password"
          required
          error={message('password')}
          {...register('password')}
        />

        <Button type="submit" size="lg" disabled={isSubmitting} aria-disabled={isSubmitting}>
          {isSubmitting ? t('login.submitting') : t('login.submit')}
        </Button>
      </form>

      <p className="border-t pt-6">
        {t('login.noAccount')}{' '}
        <Link to="/registro" className="font-medium text-primary underline underline-offset-4">
          {t('login.createAccount')}
        </Link>
      </p>
    </section>
  );
}

/**
 * Cierra la sesión actual (FR-012) y lleva a /entrar con un aviso. "Sin sesión" se marca en /entrar, ya fuera de la
 * página privada: si se marcara antes, la página privada llevaría a /entrar con el aviso equivocado. /entrar no
 * redirige a /cuenta mientras muestra el aviso de sesión cerrada (RedirectIfSession).
 */
/** Cerrar sesión y llegar a /entrar. */
export function useSignOut() {
  const navigate = useNavigate();
  const logout = useLogout();
  const [failed, setFailed] = useState(false);

  const signOut = async () => {
    setFailed(false);
    try {
      await logout.mutateAsync();
    } catch {
      setFailed(true);
      return;
    }
    // /entrar marca "sin sesión" al montarse con este aviso (ver LoginPage).
    const state: LoginLocationState = { notice: 'loggedOut' };
    await navigate(LOGIN_PATH, { replace: true, state });
  };

  return { signOut, failed, pending: logout.isPending };
}

export function LogoutButton() {
  const { t } = useTranslation('account');
  const { signOut, failed, pending } = useSignOut();

  return (
    <div className="grid gap-2">
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        disabled={pending}
        aria-disabled={pending}
        onClick={() => void signOut()}
      >
        {pending ? t('login.loggingOut') : t('login.logout')}
      </Button>
      {failed ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t('login.logoutFailed')}
        </p>
      ) : null}
    </div>
  );
}
