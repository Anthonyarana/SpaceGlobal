// R2 T213: /invitacion (FR-018, FR-040, FR-047). Lee el valor del fragmento, lo guarda en la pestaña, lo borra de la
// barra y muestra solo el negocio, el papel y quién invita. Sin sesión, lleva a crear la cuenta o entrar y vuelve.
import { CompanyProblemCode, LocationProblemCode } from '@spaceglobal/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { Illustration } from '@/components/illustration/illustration';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { type ApiError, meQueryKey, useMe } from '@/features/account/api';
import { LOCATION_PATH, loginPathFor } from '@/features/account/require-session';
import { useAcceptInvitation, useInvitationPreview, useRejectInvitation } from './api';
import {
  forgetPendingInvitation,
  INVITATION_PATH,
  readPendingInvitation,
  savePendingInvitation,
  tokenFromHash,
} from './pending-invitation';

/** El enlace ya no sirve: se olvida y no se muestra ningún dato. */
const isGone = (error: ApiError | null) => error !== null && (error.status === 404 || error.status === 400);

/**
 * Guarda lo que trae un enlace nuevo en cuanto se lee, no después: si la pantalla redirige enseguida (una cuenta sin
 * país), el valor ya está en la pestaña. Con un fragmento mal formado se olvida el anterior.
 */
function capture(hash: string): { token: string | null; broken: boolean } | null {
  const value = tokenFromHash(hash);
  if (value === null) return null;
  if (value) savePendingInvitation(value);
  else forgetPendingInvitation();
  return { token: value || null, broken: value === '' };
}

/** El valor pendiente. Un enlace recién abierto reemplaza al anterior y desaparece de la barra. */
function useInvitationLink() {
  const location = useLocation();
  const navigate = useNavigate();
  const [link, setLink] = useState(() => ({
    ...(capture(location.hash) ?? { token: readPendingInvitation(), broken: false }),
    opened: 0,
  }));
  const [seenHash, setSeenHash] = useState(location.hash);
  if (location.hash !== seenHash) {
    setSeenHash(location.hash);
    const next = capture(location.hash);
    if (next) setLink({ ...next, opened: link.opened + 1 });
  }

  useEffect(() => {
    if (location.hash) void navigate(INVITATION_PATH, { replace: true });
  }, [location.hash, navigate]);

  return link;
}

function Notice({ title, children }: { title: string; children?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} role="alert" className="grid justify-items-start gap-3 outline-none">
      <p className="text-lg font-semibold">{title}</p>
      {children}
    </div>
  );
}

const GoHome = () => {
  const { t } = useTranslation('invitations');
  return (
    <Button asChild variant="outline">
      <Link to="/">{t('page.home')}</Link>
    </Button>
  );
};

export function InvitationPage() {
  const link = useInvitationLink();
  // Otro enlace abierto en la misma pantalla empieza de cero.
  return <Answer key={link.opened} {...link} />;
}

