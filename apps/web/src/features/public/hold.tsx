// R4 T525 (FR-010, FR-014, FR-040): «Reservar» guarda el horario 15 minutos. El tiempo que falta se dice con texto que
// cambia cada segundo pero no se anuncia cada segundo, y el foco pasa a cada aviso. Se paga en el detalle de la reserva.
import {
  addMinutes,
  type Booking,
  bookingSchema,
  HOLD_MINUTES,
  hasUnits,
  minutesBetween,
  type PublicOffer,
} from '@spaceglobal/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/focused-notice';
import { ApiError, request, useMe } from '@/features/account/api';
import { bookingsKey, currentKey, useBooking, useCurrentBooking } from '@/features/bookings/api';
import { clock, localOf, useSecondsLeft } from '@/features/bookings/time';
import { RESERVATIONS_API } from '@/features/catalog/reservations-api';
import { useAvailability } from './api';
import type { Choice } from './booking';
import { longDate } from './dates';
import { money } from './money';

export interface Wanted {
  from: string;
  to: string;
  quantity: number;
  expectedTotal: string;
  /** R4 (FR-020): el negocio a cuyo nombre se reserva; sin él, a nombre propio. */
  onBehalfOfCompanyId?: string;
}

export interface Held {
  booking: Booking;
  wanted: Wanted;
  /** Cuándo se acaba, según el reloj de este aparato contado desde lo que dijo el servidor. */
  until: number;
}

/** Los errores que la pantalla sabe decir; cualquier otro es «no se pudo guardar». */
const REFUSALS = [
  'TAKEN',
  'PRICE_CHANGED',
  'INTERNAL_ACCOUNT',
  'OWN_COMPANY',
  'NOT_BOOKABLE',
  'OUT_OF_SCHEDULE',
  'TOO_SOON',
  'TOO_FAR',
  'BELOW_MINIMUM',
  'OVER_CAPACITY',
  'OUT_OF_STOCK',
  'SERVICE_UNAVAILABLE',
  'HOLD_LIMIT',
  'PAYMENT_IN_PROGRESS',
  'COMPANY_SUSPENDED',
  'NOT_AUTHORIZED_FOR_COMPANY',
  'PUBLIC_NAME_REQUIRED',
] as const;
export type Refusal = (typeof REFUSALS)[number] | 'FAILED';

/**
 * Guardar y lo que pasó. El mismo pedido lleva el mismo id: repetirlo tras un corte no guarda dos veces. El horario
 * guardado lo dice el servidor, así que se ve también después de recargar o en otro navegador.
 */
