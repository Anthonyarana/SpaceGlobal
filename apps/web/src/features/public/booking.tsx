// R4 T513 (FR-002 a FR-006, FR-040): en la ficha, el día, la cuadrícula de medias horas, el total y su desglose, o qué
// regla no se cumple. Cada hora dice con texto cómo está, además del color; el amarillo es solo para la hora ociosa.
import {
  addMinutes,
  BOOKING_DAYS_MAX,
  hasUnits,
  isService,
  MINIMUM_HOURS_MAX,
  type PublicOffer,
  type SlotState,
} from '@spaceglobal/contracts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { useAvailability, useQuote } from './api';
import { addDays, dateText, longDate, todayIn } from './dates';
import { money } from './money';
import { periodOf, readFilters } from './search';

export interface Choice {
  date: string;
  quantity: number;
  /** La primera media hora marcada, mientras se elige la última. */
  anchor: string | null;
  from: string | null;
  to: string | null;
}

/** El horario que la persona ya tiene guardado en esta oferta, con el tiempo libre que arrastra. */
export interface Own {
  from: string;
  to: string;
  gapMinutes: number;
}

/** Si ese periodo se cruza con lo suyo, contando el tiempo libre de antes y de después. */
export const overlaps = (own: Own | null, from: string | null, to: string | null) =>
  !!own && !!from && !!to && from < addMinutes(own.to, own.gapMinutes) && to > addMinutes(own.from, -own.gapMinutes);

/** Quien llega desde una búsqueda con fecha ve ese horario ya elegido, con lo que pidió. */
export function useChoice(offer: PublicOffer) {
  const today = todayIn(offer.timeZone);
  const [params] = useSearchParams();
  const state = useState<Choice>(() => {
    const searched = readFilters(params);
    const period = periodOf(searched);
    const usable = !!period && searched.date >= today && searched.date <= addDays(today, BOOKING_DAYS_MAX);
    const most = offer.space ? offer.space.capacity : offer.quantity;
    return {
      date: usable ? searched.date : addDays(today, 1),
      // En un espacio son las personas.
      quantity: Math.min(Number(searched.quantity || 1), Math.max(1, most)),
      anchor: null,
      from: usable ? period.from : null,
      to: usable ? period.to : null,
    };
  });
  return { today, choice: state[0], setChoice: state[1] };
}

interface Props {
  offer: PublicOffer;
  today: string;
  choice: Choice;
  setChoice: (choice: Choice) => void;
  own?: Own | null;
}

const STYLES: Record<SlotState | 'PICKED' | 'MINE', string> = {
  MINE: 'border-2 border-primary bg-soft hover:bg-menu',
  FREE: 'border-input bg-background hover:bg-soft',
  OFF_PEAK: 'border-idle bg-idle text-brand-foreground',
  TAKEN: 'border-border bg-muted text-muted-foreground',
  PICKED: 'border-primary bg-primary text-primary-foreground',
};

