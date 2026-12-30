// R4 T555 (FR-031, FR-032, FR-040): /negocios/:id/reservas y el detalle de cada una. Solo para quien administra. Aquí no
// se paga ni se cambia nada: se ve quién reservó, con su nombre y correo, qué, cuándo y por cuánto.
import type { ReceivedBooking, ReceivedDetail } from '@spaceglobal/contracts';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { BackLink } from '@/components/ui/back-link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows, SkeletonTitle } from '@/components/ui/skeleton';
import { ZoneName } from '@/features/catalog/schedule-section';
import { dateText, longDate } from '@/features/public/dates';
import { money } from '@/features/public/money';
import { useReceived, useReceivedBooking } from './received-api';
import { NewCount } from './received-card';
import { StatusBadge } from './status';
import { localOf } from './time';

/** La fecha y las horas con el reloj del lugar. */
function useWhen(booking: ReceivedBooking) {
  const { t } = useTranslation('catalog', { keyPrefix: 'pick' });
  const from = localOf(booking.from, booking.timeZone);
  const to = localOf(booking.to, booking.timeZone);
  const sameDay = from.slice(0, 10) === to.slice(0, 10);
  return {
    date: longDate(from.slice(0, 10)),
    time: t(sameDay ? 'chosen' : 'chosenNextDay', {
      from: from.slice(11),
      to: to.slice(11),
    }),
  };
}

const amount = (booking: ReceivedBooking) => money({ amount: booking.total, currency: booking.currency });

function Row({ companyId, booking }: { companyId: string; booking: ReceivedBooking }) {
  const { t } = useTranslation('catalog', { keyPrefix: 'received' });
  const { date, time } = useWhen(booking);
  return (
    <li className="relative grid gap-1.5 rounded-xl border bg-background p-4 hover:bg-soft">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="min-w-0 font-semibold [overflow-wrap:anywhere]">
          {/* Toda la tarjeta lleva al detalle. */}
          <Link
            to={`/negocios/${companyId}/reservas/${booking.id}`}
            className="underline-offset-4 after:absolute after:inset-0 hover:underline"
          >
            {booking.title}
          </Link>
        </h2>
        <span className="flex flex-wrap gap-2">
          {booking.isNew ? <Badge tone="wait">{t('new')}</Badge> : null}
          <StatusBadge status={booking.status} />
        </span>
      </div>
      {booking.bookedBy ? (
        <p className="[overflow-wrap:anywhere]">
          <span className="font-medium">{booking.bookedBy}</span>
          {booking.email ? <span className="block text-sm text-muted-foreground">{booking.email}</span> : null}
        </p>
      ) : (
        <p className="text-sm">{t('personUnavailable')}</p>
      )}
      {booking.forBusiness ? (
        <p className="text-sm font-medium [overflow-wrap:anywhere]">
          {booking.onBehalfOf ? t('byBusiness', { name: booking.onBehalfOf }) : t('byUnnamed')}
        </p>
      ) : null}
      <p className="text-sm first-letter:uppercase">{date}</p>
      <p className="text-sm">{time}</p>
      <p className="font-semibold tabular-nums">{amount(booking)}</p>
    </li>
  );
}

/** 403 y 404 no son «intenta de nuevo»: se dice qué pasa. */
function Problem({ status, fallback, retry }: { status: number | undefined; fallback: string; retry: () => void }) {
  const { t } = useTranslation('catalog', { keyPrefix: 'received' });
  const final = status === 403 ? t('forbidden') : status === 404 ? t('notFound') : null;
  return (
    <div className="grid justify-items-start gap-2">
      <p role="alert">{final ?? fallback}</p>
      {final ? null : (
        <Button type="button" variant="outline" onClick={retry}>
          {t('retry')}
        </Button>
      )}
    </div>
  );
}

