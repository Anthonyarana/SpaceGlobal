// Tablero de horas: compara varias opciones a la misma hora. La hora se mueve con el dedo, el ratón o las flechas del
// teclado. Cada estado se reconoce por color y por forma: la hora ociosa sobresale y la ocupada lleva trama (RNF-019).
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { type HourState, OPENING, runsOf, SAMPLE_OFFERS, type SampleOffer } from './sample-day';

const HOURS = Array.from({ length: 14 }, (_, i) => OPENING + i);
const ROW = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 md:grid-cols-[176px_minmax(0,1fr)_112px]';
const STATES: Record<HourState, string> = { idle: 'bg-idle', free: 'hour-free', demand: 'bg-deep', busy: 'hour-busy' };
const clock = (hour: number) => `${hour}:00`;
const columns = { gridTemplateColumns: `repeat(${HOURS.length}, minmax(0, 1fr))` };

function OfferRow({ offer, hour }: { offer: SampleOffer; hour: number }) {
  const { t, i18n } = useTranslation();
  const index = hour - OPENING;
  const state = offer.hours[index] ?? 'busy';
  // En Ecuador el dólar se escribe "$12,60"; con "es" a secas saldría "12,60 US$".
  const region = i18n.language === 'es' ? 'es-EC' : i18n.language;
  const money = (value: number) => new Intl.NumberFormat(region, { style: 'currency', currency: 'USD' }).format(value);
  const description = runsOf(offer.hours)
    .map((run) => t('home.board.run', { state: t(`home.board.states.${run.state}`), from: clock(run.from), to: clock(run.to) }))
    .join('; ');

  return (
    <li className={cn(ROW, 'gap-y-2 py-3 md:py-2.5')}>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-medium">{offer.name}</p>
        <p className="truncate text-sm text-muted-foreground">{offer.place}</p>
      </div>
      <div className="relative max-md:col-span-2 max-md:row-start-2">
        <div role="img" aria-label={description} className="grid h-9 items-center gap-0.5" style={columns}>
          {runsOf(offer.hours).map((run) => (
            <span
              key={run.from}
              className={cn('rounded-[4px]', STATES[run.state], run.state === 'idle' ? 'h-full' : 'h-[58%]')}
              style={{ gridColumn: `span ${run.to - run.from}` }}
            />
          ))}
        </div>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-y-1 left-0 w-1/14 rounded-md ring-2 ring-foreground transition-transform duration-150 ease-out"
          style={{ transform: `translateX(${index * 100}%)` }}
        />
      </div>
      <div className="text-right tabular-nums max-md:col-start-2 max-md:row-start-1">
        {state === 'busy' ? (
          <p className="text-[15px] text-muted-foreground">{t('home.board.states.busy')}</p>
        ) : (
          <>
            <p className="text-base leading-tight font-semibold">{money(offer.price[state])}</p>
            <p className="text-[13px] text-muted-foreground">
              {state === 'idle' ? (
                <>
                  <span className="sr-only">{t('home.board.normalPrice')} </span>
                  <s>{money(offer.price.free)}</s>
                </>
              ) : (
                t(state === 'demand' ? 'home.board.highDemand' : 'home.board.perHour')
              )}
            </p>
          </>
        )}
      </div>
    </li>
  );
}

export function DayBoard() {
  const { t } = useTranslation();
  const id = useId();
  const [hour, setHour] = useState(16);
  const discounted = SAMPLE_OFFERS.filter((offer) => offer.hours[hour - OPENING] === 'idle').length;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="rounded-xl border bg-background p-4 shadow-[0_18px_40px_-18px_rgb(7_50_59/0.4)] sm:p-7"
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <div>
          <h2
            id={`${id}-title`}
            aria-live="polite"
            className="text-2xl leading-tight font-semibold tracking-tight sm:text-[28px]"
          >
            {t('home.board.title', { count: discounted, hour: clock(hour) })}
          </h2>
          <p className="mt-1 text-muted-foreground">{t('home.board.note')}</p>
        </div>
        <ul aria-label={t('home.board.legend')} className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
          {(Object.keys(STATES) as HourState[]).map((state) => (
            <li key={state} className="flex items-center gap-2">
              <span aria-hidden="true" className={cn('inline-block size-3.5 rounded-[3px]', STATES[state])} />
              {t(`home.board.states.${state}`)}
            </li>
          ))}
        </ul>
      </div>
      <div className={cn(ROW, 'pt-1 pb-1.5 max-md:grid-cols-1')}>
        <label htmlFor={id} className="text-[15px] font-semibold max-md:mb-1">
          {t('home.board.slider')}
        </label>
        <div>
          <div aria-hidden="true" className="grid text-center text-[13px] text-muted-foreground tabular-nums" style={columns}>
            {HOURS.map((h) => (
              <span
                key={h}
                className={cn('py-1', h === hour ? 'font-semibold text-foreground' : h % 2 === 0 && 'max-sm:invisible')}
              >
                {h}
              </span>
            ))}
          </div>
          <input
            id={id}
            type="range"
            min={OPENING}
            max={OPENING + HOURS.length - 1}
            step={1}
            value={hour}
            onChange={(event) => setHour(Number(event.target.value))}
            aria-valuetext={t('home.board.sliderValue', { from: clock(hour), to: clock(hour + 1) })}
            className="hour-slider block h-7 w-full rounded-md focus-visible:outline-2 focus-visible:outline-offset-2"
          />
        </div>
      </div>
      <ul className="mt-1 divide-y">
        {SAMPLE_OFFERS.map((offer) => (
          <OfferRow key={offer.id} offer={offer} hour={hour} />
        ))}
      </ul>
    </section>
  );
}