export function Picker({ offer, today, choice, setChoice, own = null }: Props) {
  const { t } = useTranslation('catalog', { keyPrefix: 'pick' });
  const { card, space } = offer;
  const { date, quantity } = choice;
  const byQuantity = !space && (hasUnits(card.kind) || isService(card.kind)) && offer.quantity > 1;
  const query = useAvailability(card.id, date, byQuantity ? quantity : undefined);
  // Las personas de un espacio no cambian qué horas están libres, pero se guardan con la reserva.
  const [people, setPeople] = useState(String(quantity));

  const nextDate = addDays(date, 1);
  const all = query.data?.slots ?? [];
  const day = all.filter((s) => s.start.startsWith(date));
  // Lo que sigue pasada la medianoche, sin huecos.
  const next: typeof day = [];
  if (day.at(-1)?.start === `${date}T23:30`) {
    for (const slot of all.filter((s) => s.start.startsWith(nextDate))) {
      if (slot.start !== addMinutes(`${nextDate}T00:00`, next.length * 30)) break;
      next.push(slot);
    }
  }
  // Las del día siguiente salen mientras se elige la última hora, o si el horario llega hasta ellas, y solo hasta 24 horas
  // después: siempre a la vista, en un lugar abierto todo el día, eran otras 48 y dos veces cada hora.
  const crosses = !!choice.anchor || (!!choice.to && choice.to > `${nextDate}T00:00`);
  const limit = choice.from && crosses ? addMinutes(choice.from, MINIMUM_HOURS_MAX * 60) : '';
  const later = next.filter((s) => s.start < limit);
  const shown = [...day, ...later];

  const last = addDays(today, BOOKING_DAYS_MAX);
  const inRange = (value: string) => value >= today && value <= last;
  // Lo que se va escribiendo en «Otra fecha»: con el teclado, a medio escribir pasa por fechas que no valen.
  const [typed, setTyped] = useState(date);
  const [outOfRange, setOutOfRange] = useState(false);
  const goTo = (value: string) => {
    setTyped(value);
    setOutOfRange(false);
    if (inRange(value) && value !== date) setChoice({ ...choice, date: value, anchor: null, from: null, to: null });
  };
  // Lo ocupado por su propio horario se puede elegir: al guardar otro, ese se suelta. El servidor tiene la última palabra.
  const mine = (slot: (typeof day)[number]) =>
    slot.state === 'TAKEN' && overlaps(own, slot.start, addMinutes(slot.start, 30));
  const taken = (slot: (typeof day)[number]) => slot.state === 'TAKEN' && !mine(slot);
  /** El primer toque marca el comienzo; el segundo, el final, si todo lo del medio está libre. */
  const pick = (start: string) => {
    const end = addMinutes(start, 30);
    const { anchor } = choice;
    if (anchor && start >= anchor) {
      const between = shown.filter((s) => s.start >= anchor && s.start <= start);
      const whole =
        between.every((s, i) => !taken(s) && s.start === addMinutes(anchor, i * 30)) &&
        between.at(-1)?.start === start;
      if (whole) return setChoice({ ...choice, anchor: null, from: anchor, to: end });
    }
    setChoice({ ...choice, anchor: start, from: start, to: end });
  };

  const grid = (slots: typeof day) => (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] gap-2">
      {slots.map((slot) => {
        // Lo que otra persona tomó deja de verse elegido: dice «Ocupada».
        const picked =
          !taken(slot) && !!choice.from && !!choice.to && slot.start >= choice.from && slot.start < choice.to;
        const state = picked ? 'PICKED' : mine(slot) ? 'MINE' : slot.state;
        return (
          <li key={slot.start}>
            <button
              type="button"
              disabled={taken(slot)}
              aria-pressed={picked}
              onClick={() => pick(slot.start)}
              className={`grid min-h-12 w-full content-center rounded-lg border px-1 py-1 text-center focus-visible:outline-2 focus-visible:outline-offset-2 ${STYLES[state]}`}
            >
              <span className="font-semibold tabular-nums">{slot.start.slice(11)}</span>{' '}
              <span className="text-xs font-medium">{t(`states.${state}`)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <section aria-labelledby="pick-title" className="grid min-w-0 gap-4 border-b pb-6">
      <div className="grid gap-1">
        <h2 id="pick-title" className="text-xl font-semibold">
          {t('title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>
      <div role="group" aria-label={t('days')} className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === date}
            onClick={() => goTo(value)}
            className={`grid min-h-14 content-center rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2 ${value === date ? STYLES.PICKED : STYLES.FREE}`}
          >
            {/* El nombre del botón lleva lo que se ve: quien lo pide con la voz dice «mié 30». */}
            <span className="text-xs">{dateText(value, { weekday: 'short' })}</span>{' '}
            <span className="text-lg font-semibold">{Number(value.slice(8))}</span>{' '}
            <span className="sr-only">{dateText(value, { month: 'long' })}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <label className="grid gap-1.5 text-[15px] font-semibold">
          {t('otherDate')}
          <input
            type="date"
            value={typed}
            min={today}
            max={last}
            onChange={(e) => goTo(e.target.value)}
            onBlur={() => setOutOfRange(!inRange(typed))}
            aria-invalid={outOfRange || undefined}
            aria-describedby={outOfRange ? 'pick-date-error' : undefined}
            className="h-11 rounded-lg border border-input bg-background px-3 text-base font-normal aria-invalid:border-destructive"
          />
        </label>
        {byQuantity ? (
          <div role="group" aria-label={t('quantity')} className="grid gap-1.5">
            <span className="text-[15px] font-semibold">{t('quantity')}</span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                aria-label={t('less')}
                disabled={quantity <= 1}
                onClick={() => setChoice({ ...choice, quantity: quantity - 1 })}
              >
                −
              </Button>
              <span aria-live="polite" className="min-w-8 text-center text-lg font-semibold">
                {quantity}
              </span>
              <Button
                type="button"
                variant="outline"
                aria-label={t('more')}
                disabled={quantity >= offer.quantity}
                onClick={() => setChoice({ ...choice, quantity: quantity + 1 })}
              >
                +
              </Button>
              <span className="text-sm text-muted-foreground">{t('quantityHint', { max: offer.quantity })}</span>
            </div>
          </div>
        ) : null}
        {space && space.capacity > 1 ? (
          <div className="grid gap-1.5">
            <label htmlFor="pick-people" className="text-[15px] font-semibold">
              {t('people')}
            </label>
            <input
              id="pick-people"
              type="number"
              inputMode="numeric"
              min={1}
              max={space.capacity}
              value={people}
              onChange={(e) => {
                setPeople(e.target.value);
                const value = Number(e.target.value);
                if (Number.isInteger(value) && value >= 1 && value <= space.capacity) {
                  setChoice({ ...choice, quantity: value });
                }
              }}
              onBlur={() => setPeople(String(quantity))}
              aria-describedby="pick-people-hint"
              className="h-11 w-24 rounded-lg border border-input bg-background px-3 text-base font-normal"
            />
            <span id="pick-people-hint" className="text-sm text-muted-foreground">
              {t('peopleHint', { max: space.capacity })}
            </span>
          </div>
        ) : null}
      </div>
      {outOfRange ? (
        <p id="pick-date-error" role="alert" className="text-sm font-medium text-destructive">
          {t('dateRange', { first: longDate(today), last: longDate(last) })}
        </p>
      ) : null}
      {query.isPending ? (
        <LoadingBlock label={t('loading')} className="grid gap-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </LoadingBlock>
      ) : query.isError ? (
        <div className="grid justify-items-start gap-2">
          <p role="alert">{t('unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {t('retry')}
          </Button>
        </div>
      ) : day.length === 0 ? (
        <p role="status">{t('none')}</p>
      ) : (
        <>
          <h3 className="sr-only">{t('slots', { date: longDate(date) })}</h3>
          {grid(day)}
          {later.length > 0 ? (
            <>
              <h3 className="font-semibold">{t('nextDay')}</h3>
              {grid(later)}
            </>
          ) : null}
          {day.every((s) => s.state === 'TAKEN') ? <p role="status">{t('full')}</p> : null}
        </>
      )}
      {offer.discount ? (
        <p className="flex items-center gap-2 text-sm">
          <span aria-hidden="true" className="size-4 shrink-0 rounded bg-idle" />
          {t('offPeak', { percent: offer.discount.percent })}
        </p>
      ) : null}
    </section>
  );
}

/** La región viva está siempre: un lector de pantalla solo anuncia lo que cambia dentro de una que ya existía. */
export function Total(props: {
  offer: PublicOffer;
  choice: Choice;
  /** El aviso de «Reservar» ya dice que está ocupado: no se repite aquí. */
  refused?: boolean;
}) {
  const { t } = useTranslation('catalog');
  const { from, to } = props.choice;
  return (
    <div aria-live="polite" className="grid gap-2">
      {from && to ? (
        <>
          <p className="font-semibold">
            <span className="block first-letter:uppercase">{longDate(from.slice(0, 10))}</span>
            <span className="block">
              {t(from.slice(0, 10) === to.slice(0, 10) ? 'pick.chosen' : 'pick.chosenNextDay', {
                from: from.slice(11),
                to: to.slice(11),
              })}
            </span>
          </p>
          <Amount {...props} />
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t('total.pick')}</p>
      )}
    </div>
  );
}

function Amount({ offer, choice, refused = false }: { offer: PublicOffer; choice: Choice; refused?: boolean }) {
  const { t } = useTranslation('catalog', { keyPrefix: 'total' });
  const quantity = offer.space || choice.quantity === 1 ? undefined : choice.quantity;
  const query = useQuote(offer.card.id, choice.from, choice.to, quantity);
  if (query.isPending) {
    return (
      <LoadingBlock label={t('loading')}>
        <SkeletonRows rows={2} />
      </LoadingBlock>
    );
  }
  if (query.isError) return <p role="alert">{t('unavailable')}</p>;
  const quote = query.data;
  const amount = (value: string) => money({ amount: value, currency: 'USD' });
  return (
    <div className="grid gap-2 border-y py-3">
      <dl className="grid gap-1">
        {quote.breakdown.map((line) => (
          <div key={line.discountPercent} className="flex justify-between gap-3 text-sm">
            <dt>
              {t('line', { count: line.hours })}
              {line.discountPercent > 0 ? ` ${t('discounted', { percent: line.discountPercent })}` : ''}
            </dt>
            <dd className="tabular-nums">{amount(line.amount)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 text-lg font-semibold">
          <dt>{t('label')}</dt>
          <dd className="tabular-nums">{amount(quote.total)}</dd>
        </div>
      </dl>
      {quote.reason && !(refused && quote.reason === 'TAKEN') ? (
        <p className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
          {t(`reasons.${quote.reason}`, { count: offer.minimumHours })}
        </p>
      ) : null}
    </div>
  );
}
