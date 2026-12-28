// R2 T155: /cuenta/ubicacion. Completa (cuentas anteriores a R2) o corrige país, provincia y ciudad (FR-007, FR-008).
// Sin país se muestra además el aviso de privacidad vigente, del que queda constancia al guardar (FR-045).
import type { LegalDocument, Me } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { EMPTY_LOCATION, LocationFields, type LocationValue, toPersonLocation } from '@/features/location/location-fields';
import { afterAccountStep } from '@/features/invitations/pending-invitation';
import { type ApiError, useLegalDocuments, useMe, useUpdateLocation } from './api';
import { LogoutButton } from './login-page';
import { PrivacyNotice } from './privacy-notice';

type Problem = 'conflict' | 'legalChanged' | 'unavailable';

function LocationForm({ me }: { me: Me }) {
  const { t } = useTranslation('location');
  const navigate = useNavigate();
  const legal = useLegalDocuments();
  const meQuery = useMe();
  const update = useUpdateLocation();
  // Se fija al abrir: al guardar el país, la pantalla no cambia de modo antes de salir.
  const [required] = useState(me.countryRequired);
  const [value, setValue] = useState<LocationValue>(() =>
    me.location
      ? { country: me.location.country, division: me.location.division ?? '', city: me.location.city ?? '' }
      : EMPTY_LOCATION,
  );
  const [missingCountry, setMissingCountry] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const countryRef = useRef<HTMLButtonElement>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  const privacy: LegalDocument | undefined = legal.data?.find((d) => d.type === 'PRIVACY' && d.locale.startsWith('es'));

  useEffect(() => {
    if (problem) alertRef.current?.focus();
  }, [problem]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem(null);
    if (!value.country) {
      setMissingCountry(true);
      countryRef.current?.focus();
      return;
    }
    try {
      await update.mutateAsync({
        location: toPersonLocation(value),
        version: me.version,
        ...(required && privacy ? { privacyDocumentId: privacy.id } : {}),
      });
      await navigate(required ? afterAccountStep('/cuenta') : '/cuenta', { replace: true });
    } catch (error) {
      const { code } = error as ApiError;
      if (code === 'VERSION_CONFLICT') {
        await meQuery.refetch();
        setProblem('conflict');
      } else if (code === 'LEGAL_DOCUMENT_NOT_CURRENT') {
        await legal.refetch();
        setProblem('legalChanged');
      } else {
        setProblem('unavailable');
      }
    }
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="grid gap-5 rounded-xl border bg-background p-4 sm:p-6">
      <p className="text-muted-foreground">{t(required ? 'page.introRequired' : 'page.intro')}</p>
      <div ref={alertRef} tabIndex={-1} className="outline-none empty:hidden">
        {problem ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(`page.${problem}`)}
          </div>
        ) : null}
      </div>
      <LocationFields
        value={value}
        onChange={(next) => {
          setValue(next);
          setMissingCountry(false);
        }}
        errors={{ country: missingCountry ? t('errors.country') : undefined }}
        refs={{ country: countryRef }}
      />
      {required && privacy ? <PrivacyNotice privacy={privacy} /> : null}
      {/* Sin el aviso no se puede guardar (FR-045): se explica y se ofrece cargarlo otra vez. */}
      {required && !privacy ? (
        legal.isFetching ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('account:register.loadingLegal')}
          </p>
        ) : (
          <div role="alert" className="grid gap-3 rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            <p>{t('page.legalUnavailable')}</p>
            <Button type="button" variant="outline" className="justify-self-start" onClick={() => void legal.refetch()}>
              {t('account:register.retry')}
            </Button>
          </div>
        )
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={update.isPending || (required && !privacy)}>
          {update.isPending ? t('page.saving') : t('page.save')}
        </Button>
        {required ? null : (
          <Button type="button" variant="outline" onClick={() => void navigate('/cuenta')}>
            {t('page.cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}

export function LocationPage() {
  const { t } = useTranslation('location');
  const me = useMe();

  useEffect(() => {
    document.title = `${t('page.title')} · SpaceGlobal 360`;
  }, [t]);

  return (
    <section aria-labelledby="location-title" className="grid gap-6">
      <h1 id="location-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
        {t('page.title')}
      </h1>
      {/* RequireSession garantiza la sesión. */}
      {me.data ? <LocationForm me={me.data} /> : null}
      {me.data?.countryRequired ? <LogoutButton /> : null}
    </section>
  );
}
