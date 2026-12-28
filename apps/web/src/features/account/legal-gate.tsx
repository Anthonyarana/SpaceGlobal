// R2B fase 6B (spec 003, FR-041): con términos o aviso nuevos, se muestra la misma ventana del registro antes de
// seguir. El servidor lo exige en cada petición; esta pantalla solo lo hace posible. Se puede salir sin aceptar.
import type { Me } from '@spaceglobal/contracts';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useAcceptLegal, useLegalDocuments } from './api';
import { useSignOut } from './login-page';
import { TermsDialog } from './terms-dialog';

export function LegalGate({ pending }: { pending: Me['pendingLegal'] }) {
  const { t } = useTranslation('account');
  const legal = useLegalDocuments();
  const accept = useAcceptLegal();
  const { signOut, failed: signOutFailed, pending: signingOut } = useSignOut();
  const [open, setOpen] = useState(true);
  const askTerms = pending.includes('TERMS');
  const find = (type: 'TERMS' | 'PRIVACY') =>
    pending.includes(type) ? legal.data?.find((d) => d.type === type && d.locale.startsWith('es')) : undefined;
  const terms = find('TERMS');
  const privacy = find('PRIVACY');
  const title = t(askTerms ? 'legalGate.termsTitle' : 'legalGate.privacyTitle');
  // Los textos guardados en la página pueden ser los anteriores.
  const { refetch } = legal;
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    void refetch().then(() => setFresh(true));
  }, [refetch]);
  useEffect(() => {
    document.title = `${title} · SpaceGlobal 360`;
  }, [title]);

  const ready = fresh && pending.every((type) => (type === 'TERMS' ? terms : privacy));
  const changed = accept.error?.code === 'LEGAL_DOCUMENT_NOT_CURRENT';

  const onAccept = () => {
    accept.mutate(
      { ...(terms ? { termsDocumentId: terms.id } : {}), ...(privacy ? { privacyDocumentId: privacy.id } : {}) },
      { onError: () => void refetch() },
    );
  };

  return (
    <div className="mx-auto grid w-full max-w-xl content-start justify-items-start gap-4 px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">{title}</h1>
      <p>{t(askTerms ? 'legalGate.termsText' : 'legalGate.privacyText')}</p>
      {accept.isError ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t(changed ? 'legalGate.changed' : 'legalGate.failed')}
        </p>
      ) : null}
      {signOutFailed ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t('login.logoutFailed')}
        </p>
      ) : null}
      {legal.isError ? <p role="alert">{t('register.legalUnavailable')}</p> : null}
      {!fresh ? (
        <LoadingBlock label={t('register.loadingLegal')} className="grid w-full gap-3">
          <Skeleton className="h-11 w-48" />
        </LoadingBlock>
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            disabled={accept.isPending}
            onClick={() => {
              if (legal.isError || !ready) void refetch();
              setOpen(true);
            }}
          >
            {accept.isPending ? t('legalGate.saving') : t('legalGate.read')}
          </Button>
          <Button type="button" variant="outline" disabled={signingOut} onClick={() => void signOut()}>
            {t('login.logout')}
          </Button>
        </div>
      )}
      {open && ready ? (
        <TermsDialog
          terms={terms}
          privacy={privacy}
          onAccept={onAccept}
          onClose={() => setOpen(false)}
          secondary={{ label: t('login.logout'), onClick: () => void signOut() }}
        />
      ) : null}
    </div>
  );
}
