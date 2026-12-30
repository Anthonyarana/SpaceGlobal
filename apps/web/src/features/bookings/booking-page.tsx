// R4 T530 (FR-030, FR-031, FR-040): una reserva: qué, cuándo, cuánto y su historial. Si está guardada, cuánto falta; el
// foco pasa al aviso y el tiempo no se anuncia cada segundo. Desde aquí se paga (6A).
import { type BookingDetail, HOLD_MINUTES, MAX_REJECTED_PAYMENTS } from '@spaceglobal/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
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
import { PayPanel, usePayment } from './payment';
import { StatusBadge } from './status';
import { clock, localOf, useSecondsLeft } from './time';

/** FR-017: la dirección exacta. Si no se pudo cargar, se reintenta y el foco vuelve aquí: el botón puede ya no estar. */
function AddressCard({
  address,
  business,
  read,
}: {
  address: string | undefined;
  business: boolean;
  read: () => Promise<unknown>;
}) {
  const { t } = useTranslation('catalog', { keyPrefix: 'bookings' });
  const card = useRef<HTMLElement>(null);
  const [asking, setAsking] = useState(false);
  const retry = async () => {
    setAsking(true);
    await read();
    setAsking(false);
    card.current?.focus();
  };
  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-labelledby="address-title"
      className="grid justify-items-start gap-2 rounded-xl border border-primary bg-soft p-4 focus-visible:outline-2"
    >
      <h2 id="address-title" className="text-xl font-semibold">
        {t('address')}
      </h2>
      {address ? (
        <>
          <p className="font-medium [overflow-wrap:anywhere]">{address}</p>
          <p className="text-sm text-muted-foreground">{t(business ? 'addressNoteBusiness' : 'addressNote')}</p>
        </>
      ) : (
        <>
          <p>{t('addressUnavailable')}</p>
          <Button type="button" variant="outline" disabled={asking} onClick={() => void retry()}>
            {t(asking ? 'retrying' : 'retry')}
          </Button>
        </>
      )}
    </section>
  );
}

