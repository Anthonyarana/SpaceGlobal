// R2 T189: /negocios/:id/establecimientos. Los gestionan quien administra y el equipo (FR-023). No se borran: se
// desactivan y se reactivan (FR-027).
import { CompanyProblemCode, type Establishment, ReservationProblemCode } from '@spaceglobal/contracts';
import { cityLabel, geo } from '@spaceglobal/geo';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import type { ApiError } from '@/features/account/api';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { useLocationNames } from '@/features/location/location-fields';
import { Badge } from '@/components/ui/badge';
import { BackLink } from '@/components/ui/back-link';
import { BookedList, blockingOf } from '@/features/catalog/booked-list';
import { useCompany, useEstablishments, useSaveEstablishment } from './api';
import { EstablishmentForm } from './establishment-form';

function EstablishmentData({ item, titleId }: { item: Establishment; titleId: string }) {
  const { t } = useTranslation('companies');
  const { countryName } = useLocationNames();
  const { country, division, city } = item.location;
  const town = geo.city(country, division, city);
  const place = [
    town ? cityLabel(town).primary : undefined,
    geo.division(country, division)?.name,
    countryName(country),
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={titleId} className="text-lg font-semibold break-words">
          {item.name}
        </h2>
        <Badge tone={item.active ? 'ok' : 'neutral'}>
          {t(item.active ? 'establishments.active' : 'establishments.inactive')}
        </Badge>
      </div>
      <p className="break-words">{item.address}</p>
      <p className="text-sm text-muted-foreground break-words">{place}</p>
      <p className="text-sm text-muted-foreground break-words">
        {t('establishments.zoneLabel', {
          zone: t(`establishments.zones.${item.timeZone}` as 'establishments.zones.America/Guayaquil', {
            defaultValue: item.timeZone,
          }),
        })}
      </p>
    </>
  );
}

const CARD = 'grid gap-2 rounded-xl border bg-background p-4 sm:p-5';

interface CardProps {
  item: Establishment;
  busy: boolean;
  onEdit: () => void;
  onToggle: () => void;
}

function Card({ item, busy, onEdit, onToggle }: CardProps) {
  const { t } = useTranslation('companies');
  const titleId = `establishment-${item.id}`;
  return (
    <li aria-labelledby={titleId} className={CARD}>
      <EstablishmentData item={item} titleId={titleId} />
      <div className="flex flex-wrap gap-3 pt-1">
        <Button type="button" variant="outline" onClick={onEdit} aria-describedby={titleId}>
          {t('establishments.edit')}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onToggle} aria-describedby={titleId}>
          {t(item.active ? 'establishments.deactivate' : 'establishments.reactivate')}
        </Button>
      </div>
    </li>
  );
}

/** Por qué no se pudo desactivar o reactivar; con algo reservado, cuáles estorban. */
function ToggleProblem({ failure }: { failure: ApiError }) {
  const { t } = useTranslation('companies', { keyPrefix: 'establishments' });
  const blocking = failure.code === ReservationProblemCode.BOOKED ? blockingOf(failure) : null;
  const key = blocking
    ? 'booked'
    : failure.code === ReservationProblemCode.CHANGE_UNCHECKED
      ? 'unchecked'
      : 'toggleFailed';
  return (
    <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
      {t(key)}
      {blocking ? <BookedList blocking={blocking} /> : null}
    </div>
  );
}

