// R3 T446: /ofertas/:id, sin cuenta (FR-023, FR-025, FR-031, FR-040). R4 T525: «Reservar» guarda el horario 15 minutos;
// sin sesión pide entrar y vuelve con lo elegido.
import { endOf, hasUnits, isService, type PublicOffer } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router';
import { BackLink } from '@/components/ui/back-link';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton, SkeletonRows, SkeletonTitle } from '@/components/ui/skeleton';
import { PublicNameCard } from '@/features/catalog/public-name-card';
import { useCompanies } from '@/features/companies/api';
import { useMe } from '@/features/account/api';
import { loginPathFor } from '@/features/account/require-session';
import { CategoryDrawing } from '@/features/catalog/category-drawing';
import { usePublicOffer, useQuote } from './api';
import { type Choice, overlaps, type Own, Picker, Total, useChoice } from './booking';
import { ElsewhereNotice, HeldNotice, HeldView, RefusalNotice, useHold } from './hold';
import { Business, Card, Photo, Price, townOf } from './parts';

const CONTAINER = 'mx-auto grid w-full max-w-5xl content-start gap-6 px-4 py-6 sm:px-6';
const SECTION = 'grid gap-2 border-b pb-6 last:border-b-0';
const H2 = 'text-xl font-semibold';

function Hours({ offer }: { offer: PublicOffer }) {
  const { t } = useTranslation('catalog');
  const places = useTranslation('companies', { keyPrefix: 'establishments.zones' }).t;
  const zone = places(offer.timeZone as 'America/Guayaquil', { defaultValue: offer.timeZone });
  if (!offer.weeklyHours) return <p>{t('noHours')}</p>;
  return (
    <>
      <ul className="grid gap-1">
        {[...offer.weeklyHours]
          .sort((a, b) => a.day - b.day || a.start.localeCompare(b.start))
          .map((range) => {
            const end = endOf(range);
            const text = t(end.day === range.day ? 'range' : 'rangeNextDay', {
              from: range.start,
              to: end.time,
              day: t(`days.${end.day}`),
            });
            return (
              <li key={`${range.day}-${range.start}`} className="flex flex-wrap justify-between gap-x-4">
                <span className="font-medium">{t(`days.${range.day}`)}</span>
                <span>{text}</span>
              </li>
            );
          })}
      </ul>
      <p className="text-sm text-muted-foreground">{t('zone', { zone })}</p>
    </>
  );
}

/** Lo elegido, como viaja en la dirección: así vuelve igual después de entrar. */
function withChoice(search: string, { from, to, quantity }: Choice) {
  const params = new URLSearchParams(search);
  // Lo que se buscó antes ya no vale: manda lo que hay elegido ahora.
  for (const name of ['fecha', 'desde', 'hasta', 'personas']) params.delete(name);
  if (from && to) {
    params.set('fecha', from.slice(0, 10));
    params.set('desde', from.slice(11));
    params.set('hasta', to.slice(11));
  }
  if (quantity > 1) params.set('personas', String(quantity));
  return params.size > 0 ? `?${params.toString()}` : '';
}