function Detail({
  booking,
  readAt,
  read,
}: {
  booking: BookingDetail;
  readAt: number;
  read: Parameters<typeof usePayment>[1];
}) {
  const { t } = useTranslation('catalog');
  const client = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const seconds = useSecondsLeft(readAt + (booking.expiresInSeconds ?? 0) * 1000);
  const payment = usePayment(booking.id, read);
  // Con un pago del que no se sabe, sigue guardada aunque haya pasado su hora.
  const pending = booking.status === 'HELD' && !!booking.paymentPending;
  // Lo que no se pudo preguntar tampoco se da por vencido: puede estar cobrado.
  const unsure = booking.status === 'HELD' && payment.outcome === 'unknown';
  // Si el tiempo se acaba mientras se envía el pago, manda lo que responda el servidor, no este reloj.
  const held = booking.status === 'HELD' && !pending && (seconds > 0 || payment.paying);
  const status = booking.status === 'HELD' && !held && !pending && !unsure ? 'EXPIRED' : booking.status;
  // Si se acabó mientras la miraba, se le dice; una vencida de antes no lleva aviso.
  const [sawHeld] = useState(held);
  /** En algún momento no se supo cómo quedó un pago. */
  const [sawPending, setSawPending] = useState(pending);
  if ((pending || unsure) && !sawPending) setSawPending(true);
  const lapsed = (sawHeld || sawPending) && status === 'EXPIRED';
  // FR-025: lo que anuló o soltó la suspensión. Manda sobre cualquier otro aviso.
  const gone = !!booking.annulReason;
  /** Se volvió a preguntar al acabarse la cuenta: antes no se dice que se acabaron los minutos. */
  const [checked, setChecked] = useState(false);
  if (held && checked) setChecked(false);
  // R4 (FR-031): la de otra persona del negocio se ve; pagarla y los avisos de su tiempo son de quien la guardó.
  const others = !!booking.byOther;
  const confirmed = !others && status === 'CONFIRMED' && (payment.outcome === 'paid' || sawPending);
  // Mientras se envía, el panel sigue con «Pagando».
  const checking = !others && pending && !payment.paying;
  // «Sigue guardado» solo mientras lo está.
  const stillHeld = ['rejected', 'failed', 'notAuthorized', 'suspended'].includes(payment.outcome ?? '');
  const failure = unsure || (held && stillHeld) ? payment.outcome : null;
  // FR-013: con 10 rechazados no se ofrece pagar; el horario se suelta al acabarse el tiempo.
  const exhausted = held && !others && (!!booking.paymentsExhausted || payment.outcome === 'limit');
  const told = payment.outcome === 'expired' || payment.outcome === 'unavailable';
  useEffect(() => {
    if (lapsed) void client.invalidateQueries({ queryKey: bookingsKey(userId) }).then(() => setChecked(true));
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
      {others && status === 'HELD' ? (
        <Notice key="other" focus={false} className="border-primary bg-soft">
          <p className="font-semibold [overflow-wrap:anywhere]">
            {booking.bookedBy ? t('bookings.byOther', { name: booking.bookedBy }) : t('bookings.byOtherUnnamed')}
          </p>
        </Notice>
      ) : null}
      {held && !others ? (
        <Notice key="held" className="border-primary bg-soft">
          <p className="font-semibold">{t('bookings.kept')}</p>
          <p>
            {t('hold.left')} <span className="text-lg font-semibold tabular-nums">{clock(seconds)}</span>{' '}
            {t('hold.minutes')}
          </p>
        </Notice>
      ) : null}
      {confirmed ? (
        <Notice key="confirmed" className="border-primary bg-soft">
          <p className="font-semibold">{t('pay.confirmed')}</p>
          <p>{t('pay.confirmedDetail')}</p>
        </Notice>
      ) : null}
      {checking ? (
        <Notice key="pending" className="justify-items-start border-primary bg-soft">
          <p className="font-semibold">{t('pay.pending')}</p>
          <p>{t('pay.pendingDetail')}</p>
          <Button type="button" variant="outline" disabled={payment.checking} onClick={payment.check}>
            {t(payment.checking ? 'pay.checking' : 'pay.check')}
          </Button>
        </Notice>
      ) : null}
      {failure ? (
        <Notice key={failure} className="justify-items-start border-destructive bg-destructive-soft">
          <p className="font-semibold">{t(`pay.${failure}`)}</p>
          {unsure && !checking ? (
            <Button type="button" variant="outline" disabled={payment.checking} onClick={payment.check}>
              {t(payment.checking ? 'pay.checking' : 'pay.check')}
            </Button>
          ) : null}
        </Notice>
      ) : null}
      {exhausted ? (
        <Notice key="limit" className="border-destructive bg-destructive-soft">
          <p className="font-semibold">{t('pay.limit', { count: MAX_REJECTED_PAYMENTS })}</p>
          <p>{t('pay.limitDetail')}</p>
        </Notice>
      ) : null}
      {gone ? (
        <Notice key="unavailable" focus={sawHeld || sawPending} className="border-destructive bg-destructive-soft">
          <p className="font-semibold">{t('bookings.notAvailable.title')}</p>
          <p>
            {booking.refund
              ? t(`bookings.notAvailable.${booking.status === 'ANNULLED' ? 'annulled' : 'refunded'}`, {
                  amount: amount(booking.refund.amount),
                })
              : t(`bookings.notAvailable.${booking.status === 'ANNULLED' ? 'annulledPlain' : 'released'}`)}
          </p>
        </Notice>
      ) : told || (status === 'EXPIRED' && booking.refund) ? (
        <Notice key="released" focus={sawHeld || sawPending} className="border-destructive bg-destructive-soft">
          <p className="font-semibold">{t(`pay.${told ? (payment.outcome as 'expired' | 'unavailable') : 'expired'}`)}</p>
          {/* Con la devolución anotada se dice cuánto, también al volver otro día. */}
          <p>{booking.refund ? t('pay.refund', { amount: amount(booking.refund.amount) }) : t('pay.released')}</p>
        </Notice>
      ) : lapsed && !others && (checked || booking.status !== 'HELD') ? (
        <Notice key="lapsed" className="border-destructive bg-destructive-soft">
          <p className="font-semibold">{sawPending ? t('pay.expired') : t('hold.expiredTitle', { minutes: HOLD_MINUTES })}</p>
          {/* Si hubo un pago de por medio, no se afirma que no se cobró: se dice qué pasa si se cobró. */}
          <p>{sawPending ? t('pay.released') : t('hold.expired', range)}</p>
        </Notice>
      ) : null}
      {/* Solo cambia una vez: al entrar en el último minuto. */}
      <p aria-live="polite" className="sr-only">
        {held && !others && seconds <= 60 ? t('hold.lastMinute') : ''}
      </p>
      {booking.address || booking.addressUnavailable ? <AddressCard address={booking.address} business={!!booking.onBehalfOfCompanyId} read={read} /> : null}
      <dl className="grid gap-1 rounded-xl border bg-background p-4">
        {booking.onBehalfOf ? (
          <>
            <dt className="text-muted-foreground">{t('bookings.onBehalf')}</dt>
            <dd className="pb-2 font-medium [overflow-wrap:anywhere]">{booking.onBehalfOf}</dd>
          </>
        ) : null}
        {booking.bookedBy ? (
          <>
            <dt className="text-muted-foreground">{t('bookings.bookedBy')}</dt>
            <dd className="pb-2 font-medium [overflow-wrap:anywhere]">{booking.bookedBy}</dd>
          </>
        ) : null}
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
        <dt className="pt-2 text-muted-foreground">{t('bookings.quantity')}</dt>
        <dd className="font-medium">{booking.quantity}</dd>
        <dt className="pt-2 text-muted-foreground">{t('total.label')}</dt>
        <dd className="text-lg font-semibold tabular-nums">{amount(booking.total)}</dd>
      </dl>
      <section aria-labelledby="rules-title" className="grid gap-2">
        <h2 id="rules-title" className="text-xl font-semibold">
          {t('pay.rules')}
        </h2>
        <p>
          <span className="font-semibold">{t(`cancellations.${booking.cancellation}`)}.</span>{' '}
          {t(`refunds.${booking.cancellation}`)}
        </p>
        {booking.conditions ? (
          <p className="whitespace-pre-line [overflow-wrap:anywhere]">{booking.conditions}</p>
        ) : (
          <p>{t('pay.noConditions')}</p>
        )}
      </section>
      {!others && !exhausted && (held || (pending && payment.paying)) ? (
        <PayPanel booking={booking} paying={payment.paying} onPay={payment.pay} />
      ) : null}
      <section aria-labelledby="history-title" className="grid gap-2">
        <h2 id="history-title" className="text-xl font-semibold">
          {t('bookings.history')}
        </h2>
        <ol className="grid">
          {booking.history.map((step) => (
            <li key={`${step.status}-${step.at}`} className="flex flex-wrap justify-between gap-x-3 border-b py-2 last:border-b-0">
              <span className="font-medium">
                {/* Vencer por tiempo no es lo mismo que soltarla. */}
                {step.status === 'EXPIRED' && gone
                  ? t('bookings.notAvailable.history')
                  : step.status === 'EXPIRED' && step.by === 'PERSON'
                    ? t('bookings.released')
                    : t(`bookings.status.${step.status}`)}
              </span>
              <span className="text-muted-foreground">
                {when(step.at)} · {t(`bookings.by.${others && step.by === 'PERSON' ? 'OTHER' : step.by}`)}
              </span>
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
      <Detail key={query.data.id} booking={query.data} readAt={query.dataUpdatedAt} read={query.refetch} />
    </div>
  );
}
