// R4 T530 (FR-030, FR-031, FR-040): «Mis reservas», próximas y pasadas. Lo guardado dice cuánto falta, sin anunciarlo
// cada segundo; al acabarse se lee «Vencida» sin recargar.
import { BOOKING_LISTS, type BookingListName } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows } from '@/components/ui/skeleton';
import { useCompanies } from '@/features/companies/api';
import { longDate } from '@/features/public/dates';
import { money } from '@/features/public/money';
import { type ReadBooking, useBookings } from './api';
import { StatusBadge } from './status';
import { clock, localOf, useSecondsLeft } from './time';

const PAST = 'pasadas';

function Row({ booking }: { booking: ReadBooking }) {
  const { t } = useTranslation('catalog');
  // La hora en que se acaba, contada en este aparato desde cuando llegó la respuesta.
  const seconds = useSecondsLeft(booking.readAt + (booking.expiresInSeconds ?? 0) * 1000);
  const pending = booking.status === 'HELD' && !!booking.paymentPending;
  const held = booking.status === 'HELD' && !pending && seconds > 0;
  const status = booking.status === 'HELD' && !held && !pending ? 'EXPIRED' : booking.status;
  const from = localOf(booking.from, booking.timeZone);
  const to = localOf(booking.to, booking.timeZone);
  return (
    <li className="relative grid gap-1.5 rounded-xl border bg-background p-4 hover:bg-soft">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="min-w-0 font-semibold [overflow-wrap:anywhere]">
          {/* Toda la tarjeta lleva al detalle. */}
          <Link to={`/cuenta/reservas/${booking.id}`} className="underline-offset-4 after:absolute after:inset-0 hover:underline">
            {booking.title}
          </Link>
        </h2>
        <StatusBadge status={status} />
      </div>
      {booking.onBehalfOf ? (
        <p className="text-sm font-medium [overflow-wrap:anywhere]">{t('bookings.onBehalfCard', { name: booking.onBehalfOf })}</p>
      ) : null}
      {booking.bookedBy ? (
        <p className="text-sm [overflow-wrap:anywhere]">{t('bookings.bookedByCard', { name: booking.bookedBy })}</p>
      ) : null}
      <p className="text-sm first-letter:uppercase">{longDate(from.slice(0, 10))}</p>
      <p className="text-sm">
        {t(from.slice(0, 10) === to.slice(0, 10) ? 'pick.chosen' : 'pick.chosenNextDay', {
          from: from.slice(11),
          to: to.slice(11),
        })}
      </p>
      {held && !booking.byOther ? (
        <p className="text-sm">
          {t('hold.left')} <span className="font-semibold tabular-nums">{clock(seconds)}</span> {t('hold.minutes')}
        </p>
      ) : null}
      {booking.annulReason ? <p className="text-sm font-medium">{t('bookings.notAvailable.title')}</p> : null}
      {pending && !booking.byOther ? <p className="text-sm font-medium">{t('pay.pending')}</p> : null}
      <p className="font-semibold tabular-nums">{money({ amount: booking.total, currency: booking.currency })}</p>
    </li>
  );
}

function List({ when, companyId }: { when: BookingListName; companyId: string }) {
  const { t } = useTranslation('catalog', { keyPrefix: 'bookings' });
  const query = useBookings(when, companyId);
  const list = useRef<HTMLUListElement>(null);
  // Al llegar más, el foco va a la primera nueva: el botón puede haber desaparecido.
  const before = useRef<number | null>(null);
  const count = query.data?.items.length ?? 0;
  const box = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  // El aviso puede quitarse con su botón: el foco se queda en la lista.
  const again = async () => {
    setAsking(true);
    await query.refetch();
    setAsking(false);
    box.current?.focus();
  };
  useEffect(() => {
    if (before.current === null || count <= before.current) return;
    list.current?.querySelectorAll('a')[before.current]?.focus();
    before.current = null;
  }, [count]);
  if (query.isPending) {
    return (
      <LoadingBlock label={t('loading')}>
        <SkeletonRows rows={3} />
      </LoadingBlock>
    );
  }
  if (!query.data) {
    return (
      <div className="grid justify-items-start gap-2">
        <p role="alert">{t('unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void query.refetch()}>
          {t('retry')}
        </Button>
      </div>
    );
  }
  const { items, businessUnavailable } = query.data;
  const partial = businessUnavailable ? (
    <div className="grid justify-items-start gap-2 rounded-xl border border-destructive bg-destructive-soft p-4">
      <p className="font-medium">{t('businessUnavailable')}</p>
      <Button type="button" variant="outline" disabled={asking} onClick={() => void again()}>
        {t(asking ? 'retrying' : 'retry')}
      </Button>
    </div>
  ) : null;
  const shown =
    items.length === 0 ? (
      when === 'past' ? (
        <p>{t('nothing')}</p>
      ) : (
        <div className="grid justify-items-start gap-2 rounded-xl border bg-background p-5">
          <p className="font-semibold">{t('empty')}</p>
          <p className="text-sm text-muted-foreground">{t('emptyHint')}</p>
          <Button asChild>
            <Link to="/">{t('search')}</Link>
          </Button>
        </div>
      )
    ) : (
      <ul ref={list} className="grid gap-3">
        {items.map((booking) => (
          <Row key={booking.id} booking={booking} />
        ))}
      </ul>
    );
  return (
    <div ref={box} tabIndex={-1} className="grid gap-4 outline-none">
      {partial}
      {/* Vacía y sin poder saber lo del negocio, no se afirma que no hay ninguna. */}
      {items.length === 0 && partial ? null : shown}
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
    </div>
  );
}

export function BookingsPage() {
  const { t } = useTranslation('catalog', { keyPrefix: 'bookings' });
  const [params, setParams] = useSearchParams();
  const when: BookingListName = params.get('lista') === PAST ? 'past' : 'upcoming';
  const companyId = params.get('negocio') ?? '';
  const companies = useCompanies().data ?? [];
  const show = (list: BookingListName, company: string) =>
    setParams(
      { ...(list === 'past' ? { lista: PAST } : {}), ...(company ? { negocio: company } : {}) },
      { replace: true },
    );
  useEffect(() => {
    document.title = `${t('title')} · SpaceGlobal 360`;
    return () => {
      document.title = 'SpaceGlobal 360';
    };
  }, [t]);
  return (
    <div className="grid gap-5">
      <h1 className="text-[26px] leading-[1.15] font-semibold tracking-tight">{t('title')}</h1>
      <div role="group" aria-label={t('which')} className="flex flex-wrap gap-2">
        {BOOKING_LISTS.map((list) => (
          <Button
            key={list}
            type="button"
            variant={list === when ? 'default' : 'outline'}
            aria-pressed={list === when}
            onClick={() => show(list, companyId)}
          >
            {t(list)}
          </Button>
        ))}
      </div>
      {/* R4 (FR-031): con un negocio, se puede ver solo lo hecho a su nombre. */}
      {companies.length > 0 || companyId ? (
        <label className="grid max-w-sm gap-1 text-sm font-medium">
          {t('whose')}
          <select
            value={companyId}
            className="min-h-11 w-full min-w-0 rounded-md border bg-background px-3 text-base font-normal focus-visible:outline-2"
            onChange={(event) => show(when, event.target.value)}
          >
            <option value="">{t('all')}</option>
            {companies.map((company) => (
              <option key={company.id} value={company.id}>
                {company.legalName}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <List key={`${when}|${companyId}`} when={when} companyId={companyId} />
    </div>
  );
}
