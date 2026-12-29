// R3 T446: /ofertas/:id, sin cuenta (FR-023, FR-025, FR-031, FR-040). Reservar llega con R4: hoy pide entrar y vuelve,
// y a quien ya entró le dice que todavía no se puede.
import { endOf, hasUnits, isService, type PublicOffer } from '@spaceglobal/contracts';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router';
import { BackLink } from '@/components/ui/back-link';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton, SkeletonRows, SkeletonTitle } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { loginPathFor } from '@/features/account/require-session';
import { CategoryDrawing } from '@/features/catalog/category-drawing';
import { usePublicOffer } from './api';
import { Picker, Total, useChoice } from './booking';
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

function Booking({ offer, children }: { offer: PublicOffer; children: React.ReactNode }) {
  const { t } = useTranslation('catalog');
  const me = useMe();
  const navigate = useNavigate();
  // Lo que se buscaba sigue en la dirección al volver de entrar.
  const { search } = useLocation();
  const [soon, setSoon] = useState(false);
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
      <Button
        type="button"
        size="lg"
        disabled={me.isPending}
        onClick={() => {
          if (me.data) setSoon(true);
          else void navigate(loginPathFor(`/ofertas/${offer.card.id}${search}`), { state: { notice: 'needSession' } });
        }}
      >
        {t('book')}
      </Button>
      <p role="status" className="text-sm font-medium empty:hidden">
        {soon ? t('soon') : ''}
      </p>
    </aside>
  );
}

function Offer({ offer }: { offer: PublicOffer }) {
  const { t } = useTranslation('catalog');
  const { card, space } = offer;
  const town = townOf(card);
  const picking = useChoice(offer);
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
        <Picker offer={offer} {...picking} />
        <Booking offer={offer}>
          <Total offer={offer} choice={picking.choice} />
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