export function useHold(offerId: string) {
  const client = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const current = useCurrentBooking();
  /** Lo último que se guardó o se pidió ver aquí. */
  const [viewed, setViewed] = useState<Held | null>(null);
  /** Si se está viendo lo guardado o se volvió a la oferta. */
  const [open, setOpen] = useState(false);
  /** Volvió de ver lo guardado: el foco va al aviso. Al cargar la página, no: la bajaría sin que nadie lo pida. */
  const [returned, setReturned] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  /** Con HOLD_LIMIT: cuántos minutos faltan. */
  const [wait, setWait] = useState(1);
  const attempt = useRef({ key: '', id: '' });
  const mutation = useMutation({
    mutationFn: (wanted: Wanted) => {
      const key = JSON.stringify(wanted);
      if (attempt.current.key !== key) attempt.current = { key, id: crypto.randomUUID() };
      const body = JSON.stringify({ id: attempt.current.id, offerId, ...wanted });
      return request('/bookings', (d) => bookingSchema.parse(d), { method: 'POST', body }, RESERVATIONS_API);
    },
    onMutate: () => {
      setRefusal(null);
      setReturned(false);
    },
    onSuccess: (booking, wanted) => {
      attempt.current = { key: '', id: '' };
      if (booking.status === 'HELD') client.setQueryData(currentKey(userId), { booking });
      setViewed({ booking, wanted, until: Date.now() + (booking.expiresInSeconds ?? 0) * 1000 });
      setOpen(true);
    },
    onError: (error) => {
      const code = error instanceof ApiError ? error.code : '';
      if (error instanceof ApiError) setWait(Math.max(1, Math.ceil((error.retryAfterSeconds ?? 60) / 60)));
      // Lo guardado antes sigue apartado; solo se deja de ver.
      setOpen(false);
      setRefusal(REFUSALS.find((known) => known === code) ?? 'FAILED');
      // Puede que ya no pueda reservar por ese negocio: se vuelve a preguntar por cuáles sí.
      if (code.includes('COMPANY')) void client.invalidateQueries({ queryKey: ['companies', userId], exact: true });
    },
    // Lo que estaba libre pudo cambiar, haya salido bien o no.
    onSettled: () => refresh(),
  });
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: bookingsKey(userId) }),
      ...['availability', 'quote'].map((what) => client.invalidateQueries({ queryKey: ['public', what, offerId] })),
    ]);
  const saved = current.data?.booking ?? null;
  const mine: Held | null =
    saved && saved.offerId === offerId
      ? {
          booking: saved,
          wanted: {
            from: localOf(saved.from, saved.timeZone),
            to: localOf(saved.to, saved.timeZone),
            quantity: saved.quantity,
            expectedTotal: saved.total,
            ...(saved.onBehalfOfCompanyId ? { onBehalfOfCompanyId: saved.onBehalfOfCompanyId } : {}),
          },
          until: current.dataUpdatedAt + (saved.expiresInSeconds ?? 0) * 1000,
        }
      : null;
  return {
    /** El horario guardado en esta oferta. */
    held: mine,
    /** Lo que se está viendo en lugar de la oferta. */
    viewed: open ? viewed : null,
    /** El horario guardado en otra oferta: al guardar aquí, se suelta. */
    elsewhere:
      saved && saved.offerId !== offerId
        ? { booking: saved, until: current.dataUpdatedAt + (saved.expiresInSeconds ?? 0) * 1000 }
        : null,
    returned,
    refusal,
    wait,
    saving: mutation.isPending,
    save: (wanted: Wanted) => mutation.mutate(wanted),
    see: (held: Held) => {
      setViewed(held);
      setOpen(true);
    },
    dismiss: () => setRefusal(null),
    leave: () => {
      setOpen(false);
      setReturned(true);
      setRefusal(null);
    },
    /** Se acabó mientras miraba la oferta: ya no es suyo, y vuelve a salir libre. */
    expired: () => {
      client.setQueryData(currentKey(userId), { booking: null });
      void refresh();
    },
  };
}

/** Hasta tres periodos del mismo largo y el mismo día que la cuadrícula muestra libres, los más cercanos. */
function nearby(slots: Array<{ start: string; state: string }>, from: string, to: string) {
  const free = new Set(slots.filter((s) => s.state !== 'TAKEN').map((s) => s.start));
  const length = minutesBetween(from, to);
  const starts = slots
    .map((s) => s.start)
    .filter((start) => start.startsWith(from.slice(0, 10)) && start !== from)
    .filter((start) => Array.from({ length: length / 30 }, (_, i) => addMinutes(start, i * 30)).every((s) => free.has(s)));
  return starts
    .sort((a, b) => Math.abs(minutesBetween(from, a)) - Math.abs(minutesBetween(from, b)))
    .slice(0, 3)
    .sort()
    .map((start) => ({ from: start, to: addMinutes(start, length) }));
}

export function RefusalNotice({
  refusal,
  wait,
  offer,
  choice,
  onPick,
}: {
  refusal: Refusal;
  wait: number;
  offer: PublicOffer;
  choice: Choice;
  onPick: (choice: Choice) => void;
}) {
  const { t } = useTranslation('catalog', { keyPrefix: 'hold' });
  const quantity = !offer.space && choice.quantity > 1 ? choice.quantity : undefined;
  const grid = useAvailability(offer.card.id, choice.date, quantity);
  const others =
    refusal === 'TAKEN' && choice.from && choice.to && grid.data ? nearby(grid.data.slots, choice.from, choice.to) : [];
  return (
    <Notice className="border-destructive bg-destructive-soft text-sm">
      <p className="font-semibold">{t(`refusals.${refusal}`, { count: wait })}</p>
      {others.length > 0 ? (
        <>
          <p>{t('nearby')}</p>
          <div className="flex flex-wrap gap-2">
            {others.map(({ from, to }) => (
              <Button
                key={from}
                type="button"
                variant="outline"
                onClick={() => onPick({ ...choice, anchor: null, from, to })}
              >
                {t('range', { from: from.slice(11), to: to.slice(11) })}
              </Button>
            ))}
          </div>
        </>
      ) : null}
    </Notice>
  );
}