function Booking({
  offer,
  choice,
  setChoice,
  hold,
  own,
  children,
}: {
  offer: PublicOffer;
  choice: Choice;
  setChoice: (choice: Choice) => void;
  hold: ReturnType<typeof useHold>;
  own: Own | null;
  children: React.ReactNode;
}) {
  const { t } = useTranslation('catalog');
  const me = useMe();
  const navigate = useNavigate();
  const { search } = useLocation();
  const [missing, setMissing] = useState(false);
  // R4 (FR-020): los negocios por los que puede reservar. Sin ninguno, no se pregunta.
  const companies = useCompanies();
  const businesses = companies.data?.filter((c) => c.canBook) ?? [];
  const [who, setWho] = useState('');
  const business = businesses.find((c) => c.id === who);
  // Si dejó de poder por el negocio elegido, se sabe al reservar: el servidor lo rechaza y se dice. Solo entonces vuelve a
  // ser a su nombre; nunca en silencio.
  const refused = hold.refusal === 'NOT_AUTHORIZED_FOR_COMPANY' || hold.refusal === 'COMPANY_SUSPENDED';
  if (refused && who) setWho('');
  const bookRef = useRef<HTMLButtonElement>(null);
  const whoRef = useRef<HTMLDivElement>(null);
  const { from, to, quantity } = choice;
  // El mismo total que se muestra arriba: es el que la persona vio.
  const quote = useQuote(offer.card.id, from, to, offer.space || quantity === 1 ? undefined : quantity);
  // Lo ocupado por su propio horario no impide reservar: al guardar el nuevo, ese se suelta.
  const allowed =
    !!quote.data && (quote.data.available || (quote.data.reason === 'TAKEN' && overlaps(own, from, to)));
  // Con el horario elegido: faltan sus negocios o el total, o ese horario no se puede. Un toque ahora no haría nada.
  const waiting = companies.isLoading || (quote.data ? !allowed : quote.isFetching);
  const book = () => {
    if (!me.data) {
      const returnTo = `/ofertas/${offer.card.id}${withChoice(search, choice)}`;
      void navigate(loginPathFor(returnTo), { state: { notice: 'needSession' } });
      return;
    }
    setMissing(!from || !to);
    if (!from || !to) return;
    // El total no se pudo calcular, y ya lo dice: se vuelve a pedir. Sin verlo no se guarda.
    if (!quote.data) return void quote.refetch();
    // Lo que no cumple una regla ya lo dice el total.
    if (!allowed) return;
    hold.save({
      from,
      to,
      quantity,
      expectedTotal: quote.data.total,
      ...(who ? { onBehalfOfCompanyId: who } : {}),
    });
  };
  return (
    <aside
      aria-label={t('booking')}
      className="grid content-start gap-3 self-start rounded-[20px] border p-5 shadow-sm lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1"
    >
      <p className="text-lg">
        <Price card={offer.card} />
      </p>
      <p className="text-sm text-muted-foreground">{t('withTaxes')}</p>
      <p className="text-sm">{t('minimum', { count: offer.minimumHours })}</p>
      {children}
      {/* Fijo: al reintentar, el botón desaparece y el foco se queda aquí. */}
      <div ref={whoRef} tabIndex={-1} className="min-w-0 outline-none empty:hidden">
        {businesses.length > 0 ? (
          <fieldset className="grid min-w-0">
            <legend className="pb-1 font-semibold">{t('hold.who')}</legend>
            {[{ id: '', legalName: t('hold.me') }, ...businesses].map((option) => (
              <label key={option.id} className="flex min-h-11 items-center gap-3">
                <input
                  type="radio"
                  name="who"
                  checked={who === option.id}
                  className="size-6 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                  onChange={() => {
                    setWho(option.id);
                    // El rechazo era de quien estaba elegido.
                    hold.dismiss();
                  }}
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">{option.legalName}</span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {me.data && companies.isError && !companies.data ? (
          <div className="grid justify-items-start gap-2">
            <p className="text-sm font-medium">{t('hold.whoUnavailable')}</p>
            <Button type="button" variant="outline" disabled={companies.isFetching} onClick={() => void companies.refetch().then(() => whoRef.current?.focus())}>
              {t('retry')}
            </Button>
          </div>
        ) : null}
      </div>
      {hold.refusal ? (
        <RefusalNotice
          key={hold.refusal}
          refusal={hold.refusal}
          wait={hold.wait}
          offer={offer}
          choice={choice}
          onPick={(next) => {
            setChoice(next);
            // El aviso desaparece al elegir otra hora: el foco sigue en «Reservar».
            bookRef.current?.focus();
          }}
        />
      ) : null}
      {hold.refusal === 'PUBLIC_NAME_REQUIRED' && business ? (
        business.myRole === 'ADMINISTRATOR' ? (
          <PublicNameCard companyId={business.id} canManage suspended={false} />
        ) : (
          <p className="text-sm">{t('hold.askAdmin')}</p>
        )
      ) : null}
      <Button
        ref={bookRef}
        type="button"
        size="lg"
        disabled={me.isPending || hold.saving || (!!me.data && !!from && !!to && waiting)}
        onClick={book}
      >
        {t(hold.saving ? 'hold.saving' : 'book')}
      </Button>
      <p role="status" className="text-sm font-medium empty:hidden">
        {missing && !(from && to) ? t('hold.choose') : ''}
      </p>
    </aside>
  );
}

function Offer({ offer }: { offer: PublicOffer }) {
  const { t } = useTranslation('catalog');
  const { card, space } = offer;
  const town = townOf(card);
  const picking = useChoice(offer);
  const hold = useHold(card.id);
  const { held, viewed } = hold;
  const own: Own | null = held
    ? { from: held.wanted.from, to: held.wanted.to, gapMinutes: held.booking.gapMinutes ?? 0 }
    : null;
  const setChoice = (choice: Choice) => {
    const now = picking.choice;
    // El rechazo era de lo elegido entonces.
    if (choice.from !== now.from || choice.to !== now.to || choice.quantity !== now.quantity) hold.dismiss();
    picking.setChoice(choice);
  };
  if (viewed) {
    return (
      <>
        <h1 className="text-[26px] leading-[1.15] font-semibold tracking-tight [overflow-wrap:anywhere]">{card.title}</h1>
        <HeldView
          offer={offer}
          held={viewed}
          saving={hold.saving}
          onAgain={() => hold.save(viewed.wanted)}
          onBack={() => {
            hold.leave();
            // Se vuelve sin nada elegido.
            picking.setChoice({ ...picking.choice, anchor: null, from: null, to: null });
          }}
        />
      </>
    );
  }
  return (
    <>
      <div className="grid gap-1">
        <h1 className="text-[26px] leading-[1.15] font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-[32px]">
          {card.title}
        </h1>
        {town ? <p className="text-muted-foreground">{town}</p> : null}
      </div>
      {offer.photos.length > 0 ? (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {offer.photos.map((photo, i) => (
            <li key={photo.id} className={i === 0 ? 'col-span-2 row-span-2' : ''}>
              <Photo
                id={photo.id}
                size={i === 0 ? 'page' : 'list'}
                alt={photo.altText || t('photoAlt', { n: i + 1, title: card.title })}
                className="aspect-[4/3] h-full w-full rounded-[20px]"
              />
            </li>
          ))}
        </ul>
      ) : (
        <CategoryDrawing code={card.categoryCode} className="w-full max-w-80 rounded-[20px]" />
      )}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* En el celular: las horas, después el total y «Reservar», y al final los detalles. */}
        <div className="grid min-w-0 content-start gap-6">
          {held ? (
            <HeldNotice
              key={held.booking.id}
              held={held}
              focus={hold.returned}
              onSee={() => hold.see(held)}
              onExpired={hold.expired}
            />
          ) : null}
          {hold.elsewhere ? <ElsewhereNotice {...hold.elsewhere} /> : null}
          <Picker offer={offer} choice={picking.choice} setChoice={setChoice} today={picking.today} own={own} />
        </div>
        <Booking offer={offer} choice={picking.choice} setChoice={setChoice} hold={hold} own={own}>
          <Total
            offer={offer}
            choice={picking.choice}
            refused={hold.refusal === 'TAKEN' || overlaps(own, picking.choice.from, picking.choice.to)}
          />
        </Booking>
        <div className="grid min-w-0 gap-6">
          <section className={SECTION}>
            <h2 className={H2}>
              {town
                ? t('typeIn', { type: t(`category.${card.categoryCode}`), town })
                : t(`category.${card.categoryCode}`)}
            </h2>
            {space ? (
              <p>
                {[
                  t('capacity', { count: space.capacity }),
                  space.areaM2 === undefined ? '' : t('area', { area: space.areaM2 }),
                  space.floor === undefined ? '' : t('floor', { floor: space.floor }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
            {hasUnits(card.kind) ? <p>{t('available', { count: offer.quantity })}</p> : null}
            {isService(card.kind) ? <p>{t('simultaneous', { count: offer.quantity })}</p> : null}
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">{t('offeredBy')}</span>
              <Business card={card} className="font-semibold" />
            </p>
          </section>
          <section aria-labelledby="about-title" className={SECTION}>
            <h2 id="about-title" className={H2}>
              {t('description')}
            </h2>
            <p className="whitespace-pre-line [overflow-wrap:anywhere]">{offer.description}</p>
            {space && space.features.length > 0 ? (
              <ul className="list-disc pl-5">
                {space.features.map((feature) => (
                  <li key={feature.name} className="[overflow-wrap:anywhere]">
                    {[feature.name, feature.value].filter(Boolean).join(': ')}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          <section aria-labelledby="hours-title" className={SECTION}>
            <h2 id="hours-title" className={H2}>
              {t('hours')}
            </h2>
            <Hours offer={offer} />
          </section>
          <section aria-labelledby="conditions-title" className={SECTION}>
            <h2 id="conditions-title" className={H2}>
              {t('conditions')}
            </h2>
            {offer.conditions ? (
              <p className="whitespace-pre-line [overflow-wrap:anywhere]">{offer.conditions}</p>
            ) : null}
            <p>
              <span className="font-semibold">{t(`cancellations.${offer.cancellation}`)}.</span>{' '}
              {t(`refunds.${offer.cancellation}`)} {t('businessFails')}
            </p>
          </section>
        </div>
      </div>
      {offer.related.length > 0 ? (
        <section aria-labelledby="related-title" className="grid gap-4 border-t pt-6">
          <h2 id="related-title" className={H2}>
            {t('related', { business: card.businessName })}
          </h2>
          <ul className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {offer.related.map((other) => (
              <Card key={other.id} card={other} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export function OfferPage() {
  const { t } = useTranslation('catalog');
  const { offerId = '' } = useParams();
  const query = usePublicOffer(offerId);
  const title = query.data?.card.title ?? t('offer');
  useEffect(() => {
    document.title = `${title} · SpaceGlobal 360`;
    return () => {
      document.title = 'SpaceGlobal 360';
    };
  }, [title]);

  const from = (useLocation().state as { from?: string } | null)?.from ?? '';
  const back = <BackLink to={`/${from}`}>{t('back')}</BackLink>;
  if (query.isPending) {
    return (
      <div className={CONTAINER}>
        {back}
        <LoadingBlock label={t('loadingOffer')} className="grid gap-6">
          <SkeletonTitle />
          <Skeleton className="aspect-[2/1] w-full rounded-[20px]" />
          <SkeletonRows rows={4} />
        </LoadingBlock>
      </div>
    );
  }
  if (query.isError) {
    const gone = query.error.status === 404;
    return (
      <div className={`${CONTAINER} justify-items-start`}>
        {back}
        <h1 className="text-[26px] font-semibold">{t(gone ? 'goneTitle' : 'offer')}</h1>
        <p role="alert">{t(gone ? 'gone' : query.error.status === 429 ? 'tooMany' : 'unavailableOffer')}</p>
        {gone ? null : (
          <Button type="button" variant="outline" onClick={() => void query.refetch()}>
            {t('retry')}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className={CONTAINER}>
      {back}
      {/* Otra oferta (una relacionada) empieza de cero. */}
      <Offer key={query.data.card.id} offer={query.data} />
    </div>
  );
}
