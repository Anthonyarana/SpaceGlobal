// R3 T446: lo que comparten la lista y la página de una oferta.
import { hasUnits, type PublicCard } from '@spaceglobal/contracts';
import { cityLabel, geo } from '@spaceglobal/geo';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, type Location } from 'react-router';
import { Initials } from '@/components/ui/initials';
import { CategoryDrawing } from '@/features/catalog/category-drawing';
import { cn } from '@/lib/utils';
import { publicPhotoUrl } from './api';
import { money } from './money';

export function townOf(card: PublicCard): string {
  const town = geo.city(card.country, card.division, card.city);
  return town ? cityLabel(town).primary : '';
}

/** Una foto publicada. Si ya no está, se dice en su lugar. */
export function Photo({
  id,
  alt,
  size = 'list',
  className,
}: {
  id: string;
  alt: string;
  size?: 'list' | 'page';
  className?: string;
}) {
  const { t } = useTranslation('catalog');
  const [lost, setLost] = useState(false);
  return lost ? (
    <span className={cn('grid place-items-center bg-muted text-sm text-muted-foreground', className)}>
      {t('photoLost')}
    </span>
  ) : (
    <img
      src={publicPhotoUrl(id, size)}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setLost(true)}
      className={cn('bg-soft object-cover', className)}
    />
  );
}

export function Business({ card, className }: { card: PublicCard; className?: string }) {
  const [lost, setLost] = useState(false);
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      {card.logoId && !lost ? (
        <img
          src={publicPhotoUrl(card.logoId)}
          alt=""
          onError={() => setLost(true)}
          className="size-7 shrink-0 rounded-full border object-cover"
        />
      ) : (
        <Initials name={card.businessName} className="size-7 shrink-0 text-xs" />
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">{card.businessName}</span>
    </span>
  );
}

export function Price({ card, className }: { card: PublicCard; className?: string }) {
  const { t } = useTranslation('catalog');
  return (
    <span className={className}>
      <strong className="font-semibold">{money(card.price)}</strong>{' '}
      {t(hasUnits(card.kind) ? 'perHourUnit' : 'perHour')}
    </span>
  );
}

/** Toda la tarjeta lleva a la oferta. */
export function Card({
  card,
  heading: Heading = 'h3',
  period,
}: {
  card: PublicCard;
  heading?: 'h2' | 'h3';
  /** Lo buscado con fecha: se dice por qué es el total y la ficha se abre con ese horario. */
  period?: { hours: number; quantity: number; search: string } | undefined;
}) {
  const { t } = useTranslation('catalog');
  const { pathname, search, state } = useLocation() as Location<unknown>;
  // «Volver al catálogo» regresa a la categoría que se estaba viendo, también desde una relacionada.
  const from: unknown = pathname === '/' ? { from: search } : state;
  return (
    <li className="relative grid min-w-0 content-start gap-1 rounded-[20px] has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-4">
      {card.photo ? (
        <Photo id={card.photo.id} alt={card.photo.altText} className="aspect-[20/19] h-auto w-full rounded-[20px]" />
      ) : (
        <CategoryDrawing code={card.categoryCode} className="aspect-[20/19] rounded-[20px]" />
      )}
      <Heading className="mt-2 text-base leading-snug font-semibold [overflow-wrap:anywhere]">
        {/* El enlace cubre la tarjeta entera. */}
        <Link to={`/ofertas/${card.id}${period?.search ?? ''}`} state={from} className="outline-none after:absolute after:inset-0">
          {card.title}
        </Link>
      </Heading>
      <span className="text-[15px] text-muted-foreground">
        {[t(`category.${card.categoryCode}`), townOf(card)].filter(Boolean).join(' · ')}
      </span>
      <Business card={card} className="text-[15px] text-muted-foreground" />
      <Price card={card} className="text-[15px]" />
      {card.total && period ? (
        <span className="text-[15px]">
          <strong className="text-lg font-semibold">{money(card.total)}</strong>{' '}
          {t('search.totalFor', { hours: t('total.line', { count: period.hours }) })}
          {/* En un espacio la cantidad son personas y no cambia el total. */}
          {card.kind !== 'SPACE' && period.quantity > 1
            ? ` ${t(hasUnits(card.kind) ? 'search.ofUnits' : 'search.ofRequests', { count: period.quantity })}`
            : ''}
        </span>
      ) : null}
    </li>
  );
}