export function EstablishmentsPage() {
  const { t } = useTranslation('companies');
  const { companyId = '' } = useParams();
  const me = useMe();
  const company = useCompany(companyId);
  const list = useEstablishments(companyId);
  const save = useSaveEstablishment(companyId);
  /** `'new'`, el id del que se corrige o nada. */
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** El fallo al desactivar o reactivar. */
  const [failed, setFailed] = useState<ApiError | null>(null);
  /** Tras un conflicto se muestran los datos actuales sobre el formulario, para compararlos con lo escrito. */
  const [conflict, setConflict] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    document.title = `${t('establishments.title')} · SpaceGlobal 360`;
  }, [t]);
  useEffect(() => {
    if (notice && !open) noticeRef.current?.focus();
  }, [notice, open]);

  const start = (next: string) => {
    setNotice(null);
    setFailed(null);
    setConflict(false);
    setOpen(next);
  };
  const close = () => {
    setOpen(null);
    titleRef.current?.focus();
  };
  const toggle = async (item: Establishment) => {
    setNotice(null);
    setFailed(null);
    try {
      await save.mutateAsync({ id: item.id, body: { version: item.version, active: !item.active } });
      setNotice(t(item.active ? 'establishments.deactivated' : 'establishments.reactivated', { name: item.name }));
    } catch (error) {
      setFailed(error as ApiError);
    }
  };

  const editing = list.data?.find((e) => e.id === open);
  const formOpen = open === 'new' || editing !== undefined;

  let body: React.ReactNode;
  if (list.isPending) {
    body = (
      <LoadingBlock
        label={t('establishments.loading')}
        className="grid gap-2 rounded-xl border bg-background p-4 sm:p-5"
      >
        <Skeleton className="h-6 w-52" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-3.5 w-56" />
        <Skeleton className="h-10 w-40" />
      </LoadingBlock>
    );
    // Con 404 ya no pertenezco: no se siguen mostrando los datos que quedaban en la pestaña.
  } else if (!list.data || list.error?.status === 404) {
    body = (
      <div className="grid justify-items-start gap-3">
        <p role="alert">{t(list.error?.status === 404 ? 'detail.notFound' : 'establishments.unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void list.refetch()}>
          {t('list.retry')}
        </Button>
      </div>
    );
  } else if (formOpen) {
    body = (
      <>
        <h2 id="establishment-form-title" className="text-lg font-semibold">
          {t(editing ? 'establishments.editTitle' : 'establishments.new')}
        </h2>
        {editing && conflict ? (
          <div className={CARD}>
            <EstablishmentData item={editing} titleId="establishment-current" />
          </div>
        ) : null}
        <EstablishmentForm
          key={editing?.id ?? 'new'}
          labelledBy="establishment-form-title"
          establishment={editing}
          country={company.data?.location.country ?? me.data?.location?.country}
          onCancel={close}
          onSubmit={async (input, changed) => {
            if (editing && Object.keys(changed).length === 0) {
              close();
              return;
            }
            try {
              await save.mutateAsync(
                editing ? { id: editing.id, body: { ...changed, version: editing.version } } : { body: input },
              );
            } catch (error) {
              // La lista ya se volvió a leer: guardar otra vez usa la versión nueva.
              if ((error as ApiError).code === CompanyProblemCode.VERSION_CONFLICT) setConflict(true);
              throw error;
            }
            setNotice(t('establishments.saved', { name: input.name }));
            setOpen(null);
          }}
        />
      </>
    );
  } else {
    body = (
      <>
        {list.data.length === 0 ? (
          <p className="rounded-xl border bg-background p-5 sm:p-6">{t('establishments.empty')}</p>
        ) : (
          <ul className="grid grid-cols-1 gap-3">
            {list.data.map((item) => (
              <Card
                key={item.id}
                item={item}
                busy={save.isPending}
                onEdit={() => start(item.id)}
                onToggle={() => void toggle(item)}
              />
            ))}
          </ul>
        )}
        <Button type="button" className="justify-self-start" onClick={() => start('new')}>
          {t('establishments.new')}
        </Button>
      </>
    );
  }

  return (
    <section aria-labelledby="establishments-title" className="grid grid-cols-1 gap-6">
      <BackLink to={`/negocios/${companyId}`}>
        {t('establishments.back')}
      </BackLink>
      <div className="grid gap-1">
        <h1
          ref={titleRef}
          tabIndex={-1}
          id="establishments-title"
          className="text-[26px] leading-[1.15] font-semibold tracking-tight break-words outline-none sm:text-[32px]"
        >
          {t('establishments.title')}
        </h1>
        {company.data ? (
          <p className="text-muted-foreground break-words">{company.data.legalName}</p>
        ) : company.isPending ? (
          <Skeleton className="h-6 w-48" />
        ) : null}
      </div>
      {notice ? (
        <p ref={noticeRef} tabIndex={-1} role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
          {notice}
        </p>
      ) : null}
      {failed && list.error?.status !== 404 ? <ToggleProblem failure={failed} /> : null}
      {body}
    </section>
  );
}