export function ReceivedPage() {
  const { t } = useTranslation('catalog', { keyPrefix: 'received' });
  const { companyId = '' } = useParams();
  const query = useReceived(companyId);
  const list = useRef<HTMLUListElement>(null);
  // Al llegar más, el foco va a la primera nueva: el botón puede haber desaparecido.
  const before = useRef<number | null>(null);
  const count = query.data?.length ?? 0;
  useEffect(() => {
    if (before.current === null || count <= before.current) return;
    list.current?.querySelectorAll('a')[before.current]?.focus();
    before.current = null;
  }, [count]);
  useEffect(() => {
    document.title = `${t('title')} · SpaceGlobal 360`;
    return () => {
      document.title = 'SpaceGlobal 360';
    };
  }, [t]);
  // Con 403 o 404 no se siguen mostrando los datos que quedaban en la pestaña.
  const status = query.error?.status;
  const gone = status === 403 || status === 404;
  return (
    <div className="grid gap-5">
      <BackLink to={`/negocios/${companyId}`}>{t('back')}</BackLink>
      <h1 className="text-[26px] leading-[1.15] font-semibold tracking-tight">{t('title')}</h1>
      {query.isPending ? (
        <LoadingBlock label={t('loading')}>
          <SkeletonRows rows={3} />
        </LoadingBlock>
      ) : !query.data || gone ? (
        <Problem status={status} fallback={t('unavailable')} retry={() => void query.refetch()} />
      ) : query.data.length === 0 ? (
        <p>{t('empty')}</p>
      ) : (
        <>
          <NewCount companyId={companyId} />
          <ul ref={list} className="grid gap-3">
            {query.data.map((booking) => (
              <Row key={booking.id} companyId={companyId} booking={booking} />
            ))}
          </ul>
          {query.isFetchNextPageError ? <p role="alert">{t('unavailable')}</p> : null}
          {query.hasNextPage ? (
            <Button
              type="button"
              variant="outline"
              className="justify-self-center"
              disabled={query.isFetchingNextPage}
              onClick={() => {
                before.current = count;
                void query.fetchNextPage();
              }}
            >
              {t(query.isFetchingNextPage ? 'loadingMore' : 'more')}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

function Detail({ booking }: { booking: ReceivedDetail }) {
  const { t } = useTranslation('catalog');
  const { date, time } = useWhen(booking);
  const when = (instant: string) => {
    const local = localOf(instant, booking.timeZone);
    return `${dateText(local.slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' })}, ${local.slice(11)}`;
  };
  const term = 'pt-2 text-muted-foreground first:pt-0';
  return (
    <>
      <div className="grid justify-items-start gap-2">
        <h1 className="text-[26px] leading-[1.15] font-semibold tracking-tight [overflow-wrap:anywhere]">
          {booking.title}
        </h1>
        <StatusBadge status={booking.status} />
      </div>
      <dl className="grid gap-1 rounded-xl border bg-background p-4">
        <dt className={term}>{t('received.who')}</dt>
        <dd className="font-medium [overflow-wrap:anywhere]">{booking.bookedBy ?? t('received.personUnavailable')}</dd>
        {booking.email ? (
          <>
            <dt className={term}>{t('received.email')}</dt>
            <dd className="font-medium [overflow-wrap:anywhere]">
              <a href={`mailto:${booking.email}`} className="inline-flex min-h-11 items-center underline">
                {booking.email}
              </a>
            </dd>
          </>
        ) : null}
        {booking.forBusiness ? (
          <>
            <dt className={term}>{t('bookings.onBehalf')}</dt>
            <dd className="font-medium [overflow-wrap:anywhere]">{booking.onBehalfOf ?? t('received.unnamed')}</dd>
          </>
        ) : null}
        <dt className={term}>{t('bookings.when')}</dt>
        <dd className="font-medium">
          <span className="block first-letter:uppercase">{date}</span>
          <span className="block">{time}</span>
          <span className="block text-sm font-normal text-muted-foreground">
            <ZoneName timeZone={booking.timeZone} />
          </span>
        </dd>
        <dt className={term}>{t('bookings.quantity')}</dt>
        <dd className="font-medium">{booking.quantity}</dd>
        <dt className={term}>{t('total.label')}</dt>
        <dd className="text-lg font-semibold tabular-nums">{amount(booking)}</dd>
      </dl>
      <p>
        <span className="font-semibold">{t(`cancellations.${booking.cancellation}`)}.</span>{' '}
        {t(`received.refunds.${booking.cancellation}`)}
      </p>
      <section aria-labelledby="history-title" className="grid gap-2">
        <h2 id="history-title" className="text-xl font-semibold">
          {t('bookings.history')}
        </h2>
        <ol className="grid">
          {booking.history.map((step) => (
            <li
              key={`${step.status}-${step.at}`}
              className="flex flex-wrap justify-between gap-x-3 border-b py-2 last:border-b-0"
            >
              <span className="font-medium">{t(`bookings.status.${step.status}`)}</span>
              <span className="text-muted-foreground">
                {when(step.at)} · {t(`received.by.${step.by}`)}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

export function ReceivedBookingPage() {
  const { t } = useTranslation('catalog', { keyPrefix: 'received' });
  const { companyId = '', bookingId = '' } = useParams();
  const query = useReceivedBooking(companyId, bookingId);
  const status = query.error?.status;
  const gone = status === 403 || status === 404;
  return (
    <div className="grid gap-5">
      <BackLink to={`/negocios/${companyId}/reservas`}>{t('title')}</BackLink>
      {query.isPending ? (
        <LoadingBlock label={t('loadingOne')} className="grid gap-5">
          <SkeletonTitle />
          <SkeletonRows rows={3} />
        </LoadingBlock>
      ) : !query.data || gone ? (
        <>
          <h1 className="text-[26px] font-semibold">{t('one')}</h1>
          {status === 404 ? (
            <p role="alert">{t('bookingNotFound')}</p>
          ) : (
            <Problem status={status} fallback={t('unavailableOne')} retry={() => void query.refetch()} />
          )}
        </>
      ) : (
        <Detail key={query.data.id} booking={query.data} />
      )}
    </div>
  );
}
