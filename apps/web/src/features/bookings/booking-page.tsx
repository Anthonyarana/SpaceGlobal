// R4 T530 (FR-030, FR-031, FR-040): una reserva: qué, cuándo, cuánto y su historial. Si está guardada, cuánto falta; el
// foco pasa al aviso y el tiempo no se anuncia cada segundo.
import { type BookingDetail, HOLD_MINUTES } from '@spaceglobal/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { BackLink } from '@/components/ui/back-link';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/focused-notice';
import { LoadingBlock, SkeletonRows, SkeletonTitle } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { ZoneName } from '@/features/catalog/schedule-section';
import { dateText, longDate } from '@/features/public/dates';
import { money } from '@/features/public/money';
import { bookingsKey, useBooking } from './api';
import { StatusBadge } from './status';
import { clock, localOf, useSecondsLeft } from './time';

function Detail({ booking, readAt }: { booking: BookingDetail; readAt: number }) {
  const { t } = useTranslation('catalog');
  const client = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const seconds = useSecondsLeft(readAt + (booking.expiresInSeconds ?? 0) * 1000);
  const held = booking.status === 'HELD' && seconds > 0;
  const status = booking.status === 'HELD' && !held ? 'EXPIRED' : booking.status;
  // Si se acabó mientras la miraba, se le dice; una vencida de antes no lleva aviso.
  const [sawHeld] = useState(held);
  const lapsed = sawHeld && status === 'EXPIRED';
  useEffect(() => {
    if (lapsed) void client.invalidateQueries({ queryKey: bookingsKey(userId) });
  }, [lapsed, client, userId]);

  const from = localOf(booking.from, booking.timeZone);
  const to = localOf(booking.to, booking.timeZone);
  const amount = (value: string) => money({ amount: value, currency: booking.currency });
  const when = (instant: string) => {
    const local = localOf(instant, booking.timeZone);
    return `${dateText(local.slice(0, 10), { day: 'numeric', month: 'long', year: 'numeric' })}, ${local.slice(11)}`;
  };
  const range = { from: from.slice(11), to: to.slice(11) };

  return (
    <>
      <div className="grid justify-items-start gap-2">
        <h1 className="text-[26px] leading-[1.15] font-semibold tracking-tight [overflow-wrap:anywhere]">
          {booking.title}
        </h1>
        <StatusBadge status={status} />
      </div>
      {held ? (
        <Notice key="held" className="border-primary bg-soft">
          <p className="font-semibold">{t('bookings.kept')}</p>
          <p>
            {t('hold.left')} <span className="text-lg font-semibold tabular-nums">{clock(seconds)}</span>{' '}
            {t('hold.minutes')}
          </p>
          <p>{t('hold.noPayment')}</p>
        </Notice>
      ) : null}
      {lapsed ? (
        <Notice key="expired" className="border-destructive bg-destructive-soft">
          <p className="font-semibold">{t('hold.expiredTitle', { minutes: HOLD_MINUTES })}</p>
          <p>{t('hold.expired', range)}</p>
        </Notice>
      ) : null}
      {/* Solo cambia una vez: al entrar en el último minuto. */}
      <p aria-live="polite" className="sr-only">
        {held && seconds <= 60 ? t('hold.lastMinute') : ''}
      </p>
      <dl className="grid gap-1 rounded-xl border bg-background p-4">
        <dt className="text-muted-foreground">{t('bookings.when')}</dt>
        <dd className="font-medium">
          <span className="block first-letter:uppercase">{longDate(from.slice(0, 10))}</span>
          <span className="block">
            {t(from.slice(0, 10) === to.slice(0, 10) ? 'pick.chosen' : 'pick.chosenNextDay', range)}
          </span>
          <span className="block text-sm font-normal text-muted-foreground">
            <ZoneName timeZone={booking.timeZone} />
          </span>
        </dd>
        <dt className="pt-2 text-muted-foreground">{t('pick.quantity')}</dt>
        <dd className="font-medium">{booking.quantity}</dd>
        <dt className="pt-2 text-muted-foreground">{t('total.label')}</dt>
        <dd className="text-lg font-semibold tabular-nums">{amount(booking.total)}</dd>
      </dl>
      <p>
        <span className="font-semibold">{t(`cancellations.${booking.cancellation}`)}.</span>{' '}
        {t(`refunds.${booking.cancellation}`)}
      </p>
      {booking.conditions ? <p className="whitespace-pre-line [overflow-wrap:anywhere]">{booking.conditions}</p> : null}
      <section aria-labelledby="history-title" className="grid gap-2">
        <h2 id="history-title" className="text-xl font-semibold">
          {t('bookings.history')}
        </h2>
        <ol className="grid">
          {booking.history.map((step) => (
            <li key={`${step.status}-${step.at}`} className="flex flex-wrap justify-between gap-x-3 border-b py-2 last:border-b-0">
              <span className="font-medium">{t(`bookings.status.${step.status}`)}</span>
              <span className="text-muted-foreground">{when(step.at)}</span>
            </li>
          ))}
        </ol>
      </section>
      <Button asChild variant="outline" className="justify-self-start">
        <Link to={`/ofertas/${booking.offerId}`}>{t('bookings.seeOffer')}</Link>
      </Button>
    </>
  );
}

export function BookingPage() {
  const { t } = useTranslation('catalog', { keyPrefix: 'bookings' });
  const { bookingId = '' } = useParams();
  const query = useBooking(bookingId);
  const back = <BackLink to="/cuenta/reservas">{t('title')}</BackLink>;
  if (query.isPending) {
    return (
      <div className="grid gap-5">
        {back}
        <LoadingBlock label={t('loadingOne')} className="grid gap-5">
          <SkeletonTitle />
          <SkeletonRows rows={3} />
        </LoadingBlock>
      </div>
    );
  }
  if (!query.data) {
    const gone = query.error?.status === 404;
    return (
      <div className="grid justify-items-start gap-3">
        {back}
        <h1 className="text-[26px] font-semibold">{t(gone ? 'goneTitle' : 'title')}</h1>
        <p role="alert">{t(gone ? 'gone' : 'unavailableOne')}</p>
        {gone ? null : (
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {t('retry')}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="grid gap-5">
      {back}
      <Detail key={query.data.id} booking={query.data} readAt={query.dataUpdatedAt} />
    </div>
  );
}