/** En la oferta: su horario guardado, y que al guardar otro se suelta. */
export function HeldNotice({
  held,
  focus,
  onSee,
  onExpired,
}: {
  held: Held;
  focus: boolean;
  onSee: () => void;
  onExpired: () => void;
}) {
  const { t } = useTranslation('catalog', { keyPrefix: 'hold' });
  const paying = !!held.booking.paymentPending;
  // Con un pago sin respuesta no vence: el tiempo no lo suelta.
  const over = useSecondsLeft(held.until) === 0 && !paying;
  const done = useRef(onExpired);
  useEffect(() => {
    done.current = onExpired;
  });
  useEffect(() => {
    if (over) done.current();
  }, [over]);
  const { from, to } = held.wanted;
  return (
    <Notice focus={focus} className="justify-items-start border-primary bg-soft">
      <p>{t(paying ? 'minePaying' : 'mine', { date: longDate(from.slice(0, 10)), from: from.slice(11), to: to.slice(11) })}</p>
      <Button type="button" variant="outline" onClick={onSee}>
        {t('see')}
      </Button>
    </Notice>
  );
}

/** Tiene un horario guardado en otra oferta: se avisa antes de que guardar aquí lo suelte. */
export function ElsewhereNotice({ booking, until }: { booking: Booking; until: number }) {
  const { t } = useTranslation('catalog', { keyPrefix: 'hold' });
  const over = useSecondsLeft(until) === 0;
  const paying = !!booking.paymentPending;
  // Ya se soltó solo: no hay nada que avisar.
  if (over && !paying) return null;
  return (
    <div className="grid justify-items-start gap-1 rounded-lg border border-primary bg-soft p-3 text-sm">
      <p className="[overflow-wrap:anywhere]">{t(paying ? 'other_paying' : 'other_offer', { title: booking.title })}</p>
      <Link to={`/cuenta/reservas/${booking.id}`} className="inline-flex min-h-11 items-center font-semibold underline">
        {t('seeOther')}
      </Link>
    </div>
  );
}

/**
 * Lo guardado ya no lo está. Antes de decir que se acabó el tiempo se pregunta por qué: si lo soltó la suspensión del
 * negocio (FR-025), se dice eso y no se ofrece guardarlo otra vez.
 */
