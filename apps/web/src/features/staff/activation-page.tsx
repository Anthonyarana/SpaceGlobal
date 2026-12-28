// R2B T312: /activar (FR-009). El enlace llega en el fragmento, como las invitaciones de R2, pero aquí no se guarda en
// ningún almacén del navegador: vive solo en la memoria de la pestaña y se borra de la barra enseguida. Si se recarga
// la página, hay que abrir el enlace otra vez. Un enlace que no sirve no muestra ningún dato.
import { zodResolver } from '@hookform/resolvers/zod';
import { newPasswordSchema } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { fieldMessage, zodCodeMap } from '@/components/forms/form-errors';
import { PasswordField } from '@/components/forms/password-field';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import type { LoginLocationState } from '@/features/account/require-session';
import { tokenFromHash } from '@/features/invitations/pending-invitation';
import { useActivate, useActivationPreview } from './api';

export const ACTIVATION_PATH = '/activar';
const formSchema = z.object({ password: newPasswordSchema });
type Form = z.infer<typeof formSchema>;

/** El valor del enlace abierto. `opened` cuenta los enlaces pegados sin salir de la pantalla. */
function useActivationLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const [link, setLink] = useState(() => ({ token: tokenFromHash(location.hash) || null, opened: 0 }));
  const [seenHash, setSeenHash] = useState(location.hash);
  if (location.hash !== seenHash) {
    setSeenHash(location.hash);
    const next = tokenFromHash(location.hash);
    if (next !== null) setLink({ token: next || null, opened: link.opened + 1 });
  }
  useEffect(() => {
    if (location.hash) void navigate(ACTIVATION_PATH, { replace: true });
  }, [location.hash, navigate]);
  return link;
}

export function ActivationPage() {
  const link = useActivationLink();
  return <Activation key={link.opened} {...link} />;
}

function Gone() {
  const { t } = useTranslation('staff');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="grid justify-items-start gap-3 outline-none">
      <p className="text-lg font-semibold">{t('activation.gone')}</p>
      <p className="text-muted-foreground">{t('activation.goneHint')}</p>
      <Button asChild variant="outline">
        <Link to="/">{t('activation.home')}</Link>
      </Button>
    </div>
  );
}

function Activation({ token, opened }: { token: string | null; opened: number }) {
  const { t } = useTranslation('staff');
  const { t: tAccount } = useTranslation('account');
  const navigate = useNavigate();
  const preview = useActivationPreview(token, opened);
  const activate = useActivate();
  const [used, setUsed] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<Form>({
    resolver: zodResolver(formSchema, { error: zodCodeMap }),
    defaultValues: { password: '' },
  });

  useEffect(() => {
    document.title = `${t('activation.title')} · SpaceGlobal 360`;
  }, [t]);

  const messageFor = (status: number, retryAfterSeconds: number | null) =>
    status === 429
      ? t('activation.tooMany', { count: Math.max(1, Math.ceil((retryAfterSeconds ?? 900) / 60)) })
      : t('activation.unavailable');

  const onValid = async ({ password }: Form) => {
    if (!token) return;
    setFailure(null);
    try {
      await activate.mutateAsync({ token, password });
    } catch (error) {
      const apiError = error as { status: number; retryAfterSeconds: number | null; problem: { errors?: { field: string; code: string }[] } | null };
      resetField('password', { keepError: true });
      const field = apiError.problem?.errors?.find((e) => e.field === 'password');
      if (apiError.status === 404) setUsed(true);
      else if (field) setError('password', { type: 'server', message: field.code }, { shouldFocus: true });
      else setFailure(messageFor(apiError.status, apiError.retryAfterSeconds));
      return;
    }
    const state: LoginLocationState = { notice: 'activated' };
    await navigate('/entrar', { replace: true, state });
  };

  const gone = !token || used || preview.error?.status === 404 || preview.error?.status === 400;

  return (
    <section aria-labelledby="activation-title" className="mx-auto grid w-full max-w-[440px] content-start gap-7 px-4 py-10 sm:py-14">
      <div className="grid gap-2">
        <h1 id="activation-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('activation.title')}
        </h1>
        {gone ? null : <p className="text-muted-foreground">{t('activation.intro')}</p>}
      </div>

      {gone ? (
        <Gone />
      ) : preview.error ? (
        <div role="alert" className="grid justify-items-start gap-3">
          <p>{messageFor(preview.error.status, preview.error.retryAfterSeconds)}</p>
          <Button type="button" variant="outline" onClick={() => void preview.refetch()}>
            {t('activation.retry')}
          </Button>
        </div>
      ) : !preview.data ? (
        <LoadingBlock label={t('activation.loading')}>
          <Skeleton className="h-20 w-full" />
        </LoadingBlock>
      ) : (
        <form noValidate onSubmit={(event) => void handleSubmit(onValid)(event)} className="grid gap-5">
          <dl className="grid gap-3 rounded-xl border bg-background p-5">
            <div className="grid gap-1">
              <dt className="text-sm font-medium text-muted-foreground">{t('activation.name')}</dt>
              <dd className="break-words">{preview.data.fullName}</dd>
            </div>
            <div className="grid gap-1">
              <dt className="text-sm font-medium text-muted-foreground">{t('activation.email')}</dt>
              <dd className="break-all">{preview.data.email}</dd>
            </div>
          </dl>
          {failure ? (
            <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
              {failure}
            </div>
          ) : null}
          {/* Para que el gestor de contraseñas guarde la nueva con su correo. */}
          <input type="email" autoComplete="username" value={preview.data.email} readOnly hidden />
          <PasswordField
            id="password"
            label={t('activation.password')}
            hint={tAccount('register.passwordHint')}
            autoComplete="new-password"
            required
            error={errors.password ? fieldMessage(tAccount, 'password', errors.password.message) : undefined}
            {...register('password')}
          />
          <Button type="submit" size="lg" disabled={isSubmitting} aria-disabled={isSubmitting}>
            {isSubmitting ? t('activation.submitting') : t('activation.submit')}
          </Button>
        </form>
      )}
    </section>
  );
}
