// R3 T446 y R4 T503 (FR-007, FR-040): la primera pantalla. Buscador, categorías y tarjetas con lo publicado, por partes.
// R4 T517: con fecha y horas solo sale lo libre, con su total, y las partes vacías se piden solas hasta 5 seguidas.
import type { PublicType } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { useCatalog } from './api';
import { longDate } from './dates';
import { Card } from './parts';
import { hasFilters, NO_FILTERS, periodOf, readFilters, writeFilters } from './search';
import { focusSearch, SearchBar } from './search-bar';

/** El nombre en la dirección de cada categoría, el que usa la API y su dibujo. */
const CATEGORIES: Array<{ slug: string; type?: PublicType; icon: string }> = [
  { slug: 'todo', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { slug: 'salas', type: 'rooms', icon: 'M5 21V4h14v17M3 21h18M14 12v1' },
  { slug: 'oficinas', type: 'offices', icon: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16' },
  { slug: 'auditorios', type: 'auditoriums', icon: 'M3 5h18v7H3zM6 16h.1M12 16h.1M18 16h.1M6 20h.1M12 20h.1M18 20h.1' },
  { slug: 'equipos', type: 'equipment', icon: 'M3 8h18v9H3zM14 12.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M6 11h4' },
  { slug: 'mobiliario', type: 'furniture', icon: 'M7 3h10v9H7zM6 12h12v3H6zM7 15v6M17 15v6' },
  { slug: 'personal', type: 'staff', icon: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0M4 21a8 8 0 0 1 16 0' },
  {
    slug: 'logistica',
    type: 'logistics',
    icon: 'M2 6h12v11H2zM14 10h4l4 4v3h-8M6 19a2 2 0 1 0 0-.1M18 19a2 2 0 1 0 0-.1',
  },
];

/** Partes vacías seguidas que se piden sin que nadie pulse «Ver más». */
const EMPTY_PARTS = 5;

const GRID = 'grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-4';

export function CatalogSection() {
  const { t } = useTranslation('catalog');
  const [params, setParams] = useSearchParams();
  const selected = CATEGORIES.find((c) => c.slug === params.get('categoria')) ?? CATEGORIES[0];
  const filters = readFilters(params);
  const filtered = hasFilters(filters);
  const query = useCatalog(selected?.type, filters);
  const list = useRef<HTMLUListElement>(null);
  /** Cuántas había al pulsar «Ver más»: el foco pasa a la primera de las nuevas. */
  const before = useRef<number | null>(null);

  const cards = query.data?.flatMap((part) => part.items) ?? [];
  const period = periodOf(filters);
  // Con fecha, una parte puede llegar vacía si casi todo está ocupado.
  const parts = query.data ?? [];
  const empty = parts.length - 1 - parts.findLastIndex((part) => part.items.length > 0);
  const searching = !!period && !!query.hasNextPage && !query.error && empty % EMPTY_PARTS !== 0;
  const { fetchNextPage, isFetchingNextPage } = query;
  // También al llegar cada parte: si responde muy rápido, «cargando» puede no llegar a verse.
  useEffect(() => {
    if (searching && !isFetchingNextPage) void fetchNextPage();
  }, [searching, isFetchingNextPage, fetchNextPage, parts.length]);
  const detail = period
    ? {
        hours: period.hours,
        quantity: Number(filters.quantity || 1),
        search: `?${writeFilters(new URLSearchParams(), { ...filters, place: '', minPrice: '', maxPrice: '' }).toString()}`,
      }
    : undefined;
  // «Ver más» que no trajo nada: se dice, y el foco pasa ahí, porque el botón puede haber desaparecido.
  const nothingNew = !!period && cards.length > 0 && empty > 0 && !searching && !isFetchingNextPage && !query.error;
  const nothing = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!nothingNew || before.current === null) return;
    nothing.current?.focus();
    before.current = null;
  }, [nothingNew]);
  useEffect(() => {
    if (before.current === null || cards.length <= before.current) return;
    list.current?.querySelectorAll('a')[before.current]?.focus();
    before.current = null;
  }, [cards.length]);

  /** Cada búsqueda con filtros. En el celular los resultados quedan debajo del buscador: al llegar, la página baja. */
  const [searches, setSearches] = useState(0);
  const attended = useRef(0);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (searches === attended.current || query.isPending) return;
    attended.current = searches;
    const top = results.current?.getBoundingClientRect().top ?? 0;
    if (top > window.innerHeight * 0.5) results.current?.scrollIntoView({ block: 'start' });
  }, [searches, query.isPending]);

  const search = (next: typeof filters) => {
    before.current = null;
    if (hasFilters(next)) setSearches((n) => n + 1);
    setParams(writeFilters(params, next), { replace: true });
  };

  const failure = query.error
    ? query.error.status === 429
      ? 'tooMany'
      : period && query.error.status === 503
        ? 'search.dateUnavailable'
        : 'unavailable'
    : null;

  return (
    <section aria-labelledby="catalog-title" className="mx-auto w-full max-w-7xl px-4 sm:px-6">
      <h2 id="catalog-title" className="sr-only">
        {t('title')}
      </h2>
      <div className="pt-5 pb-3">
        <SearchBar filters={filters} onSearch={search} />
      </div>
      <div ref={results} role="group" aria-label={t('categories')} className="flex gap-1 overflow-x-auto border-b p-1">
        {CATEGORIES.map((category) => (
          <button
            key={category.slug}
            type="button"
            aria-pressed={category === selected}
            onClick={() => {
              before.current = null;
              const next = new URLSearchParams(params);
              if (category.type) next.set('categoria', category.slug);
              else next.delete('categoria');
              setParams(next, { replace: true });
            }}
            className={cn(
              'flex min-h-16 min-w-20 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 border-b-2 border-transparent px-2 text-[13px] font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2',
              category === selected && 'border-primary text-primary hover:text-primary',
            )}
          >
            <svg
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="size-6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={category.icon} />
            </svg>
            {t(`types.${category.slug}`)}
          </button>
        ))}
      </div>

      <div className="py-6">
        {/* Lo que se encontró, para quien no ve la pantalla. Que no haya nada lo dice su propio aviso. */}
        <p role="status" className="sr-only">
          {filtered && cards.length > 0 ? t(query.hasNextPage ? 'search.foundMore' : 'search.found', { count: cards.length }) : ''}
        </p>
        {period && !failure && (cards.length > 0 || query.isPending || query.hasNextPage) ? (
          <p className="mb-4 text-muted-foreground">
            {t(period.nextDay ? 'search.freeNextDay' : 'search.free', {
              date: longDate(filters.date),
              from: filters.start,
              to: filters.end,
            })}
          </p>
        ) : null}
        {query.isPending || (searching && cards.length === 0) ? (
          <LoadingBlock label={t(period ? 'search.searching' : 'loading')}>
            <div className={GRID}>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="grid gap-2">
                  <Skeleton className="aspect-[20/19] w-full rounded-[20px]" />
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-4 w-24" />
                </div>
              ))}
            </div>
          </LoadingBlock>
        ) : (
          <>
            {cards.length > 0 ? (
              <ul ref={list} className={GRID}>
                {cards.map((card) => (
                  <Card key={card.id} card={card} period={detail} />
                ))}
              </ul>
            ) : failure ? null : filtered && !query.hasNextPage ? (
              <div className="grid justify-items-start gap-3">
                <p role="status">{t(period ? 'search.emptyDated' : 'search.empty')}</p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    search(NO_FILTERS);
                    focusSearch();
                  }}
                >
                  {t('search.clear')}
                </Button>
              </div>
            ) : (
              <p role="status">{t(query.hasNextPage ? 'emptyPart' : selected?.type ? 'emptyCategory' : 'empty')}</p>
            )}
            {nothingNew ? (
              <p ref={nothing} tabIndex={-1} role="status" className="mt-8 text-center outline-none">
                {t(query.hasNextPage ? 'search.emptyParts' : 'search.noMore')}
              </p>
            ) : null}
            {failure ? (
              <div className="mt-4 grid justify-items-start gap-3">
                <p role="alert">{t(failure)}</p>
                {failure === 'search.dateUnavailable' ? (
                  <Button
                    type="button"
                    onClick={() => {
                      search({ ...filters, date: '', start: '', end: '' });
                      focusSearch();
                    }}
                  >
                    {t('search.dropDate')}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void (cards.length > 0 ? query.fetchNextPage() : query.refetch())}
                >
                  {t('retry')}
                </Button>
              </div>
            ) : query.hasNextPage ? (
              <div className="mt-8 flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  disabled={query.isFetchingNextPage || searching}
                  onClick={() => {
                    before.current = cards.length;
                    void query.fetchNextPage();
                  }}
                >
                  {t(query.isFetchingNextPage || searching ? 'loadingMore' : 'more')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