function ExpiredView({
  bookingId,
  range,
  saving,
  onAgain,
  onBack,
}: {
  bookingId: string;
  range: { from: string; to: string };
  saving: boolean;
  onAgain: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation('catalog', { keyPrefix: 'hold' });
  const unavailable = useTranslation('catalog', { keyPrefix: 'bookings.notAvailable' }).t;
  const pay = useTranslation('catalog', { keyPrefix: 'pay' }).t;
  const detail = useBooking(bookingId);
  // Lo que hubiera en memoria es de antes; sin conexión no se puede saber y queda el aviso de siempre.
  const asking = !detail.isFetchedAfterMount && !detail.isError && detail.fetchStatus !== 'paused';
  const gone = !!detail.data?.annulReason;
  const refund = detail.data?.refund;
  // La pagó, o la está pagando, en otra pestaña.
  const paying = !!detail.data?.paymentPending;
  const paid = detail.data?.status === 'CONFIRMED' || detail.data?.status === 'COMPLETED';

  if (asking) {
    return (
      <p role="status" className="max-w-2xl">
        {t('checking')}
      </p>
    );
  }
  if (paid || paying) {
    return (
      <section aria-labelledby="held-title" className="grid max-w-2xl gap-4">
        <Notice key="paid" className="border-primary bg-soft">
          <h2 id="held-title" className="text-xl font-semibold">
            {pay(paid ? 'confirmed' : 'pending')}
          </h2>
        </Notice>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link to={`/cuenta/reservas/${bookingId}`}>{t(paid ? 'seeBooking' : 'seePayment')}</Link>
          </Button>
          <Button type="button" variant="outline" onClick={onBack}>
            {t('other')}
          </Button>
        </div>
      </section>
    );
  }
  return (
    <section aria-labelledby="held-title" className="grid max-w-2xl gap-4">
      <Notice key={gone ? 'unavailable' : 'expired'} className="border-destructive bg-destructive-soft">
        <h2 id="held-title" className="text-xl font-semibold">
          {gone ? unavailable('title') : t('expiredTitle', { minutes: HOLD_MINUTES })}
        </h2>
        <p>
          {!gone
            ? t('expired', range)
            : refund
              ? unavailable('refunded', { amount: money({ amount: refund.amount, currency: 'USD' }) })
              : unavailable('released')}
        </p>
      </Notice>
      <div className="flex flex-wrap gap-3">
        {gone ? null : (
          <Button type="button" disabled={saving} onClick={onAgain}>
            {t(saving ? 'saving' : 'again')}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onBack}>
          {t('other')}
        </Button>
      </div>
    </section>
  );
}

export function HeldView({
  offer,
  held,
  saving,
  onAgain,
  onBack,
}: {
  offer: PublicOffer;
  held: Held;
  saving: boolean;
  onAgain: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation('catalog', { keyPrefix: 'hold' });
  const total = useTranslation('catalog', { keyPrefix: 'total' }).t;
  const terms = useTranslation('catalog').t;
  const { booking, wanted } = held;
  const seconds = useSecondsLeft(held.until);
  const paying = !!booking.paymentPending;
  const expired = !paying && (booking.status !== 'HELD' || seconds === 0);
  const amount = (value: string) => money({ amount: value, currency: 'USD' });
  const { from, to } = wanted;

  if (expired) {
    return (
      <ExpiredView
        bookingId={booking.id}
        range={{ from: from.slice(11), to: to.slice(11) }}
        saving={saving}
        onAgain={onAgain}
        onBack={onBack}
      />
    );
  }

  const rows: Array<[string, string]> = [
    [t('date'), longDate(from.slice(0, 10))],
    [
      t('time'),
      terms(from.slice(0, 10) === to.slice(0, 10) ? 'pick.chosen' : 'pick.chosenNextDay', {
        from: from.slice(11),
        to: to.slice(11),
      }),
    ],
    [t(offer.space ? 'people' : hasUnits(offer.card.kind) ? 'units' : 'services'), String(booking.quantity)],
  ];
  if (booking.onBehalfOf) rows.unshift([t('onBehalf'), booking.onBehalfOf]);
  return (
    <section aria-labelledby="held-title" className="grid max-w-2xl gap-4">
      <Notice key="held" className="border-primary bg-soft">
        <h2 id="held-title" className="text-xl font-semibold">
          {t('title')}
        </h2>
        <p>{t('kept')}</p>
        {paying ? (
          <p>{terms('pay.pending')}</p>
        ) : (
          <p>
            {t('left')} <span className="text-lg font-semibold tabular-nums">{clock(seconds)}</span> {t('minutes')}
          </p>
        )}
      </Notice>
      {/* Solo cambia una vez: al entrar en el último minuto. */}
      <p aria-live="polite" className="sr-only">
        {seconds <= 60 ? t('lastMinute') : ''}
      </p>
      <dl className="grid gap-1 border-y py-3">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium first-letter:uppercase">{value}</dd>
          </div>
        ))}
        {booking.breakdown.map((line) => (
          <div key={line.discountPercent} className="flex justify-between gap-3 text-sm">
            <dt>
              {total('line', { count: line.hours })}
              {line.discountPercent > 0 ? ` ${total('discounted', { percent: line.discountPercent })}` : ''}
            </dt>
            <dd className="tabular-nums">{amount(line.amount)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 text-lg font-semibold">
          <dt>{total('label')}</dt>
          <dd className="tabular-nums">{amount(booking.total)}</dd>
        </div>
      </dl>
      <p>
        <span className="font-semibold">{terms(`cancellations.${booking.cancellation}`)}.</span>{' '}
        {terms(`refunds.${booking.cancellation}`)}
      </p>
      {booking.conditions ? <p className="whitespace-pre-line [overflow-wrap:anywhere]">{booking.conditions}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link to={`/cuenta/reservas/${booking.id}`}>{t(paying ? 'seePayment' : 'toPay')}</Link>
        </Button>
        <Button type="button" variant="outline" onClick={onBack}>
          {t('back')}
        </Button>
        <Button asChild variant="outline">
          <Link to="/cuenta/reservas">{t('list')}</Link>
        </Button>
      </div>
    </section>
  );
}