function Answer({ token, broken, opened }: { token: string | null; broken: boolean; opened: number }) {
  const { t } = useTranslation('invitations');
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useMe();
  const preview = useInvitationPreview(token, opened);
  const accept = useAcceptInvitation();
  const reject = useRejectInvitation();
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<'rejected' | 'gone' | 'member' | null>(null);
  const [failure, setFailure] = useState<'tooMany' | 'failed' | null>(null);
  const rejectRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const busy = accept.isPending || reject.isPending;

  useEffect(() => {
    document.title = `${t('page.title')} · SpaceGlobal 360`;
  }, [t]);
  useEffect(() => {
    if (isGone(preview.error)) forgetPendingInvitation();
  }, [preview.error]);
  // Al volver de la pregunta, el foco regresa a "Rechazar".
  useEffect(() => {
    if (confirming || !returnFocus.current) return;
    returnFocus.current = false;
    rejectRef.current?.focus();
  }, [confirming]);

  const fail = (error: ApiError) => {
    if (isGone(error)) {
      forgetPendingInvitation();
      setDone('gone');
    } else if (error.code === CompanyProblemCode.ALREADY_MEMBER) {
      // Ya no le sirve a esta persona: guardado, la traería aquí cada vez que entre.
      forgetPendingInvitation();
      setDone('member');
    } else if (error.status === 401) {
      // La sesión venció: se ofrece entrar otra vez, con el enlace todavía guardado.
      queryClient.setQueryData(meQueryKey, null);
    } else if (error.code === LocationProblemCode.COUNTRY_REQUIRED) {
      void navigate(LOCATION_PATH);
    } else {
      setFailure(error.status === 429 ? 'tooMany' : 'failed');
    }
  };

  const onAccept = async () => {
    if (!token) return;
    setFailure(null);
    try {
      const company = await accept.mutateAsync(token);
      forgetPendingInvitation();
      await navigate(`/negocios/${company.id}`, { replace: true });
    } catch (error) {
      fail(error as ApiError);
    }
  };

  const onReject = async () => {
    if (!token) return;
    setFailure(null);
    try {
      await reject.mutateAsync(token);
      forgetPendingInvitation();
      setDone('rejected');
    } catch (error) {
      setConfirming(false);
      fail(error as ApiError);
    }
  };

  const onBack = () => {
    returnFocus.current = true;
    setConfirming(false);
  };

  // Una cuenta sin país lo completa antes de aceptar o rechazar (FR-007); al guardarlo vuelve aquí.
  // Primero se limpia la barra: esa navegación anularía esta.
  if (token && !location.hash && me.data?.countryRequired) return <Navigate to={LOCATION_PATH} replace />;

  let body: React.ReactNode;
  if (done === 'rejected') {
    body = (
      <Notice title={t('page.rejected')}>
        <GoHome />
      </Notice>
    );
  } else if (done === 'gone' || broken || isGone(preview.error)) {
    body = (
      <Notice title={t('page.gone')}>
        <p>{t('page.goneHelp')}</p>
        <GoHome />
      </Notice>
    );
  } else if (done === 'member') {
    body = (
      <Notice title={t('page.alreadyMember')}>
        <Button asChild>
          <Link to="/negocios">{t('page.myBusinesses')}</Link>
        </Button>
      </Notice>
    );
  } else if (!token) {
    body = (
      <Notice title={t('page.none')}>
        <p>{t('page.noneHelp')}</p>
        <GoHome />
      </Notice>
    );
    // Sin saber si hay sesión no se ofrece crear otra cuenta.
  } else if (preview.isError || (me.isError && !me.data)) {
    body = (
      <Notice title={t(preview.error?.status === 429 ? 'page.tooMany' : 'page.unavailable')}>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (preview.isError) void preview.refetch();
            if (me.isError) void me.refetch();
          }}
        >
          {t('page.retry')}
        </Button>
      </Notice>
    );
  } else if (preview.isPending || me.isPending) {
    body = (
      <LoadingBlock label={t('page.loading')} className="grid gap-4">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-12 rounded-lg" />
      </LoadingBlock>
    );
  } else {
    const { legalName, role, invitedByName } = preview.data;
    body = (
      <>
        <div className="grid gap-1">
          <p className="text-muted-foreground break-words">
            {t('page.invitedBy', { name: invitedByName || t('page.someone') })}
          </p>
          <p className="text-2xl leading-tight font-bold break-words">{legalName}</p>
          <p>{t(`page.as.${role}`)}</p>
        </div>
        {failure ? (
          <p role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(failure === 'tooMany' ? 'page.tooMany' : 'page.failed')}
          </p>
        ) : null}
        {!me.data ? (
          <div className="grid gap-3">
            <p className="text-sm text-muted-foreground">{t('page.needAccount')}</p>
            <Button asChild size="lg">
              <Link to="/registro">{t('page.register')}</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to={loginPathFor(INVITATION_PATH)}>{t('page.login')}</Link>
            </Button>
          </div>
        ) : confirming ? (
          <div role="group" aria-label={t('page.rejectQuestion')} className="grid gap-3">
            <p className="font-medium">{t('page.rejectQuestion')}</p>
            <Button type="button" size="lg" disabled={busy} onClick={() => void onReject()}>
              {t('page.rejectYes')}
            </Button>
            <Button type="button" size="lg" variant="outline" autoFocus onClick={onBack}>
              {t('page.back')}
            </Button>
          </div>
        ) : (
          <div className="grid gap-3">
            <Button type="button" size="lg" disabled={busy} onClick={() => void onAccept()}>
              {accept.isPending ? t('page.accepting') : t('page.accept')}
            </Button>
            <Button
              ref={rejectRef}
              type="button"
              size="lg"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {t('page.reject')}
            </Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex-1 bg-canvas px-4 py-8 sm:py-14">
      <section aria-labelledby="invitation-title" className="mx-auto grid w-full max-w-[480px] gap-6">
        <h1 id="invitation-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('page.title')}
        </h1>
        <div className="grid gap-5 rounded-xl border bg-background p-4 sm:p-6">
          <Illustration kind="meetingRoom" className="aspect-[2/1] overflow-hidden rounded-lg bg-soft" />
          {body}
        </div>
      </section>
    </div>
  );
}
